"""Back up Firestore and source images, then create reversible local WebP variants.

This command never writes to Firebase. Exact download URLs stay in the private
backup; the public lookup contains only bucket/object identities and local paths.
"""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
import hashlib
import io
import json
from pathlib import Path
import shutil
import subprocess
import time
from urllib.error import HTTPError, URLError
from urllib.parse import unquote, urljoin, urlsplit
from urllib.request import Request, urlopen

from PIL import Image, ImageChops, ImageDraw, ImageFont, ImageOps, features


PROJECT = "menu-digital-57523"
API = f"https://firestore.googleapis.com/v1/projects/{PROJECT}/databases/(default)/documents/"
SITE = "https://gastonmaluff.github.io/MENU-DIGITAL/"
REPO = Path(__file__).resolve().parents[1]
OUTPUT = REPO / "public/assets/menu-optimized"
LOOKUP = REPO / "src/data/menuImageVariants.json"
CURL = shutil.which("curl.exe") or shutil.which("curl")
DOWNLOAD_TIMEOUT_SECONDS = 90
IMAGE_FIELDS = (
    "imageUrl", "image", "imageSrc", "photoUrl", "photo", "img", "thumbnail", "demoImage",
    "featuredImageUrl", "featuredImage", "heroImageUrl", "heroImage", "coverImageUrl", "logoUrl",
)


class PreparationError(Exception):
    """Messages may be printed, and must never contain download tokens."""


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def write_json(path: Path, value) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    temporary.replace(path)


def request_bytes(url: str) -> bytes:
    for attempt in range(3):
        try:
            if CURL:
                # A total deadline and IPv4 avoid a stalled IPv6 response keeping
                # a backup alive indefinitely. Capture both streams: curl errors
                # and arguments must never leak a private download-token URL.
                result = subprocess.run([
                    CURL, "--ipv4", "--http1.1", "--location", "--fail",
                    "--silent", "--show-error", "--connect-timeout", "15",
                    "--max-time", str(DOWNLOAD_TIMEOUT_SECONDS),
                    "--user-agent", "NirvanaImageBackup/1.0", "--url", url,
                ], capture_output=True, timeout=DOWNLOAD_TIMEOUT_SECONDS + 5)
                if result.returncode:
                    raise OSError(f"curl exit {result.returncode}")
                return result.stdout
            deadline = time.monotonic() + DOWNLOAD_TIMEOUT_SECONDS
            with urlopen(Request(url, headers={"User-Agent": "NirvanaImageBackup/1.0"}), timeout=15) as response:
                chunks = []
                while True:
                    if time.monotonic() >= deadline:
                        raise TimeoutError("Download total deadline reached")
                    chunk = response.read1(64 * 1024)
                    if not chunk:
                        return b"".join(chunks)
                    chunks.append(chunk)
        except (HTTPError, URLError, TimeoutError, OSError, subprocess.TimeoutExpired) as error:
            if attempt == 2:
                code = getattr(error, "code", None)
                raise PreparationError(f"Download failed after 3 attempts ({type(error).__name__}, status {code}).") from None
            time.sleep(1 + attempt)
    raise PreparationError("Unexpected download state.")


def collection(name: str) -> dict:
    pages = []
    token = None
    while True:
        from urllib.parse import urlencode
        query = {"pageSize": 100}
        if token:
            query["pageToken"] = token
        page = json.loads(request_bytes(API + name + "?" + urlencode(query)))
        pages.append(page)
        token = page.get("nextPageToken")
        if not token:
            return {"pages": pages, "documents": [document for item in pages for document in item.get("documents", [])]}


def firestore_value(value: dict):
    if "mapValue" in value:
        return {key: firestore_value(item) for key, item in value["mapValue"].get("fields", {}).items()}
    if "arrayValue" in value:
        return [firestore_value(item) for item in value["arrayValue"].get("values", [])]
    for key in ("stringValue", "booleanValue", "integerValue", "doubleValue", "timestampValue", "nullValue"):
        if key in value:
            return value[key]
    return None


def fields(document: dict) -> dict:
    return {key: firestore_value(value) for key, value in document.get("fields", {}).items()}


def canonical(url: str) -> str | None:
    parsed = urlsplit(url)
    parts = parsed.path.split("/", 5)
    if parsed.hostname == "firebasestorage.googleapis.com" and len(parts) == 6 and parts[1] == "v0" and parts[2] == "b" and parts[4] == "o":
        return parts[3] + "/" + unquote(parts[5])
    if parsed.scheme == "gs":
        return parsed.netloc + "/" + unquote(parsed.path.lstrip("/"))
    return None


def image_sources(snapshots: dict) -> list[dict]:
    found = {}
    for group in ("products", "categories", "settings"):
        for document in snapshots[group]["documents"]:
            values = fields(document)
            for key in IMAGE_FIELDS:
                source = values.get(key)
                if not isinstance(source, str) or not source.strip():
                    continue
                if not source.startswith(("http://", "https://", "/")):
                    continue
                url = urljoin(SITE, source.lstrip("/") if source.startswith("/assets/") else source)
                found.setdefault(url, {"url": url, "canonical": canonical(url), "references": []})["references"].append({
                    "collection": group,
                    "id": document["name"].split("/")[-1],
                    "name": values.get("name", group),
                    "field": key,
                    "updateTime": document.get("updateTime"),
                })
    return list(found.values())


def inspect_image(data: bytes) -> dict:
    try:
        with Image.open(io.BytesIO(data)) as image:
            image.load()
            return {"width": image.width, "height": image.height, "format": image.format, "has_alpha": "A" in image.getbands() or "transparency" in image.info}
    except Exception:
        raise PreparationError("A source image could not be decoded; no derivatives were generated.") from None


def backup_source(source: dict, backup: Path, index: int) -> dict:
    key = digest(source["url"].encode())[:24]
    original = backup / "originals" / (key + ".source")
    if original.exists():
        data = original.read_bytes()
    else:
        data = request_bytes(source["url"])
        inspect_image(data)
        original.parent.mkdir(parents=True, exist_ok=True)
        original.write_bytes(data)
    info = inspect_image(data)
    return {**source, "index": index, "original_file": str(original.relative_to(backup)), "sha256": digest(data), "original_bytes": len(data), **info}


def optimized_image(data: bytes) -> Image.Image:
    with Image.open(io.BytesIO(data)) as original:
        image = ImageOps.exif_transpose(original).convert("RGBA")
    image.thumbnail((1600, 1600), Image.Resampling.LANCZOS)
    return image


def create_variant(source: dict, backup: Path) -> dict:
    data = (backup / source["original_file"]).read_bytes()
    if digest(data) != source["sha256"]:
        raise PreparationError("An original backup failed its SHA-256 integrity check.")
    expected = optimized_image(data)
    filename = source["sha256"][:20] + ".webp"
    destination = OUTPUT / filename
    encoded = io.BytesIO()
    expected.save(encoded, "WEBP", quality=88, method=6, alpha_quality=100, exact=True)
    content = encoded.getvalue()
    with Image.open(io.BytesIO(content)) as check:
        check.load()
        if check.size != expected.size or check.width > 1600 or check.height > 1600:
            raise PreparationError("A derivative failed dimension verification.")
        if abs(check.width / check.height - source["width"] / source["height"]) > 0.003:
            raise PreparationError("A derivative changed the source aspect ratio.")
        if ImageChops.difference(expected.getchannel("A"), check.convert("RGBA").getchannel("A")).getbbox():
            raise PreparationError("A derivative did not preserve its lossless alpha channel.")
    if destination.exists() and destination.read_bytes() != content:
        raise PreparationError("An existing content-addressed derivative differs; refusing overwrite.")
    destination.write_bytes(content)
    return {**source, "optimized_file": "assets/menu-optimized/" + filename,
            "optimized_sha256": digest(content), "optimized_bytes": len(content),
            "optimized_width": expected.width, "optimized_height": expected.height}


def comparison_sheet(items: list[dict], backup: Path) -> None:
    ranked = sorted(items, key=lambda item: item["original_bytes"], reverse=True)
    coffee = [item for item in items if any("caf" in reference["name"].lower() or "espresso" in reference["name"].lower() for reference in item["references"])]
    choices = ranked[:2] + coffee[:2] + ranked[len(ranked)//2:len(ranked)//2+2]
    unique = list({item["sha256"]: item for item in choices}.values())
    for item in ranked:
        if len(unique) >= 6:
            break
        if all(item["sha256"] != other["sha256"] for other in unique):
            unique.append(item)
    font = ImageFont.truetype("C:/Windows/Fonts/arial.ttf", 20)
    label_font = ImageFont.truetype("C:/Windows/Fonts/arial.ttf", 15)
    sheet = Image.new("RGB", (1100, len(unique) * 390 + 65), "#100d09")
    draw = ImageDraw.Draw(sheet)
    draw.text((24, 18), "Nirvana — PNG original / WebP optimizado (escala de interfaz)", fill="white", font=font)
    for row, item in enumerate(unique):
        y = row * 390 + 65
        name = next((ref["name"] for ref in item["references"] if ref["collection"] == "products"), "Logo")
        draw.text((24, y), name[:65], fill="white", font=font)
        for column, (path, label) in enumerate([
            (backup / item["original_file"], f"Original — {item['original_bytes']/1024:.0f} KB"),
            (REPO / "public" / item["optimized_file"], f"WebP — {item['optimized_bytes']/1024:.0f} KB"),
        ]):
            with Image.open(path) as image:
                image = ImageOps.exif_transpose(image).convert("RGBA")
                image.thumbnail((500, 310), Image.Resampling.LANCZOS)
                sheet.paste(image, (column*550 + (550-image.width)//2, y + 35 + (310-image.height)//2), image)
            draw.text((column*550+24, y+350), label, fill="#ddbc8f", font=label_font)
    sheet.save(backup / "comparacion-6-productos.jpg", quality=94)


def prepare(backup: Path, resume: bool) -> dict:
    if not features.check("webp"):
        raise PreparationError("Pillow has no WebP support.")
    if backup.exists() and any(backup.iterdir()) and not resume:
        raise PreparationError("Backup directory is not empty; use --resume to preserve the original snapshot.")
    backup.mkdir(parents=True, exist_ok=True)
    snapshot_path = backup / "firestore-snapshot.json"
    if resume and snapshot_path.exists():
        snapshots = json.loads(snapshot_path.read_text(encoding="utf-8"))
    else:
        snapshots = {"captured_at": datetime.now(timezone.utc).isoformat(), "project": PROJECT}
        snapshots["products"] = collection("products")
        snapshots["categories"] = collection("categories")
        snapshots["settings"] = {"documents": [json.loads(request_bytes(API + "settings/main"))]}
        write_json(snapshot_path, snapshots)
    sources = image_sources(snapshots)
    if not sources:
        raise PreparationError("No image sources found; nothing changed.")
    originals = []
    with ThreadPoolExecutor(max_workers=4) as pool:
        jobs = {pool.submit(backup_source, source, backup, index): index for index, source in enumerate(sources)}
        for job in as_completed(jobs):
            originals.append(job.result())
    originals.sort(key=lambda item: item["index"])
    write_json(backup / "originals-manifest.json", originals)
    # Every source is now backed up and decoded before creating ANY derivative.
    for source in originals:
        content = (backup / source["original_file"]).read_bytes()
        if digest(content) != source["sha256"]:
            raise PreparationError("Original backup verification failed.")
        inspect_image(content)
    OUTPUT.mkdir(parents=True, exist_ok=True)
    # Identical original bytes share a single derivative. This also prevents
    # concurrent writers when multiple product URLs refer to the same image.
    representatives = {source["sha256"]: source for source in originals}
    generated = {}
    with ThreadPoolExecutor(max_workers=4) as pool:
        jobs = [pool.submit(create_variant, source, backup) for source in representatives.values()]
        for job in as_completed(jobs):
            result = job.result()
            generated[result["sha256"]] = result
    optimized = [{**generated[source["sha256"]], **source} for source in originals]
    lookup = {}
    for item in optimized:
        if not item["canonical"]:
            continue
        previous = lookup.get(item["canonical"])
        if previous and previous != item["optimized_file"]:
            raise PreparationError("Conflicting source content for the same storage object.")
        lookup[item["canonical"]] = item["optimized_file"]
    write_json(LOOKUP, dict(sorted(lookup.items())))
    write_json(backup / "optimized-manifest.json", optimized)
    comparison_sheet(optimized, backup)
    original_bytes = sum(item["original_bytes"] for item in optimized)
    optimized_bytes = sum(item["optimized_bytes"] for item in optimized)
    product_items = [item for item in optimized if any(ref["collection"] == "products" for ref in item["references"])]
    lookup_items = list({item["canonical"]: item for item in optimized if item["canonical"]}.values())
    summary = {"project": PROJECT, "sources": len(originals), "variants": len({item['optimized_file'] for item in optimized}),
               "lookup_entries": len(lookup), "products": len(snapshots["products"]["documents"]),
               "original_bytes": original_bytes, "optimized_bytes": optimized_bytes,
               "product_sources": len(product_items),
               "product_original_bytes": sum(item["original_bytes"] for item in product_items),
               "product_optimized_bytes": sum(item["optimized_bytes"] for item in product_items),
               "lookup_original_bytes": sum(item["original_bytes"] for item in lookup_items),
               "lookup_optimized_bytes": sum(item["optimized_bytes"] for item in lookup_items),
               "distinct_variant_bytes": sum(item["optimized_bytes"] for item in generated.values()),
               "saved_percent": round((1-optimized_bytes/original_bytes)*100, 2), "backup": str(backup),
               "lookup": str(LOOKUP), "comparison": str(backup / "comparacion-6-productos.jpg")}
    write_json(backup / "summary.json", summary)
    return summary


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--backup-dir", required=True, type=Path)
    parser.add_argument("--resume", action="store_true")
    args = parser.parse_args()
    try:
        print(json.dumps(prepare(args.backup_dir.resolve(), args.resume), ensure_ascii=False, indent=2))
    except PreparationError as error:
        raise SystemExit(str(error)) from None
