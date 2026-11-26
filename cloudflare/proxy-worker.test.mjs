import assert from 'node:assert/strict';
import { test } from 'node:test';
import worker from './proxy-worker.js';

const originalFetch = globalThis.fetch;
const originRoot = 'https://gastonmaluff.github.io/MENU-DIGITAL/';

test('canonical redirects include www, HTTPS and query strings', async () => {
  for (const [input, expected] of [
    ['http://www.nirvana.com.py/menu?tablet=1', 'https://www.nirvana.com.py/menu/?tablet=1'],
    ['https://nirvana.com.py/menu/', 'https://www.nirvana.com.py/menu/'],
    ['https://test.workers.dev/', 'https://test.workers.dev/menu/'],
  ]) {
    const response = await worker.fetch(new Request(input));
    assert.equal(response.status, 308);
    assert.equal(response.headers.get('location'), expected);
  }
});

test('mounted app rewrites paths, isolates visitor credentials and fixes validators', async () => {
  globalThis.fetch = async (input, init) => {
    assert.equal(input, `${originRoot}?tablet=1`);
    assert.deepEqual(init, { method: 'GET', redirect: 'manual' });
    return new Response('<script src="/MENU-DIGITAL/assets/app.js"></script>', {
      headers: { 'content-type': 'text/html', etag: 'old', 'content-length': '60', 'set-cookie': 'private=1' },
    });
  };
  try {
    const response = await worker.fetch(new Request('https://www.nirvana.com.py/menu/?tablet=1', {
      headers: { Cookie: 'private=1', Authorization: 'Bearer private', 'If-None-Match': 'old' },
    }));
    assert.equal(response.status, 200);
    assert.equal(await response.text(), '<script src="/menu/assets/app.js"></script>');
    for (const name of ['etag', 'content-length', 'set-cookie']) assert.equal(response.headers.get(name), null);
    assert.equal(response.headers.get('cache-control'), 'no-cache');
  } finally { globalThis.fetch = originalFetch; }
});

test('navigation gets app shell, missing assets remain 404, HEAD has no body', async () => {
  globalThis.fetch = async (input) => input === originRoot
    ? new Response('app shell', { headers: { 'content-type': 'text/html' } })
    : new Response('missing', { status: 404, headers: { 'content-type': 'text/html' } });
  try {
    const page = await worker.fetch(new Request('https://www.nirvana.com.py/menu/admin/login', {
      headers: { Accept: 'text/html' },
    }));
    assert.equal(page.status, 200);
    assert.equal(await page.text(), 'app shell');
    const asset = await worker.fetch(new Request('https://www.nirvana.com.py/menu/assets/missing.js', {
      headers: { Accept: 'text/html' },
    }));
    assert.equal(asset.status, 404);
    const head = await worker.fetch(new Request('https://www.nirvana.com.py/menu/', { method: 'HEAD' }));
    assert.equal(head.status, 200);
    assert.equal(await head.text(), '');
  } finally { globalThis.fetch = originalFetch; }
});

test('origin redirects stay mounted and service worker remains updatable', async () => {
  globalThis.fetch = async (input) => input.endsWith('sw.js')
    ? new Response('const scope = new URL("./", self.location.href);', {
        headers: { 'content-type': 'application/javascript', 'cache-control': 'max-age=31536000' },
      })
    : new Response(null, { status: 301, headers: { location: `${originRoot}?v=2` } });
  try {
    const redirect = await worker.fetch(new Request('https://www.nirvana.com.py/menu/index.html'));
    assert.equal(redirect.headers.get('location'), 'https://www.nirvana.com.py/menu/?v=2');
    const sw = await worker.fetch(new Request('https://www.nirvana.com.py/menu/sw.js'));
    assert.equal(sw.status, 200);
    assert.equal(sw.headers.get('cache-control'), 'no-cache');
    assert.match(await sw.text(), /self.location.href/);
  } finally { globalThis.fetch = originalFetch; }
});

test('non-menu paths and writes are rejected before fetching the origin', async () => {
  globalThis.fetch = () => { throw new Error('Unexpected origin fetch'); };
  try {
    assert.equal((await worker.fetch(new Request('https://www.nirvana.com.py/private'))).status, 404);
    assert.equal((await worker.fetch(new Request('https://www.nirvana.com.py/menu/', { method: 'POST' }))).status, 405);
  } finally { globalThis.fetch = originalFetch; }
});

test('published bundle smoke test', { skip: !process.env.NIRVANA_LIVE_SMOKE }, async () => {
  const html = await (await worker.fetch(new Request('https://www.nirvana.com.py/menu/'))).text();
  assert.ok(!html.includes('/MENU-DIGITAL/'));
  const scriptPath = html.match(/src="([^\"]+\.js)"/)[1];
  assert.ok(scriptPath.startsWith('/menu/assets/'));
  const script = await (await worker.fetch(new Request(`https://www.nirvana.com.py${scriptPath}`))).text();
  assert.ok(!script.includes('/MENU-DIGITAL/'));
  assert.ok(script.includes('basename:"/menu/"'));
  assert.ok(script.includes('navigator.serviceWorker.register'));
});
