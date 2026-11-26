import { ImagePlus } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useMenuImage } from '../../hooks/useMenuImage';
import { normalizeProductDetailImageTransform } from '../../utils/productDetailImageTuning';

const ANALYSIS_SIZE = 512;
const ALPHA_THRESHOLD = 10;
const TARGET_WIDTH_RATIO = 0.84;
const TARGET_HEIGHT_RATIO = 0.86;
const FULL_IMAGE_BOUNDS = { left: 0, top: 0, right: 1, bottom: 1 };

const getVisibleImageBounds = (image) => {
  const ratio = Math.min(1, ANALYSIS_SIZE / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.max(1, Math.round(image.naturalWidth * ratio));
  const height = Math.max(1, Math.round(image.naturalHeight * ratio));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return FULL_IMAGE_BOUNDS;

  context.drawImage(image, 0, 0, width, height);
  const pixels = context.getImageData(0, 0, width, height).data;
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (pixels[(y * width + x) * 4 + 3] <= ALPHA_THRESHOLD) continue;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    }
  }

  if (right < left || bottom < top) return FULL_IMAGE_BOUNDS;

  return {
    left: left / width,
    top: top / height,
    right: (right + 1) / width,
    bottom: (bottom + 1) / height,
  };
};

const getNormalizedImageStyle = ({ bounds, frameSize, imageSize, transform }) => {
  if (!frameSize.width || !frameSize.height || !imageSize.width || !imageSize.height) {
    return { opacity: 0 };
  }

  const fittedScale = Math.min(
    frameSize.width / imageSize.width,
    frameSize.height / imageSize.height,
  );
  const renderedWidth = imageSize.width * fittedScale;
  const renderedHeight = imageSize.height * fittedScale;
  const visibleWidth = Math.max(1, (bounds.right - bounds.left) * renderedWidth);
  const visibleHeight = Math.max(1, (bounds.bottom - bounds.top) * renderedHeight);
  const automaticScale = Math.min(
    (frameSize.width * TARGET_WIDTH_RATIO) / visibleWidth,
    (frameSize.height * TARGET_HEIGHT_RATIO) / visibleHeight,
  );
  const finalScale = automaticScale * transform.scale;
  const visibleCenterX = (bounds.left + bounds.right - 1) * renderedWidth / 2;
  const visibleCenterY = (bounds.top + bounds.bottom - 1) * renderedHeight / 2;
  const translateX = transform.offsetX - visibleCenterX * finalScale;
  const translateY = transform.offsetY - visibleCenterY * finalScale;

  return {
    opacity: 1,
    transform: `translate(${translateX}px, ${translateY}px) scale(${finalScale})`,
  };
};

export default function ProductDetailImage({
  src,
  alt,
  transform,
  loading = 'eager',
}) {
  const { preferredSrc, originalSrc } = useMenuImage(src);
  const frameRef = useRef(null);
  const [failedSources, setFailedSources] = useState([]);
  const [bounds, setBounds] = useState(null);
  const [imageSize, setImageSize] = useState({ width: 0, height: 0 });
  const [frameSize, setFrameSize] = useState({ width: 0, height: 0 });
  const imageSrc = [preferredSrc, originalSrc].find((url) => url && !failedSources.includes(url));
  const normalizedTransform = normalizeProductDetailImageTransform(transform);

  useEffect(() => {
    setFailedSources([]);
  }, [preferredSrc, originalSrc]);

  useEffect(() => {
    setBounds(null);
    setImageSize({ width: 0, height: 0 });
  }, [imageSrc]);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return undefined;

    const updateFrameSize = () => {
      const rect = frame.getBoundingClientRect();
      setFrameSize({ width: rect.width, height: rect.height });
    };

    updateFrameSize();
    const observer = new ResizeObserver(updateFrameSize);
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  const imageStyle = useMemo(
    () => getNormalizedImageStyle({
      bounds: bounds || FULL_IMAGE_BOUNDS,
      frameSize,
      imageSize,
      transform: normalizedTransform,
    }),
    [bounds, frameSize, imageSize, normalizedTransform],
  );

  const handleLoad = (event) => {
    const image = event.currentTarget;
    setImageSize({ width: image.naturalWidth, height: image.naturalHeight });

    try {
      // External originals used full bounds because their canvas was cross-origin.
      // Serving a local variant must not silently change the saved framing.
      const externalOriginal = new URL(originalSrc, window.location.href).origin !== window.location.origin;
      setBounds(imageSrc !== originalSrc && externalOriginal ? FULL_IMAGE_BOUNDS : getVisibleImageBounds(image));
    } catch {
      setBounds(FULL_IMAGE_BOUNDS);
    }
  };

  return (
    <div className="product-detail-image-frame" ref={frameRef}>
      {imageSrc ? (
        <img
          key={imageSrc}
          className="product-detail-image"
          src={imageSrc}
          alt={alt}
          loading={loading}
          decoding="async"
          draggable="false"
          style={imageStyle}
          onLoad={handleLoad}
          onError={() => setFailedSources((current) => [...current, imageSrc])}
        />
      ) : (
        <div className="product-image-placeholder" aria-label={alt}>
          <ImagePlus size={38} strokeWidth={1.4} />
        </div>
      )}
    </div>
  );
}
