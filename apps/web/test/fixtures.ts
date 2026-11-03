import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test as base } from '@playwright/test';

// Serves the static export (out/) on http://localhost through Playwright routing, as in the
// EP-003a spikes: WebKit here cannot reach a local Node HTTP server. Same files a browser
// would load from a static host.
const ROOT = fileURLToPath(new URL('../out/', import.meta.url));
export const ORIGIN = 'http://localhost';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

async function findFile(pathname: string): Promise<string | null> {
  const safe = normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, '');
  for (const candidate of [safe, join(safe, 'index.html')]) {
    const file = join(ROOT, candidate);
    if (!file.startsWith(ROOT)) return null;
    const info = await stat(file).catch(() => null);
    if (info?.isFile()) return file;
  }
  return null;
}

export const test = base.extend({
  context: async ({ context }, use) => {
    await context.route(`${ORIGIN}/**`, async (route) => {
      const file = await findFile(new URL(route.request().url()).pathname);
      const body = file ?? join(ROOT, '404.html');
      await route.fulfill({
        status: file ? 200 : 404,
        contentType: TYPES[extname(body)] ?? 'application/octet-stream',
        body: await readFile(body),
      });
    });
    await use(context);
  },
});

export { expect } from '@playwright/test';
