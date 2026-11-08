/* global URL, console */
// EP-031: writes out/sw.js from src/pwa/sw-template.js after `next build`. It lists every file
// of the static export, with each index.html listed by its directory URL ("/wallets/"), and a
// version from the files' contents, so each build has its own cache. Node built-ins only.
import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = fileURLToPath(new URL('../out/', import.meta.url));
const TEMPLATE = fileURLToPath(new URL('../src/pwa/sw-template.js', import.meta.url));

async function walk(dir) {
  const found = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...(await walk(path)));
    else found.push(path);
  }
  return found;
}

const files = (await walk(OUT))
  .map((path) => relative(OUT, path).split(sep).join('/'))
  .filter((path) => path !== 'sw.js')
  .sort();
const hash = createHash('sha256');
for (const file of files) {
  hash.update(file);
  hash.update(await readFile(join(OUT, file)));
}
const version = hash.digest('hex').slice(0, 16);
const urls = files.map((file) =>
  file === 'index.html'
    ? '/'
    : file.endsWith('/index.html')
      ? `/${file.slice(0, -10)}`
      : `/${file}`,
);
const template = await readFile(TEMPLATE, 'utf8');
const worker = template
  .replace("const VERSION = '__VERSION__';", `const VERSION = ${JSON.stringify(version)};`)
  .replace('const FILES = __FILES__;', `const FILES = ${JSON.stringify(urls)};`);
if (worker.includes('const FILES = __FILES__') || worker.includes("'__VERSION__'")) {
  throw new Error('sw-template.js placeholders not found');
}
await writeFile(join(OUT, 'sw.js'), worker);
console.log(`sw.js: ${String(urls.length)} files, version ${version}`);
