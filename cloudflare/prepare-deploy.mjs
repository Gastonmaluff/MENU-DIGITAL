import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import config from './cloudflare.config.ts';

// Build Output Specification v0, as parsed by cf 0.15 / @cloudflare/config 0.18.
// This proxy is already a standalone ESM module and needs no bundling or Vite plugin.
const outputRoot = new URL('./.cloudflare/output/v0/', import.meta.url);
const workerRoot = new URL('workers/default/', outputRoot);
const bundleRoot = new URL('bundle/', workerRoot);
const { entrypoint, ...worker } = config.worker;
const moduleName = 'proxy-worker.js';

await mkdir(bundleRoot, { recursive: true });
await copyFile(new URL(entrypoint, import.meta.url), new URL(moduleName, bundleRoot));
await writeFile(new URL('config.json', outputRoot), JSON.stringify({
  accountId: config.accountId,
  buildContext: { isPreview: false, mode: 'production' },
}, null, 2));
await writeFile(new URL('worker.config.json', workerRoot), JSON.stringify({
  ...worker,
  manifest: {
    type: 'complete',
    mainModule: moduleName,
    modules: { [moduleName]: { type: 'esm' } },
  },
}, null, 2));

console.log(`Prepared ${worker.name} for cf deploy --prebuilt (no upload).`);
