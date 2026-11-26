// Mount the existing GitHub Pages publication at /menu/ on the custom domain.
// No account credentials or visitor cookies are sent to the public origin.
const ORIGIN = 'https://gastonmaluff.github.io';
const ORIGIN_BASE = '/MENU-DIGITAL/';
const PUBLIC_BASE = '/menu/';
const MAX_TEXT_BYTES = 4 * 1024 * 1024;

const textTypes = /(?:text\/html|text\/css|(?:application|text)\/(?:javascript|ecmascript))/i;

async function readBoundedText(response) {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > MAX_TEXT_BYTES) {
      await reader.cancel();
      throw new Error('Text asset exceeds rewrite limit');
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (!['GET', 'HEAD'].includes(request.method)) {
      return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
    }

    const canonical = new URL(url);
    canonical.protocol = 'https:';
    if (canonical.hostname === 'nirvana.com.py') canonical.hostname = 'www.nirvana.com.py';
    if (canonical.pathname === '/' || canonical.pathname === '/menu') canonical.pathname = PUBLIC_BASE;
    if (canonical.href !== url.href) return Response.redirect(canonical.href, 308);
    if (!url.pathname.startsWith(PUBLIC_BASE)) return new Response('Not found', { status: 404 });

    const upstream = new URL(ORIGIN_BASE + url.pathname.slice(PUBLIC_BASE.length), ORIGIN);
    upstream.search = url.search;
    const wantsPage = request.headers.get('Accept')?.includes('text/html') ||
      request.headers.get('Sec-Fetch-Dest') === 'document';
    const extensionless = !url.pathname.split('/').filter(Boolean).at(-1)?.includes('.');

    try {
      // Deliberately omit Authorization, Cookie, Referer and conditional validators.
      let response = await fetch(upstream.href, { method: 'GET', redirect: 'manual' });
      if (response.status === 404 && wantsPage && extensionless) {
        await response.body?.cancel();
        response = await fetch(new URL(ORIGIN_BASE, ORIGIN).href, { method: 'GET', redirect: 'manual' });
      }

      const headers = new Headers(response.headers);
      headers.delete('set-cookie');
      const location = headers.get('location');
      if (location) {
        const target = new URL(location, upstream);
        if (target.origin !== ORIGIN || !target.pathname.startsWith(ORIGIN_BASE)) {
          await response.body?.cancel();
          return new Response('Unsupported origin redirect', { status: 502 });
        }
        const localTarget = new URL(url);
        localTarget.pathname = PUBLIC_BASE + target.pathname.slice(ORIGIN_BASE.length);
        localTarget.search = target.search;
        localTarget.hash = target.hash;
        headers.set('location', localTarget.href);
      }

      const type = headers.get('content-type') || '';
      const transform = textTypes.test(type);
      let body = response.body;
      if (transform) {
        body = (await readBoundedText(response)).replaceAll(ORIGIN_BASE, PUBLIC_BASE);
        for (const name of ['content-length', 'content-encoding', 'etag', 'last-modified', 'content-md5', 'digest']) {
          headers.delete(name);
        }
      }
      if (type.includes('text/html') || url.pathname === `${PUBLIC_BASE}sw.js`) {
        headers.set('cache-control', 'no-cache');
      }
      if (request.method === 'HEAD') {
        if (!transform) await response.body?.cancel();
        body = null;
      }
      return new Response(body, { status: response.status, statusText: response.statusText, headers });
    } catch {
      console.error(JSON.stringify({ event: 'nirvana_origin_unavailable', path: url.pathname }));
      return new Response('El menú no está disponible temporalmente. Intentá nuevamente.', {
        status: 502,
        headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
      });
    }
  },
};
