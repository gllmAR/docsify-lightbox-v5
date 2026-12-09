/**
 * Visual regression snapshots for the three render modes.
 *
 *   npm run test:visual          # compare against test/__snapshots__/<platform>-<mode>.png
 *   npm run test:visual:update   # rewrite the snapshots
 *
 * Snapshots are keyed by platform: font rasterisation differs between macOS and
 * Linux, so a missing snapshot for the current platform is created and reported
 * instead of failing. Generate them on the target platform (CI uploads whatever
 * it creates as an artifact) and commit the result to enable enforcement.
 */
import { createServer } from 'node:http';
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SNAPSHOT_DIR = join(ROOT, 'test', '__snapshots__');
const DIFF_DIR = join(SNAPSHOT_DIR, '__diff__');
const UPDATE = process.argv.includes('--update');
const THRESHOLD = 0.002; // 0.2% of pixels may differ (antialiasing noise)

const require = createRequire(import.meta.url);
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.md': 'text/markdown; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png'
};

const server = createServer((req, res) => {
  const url = decodeURIComponent((req.url || '/').split('?')[0]);
  let file = normalize(join(ROOT, url));
  if (!file.startsWith(ROOT)) {
    res.writeHead(403).end('forbidden');
    return;
  }
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  if (!existsSync(file)) {
    res.writeHead(404).end('not found');
    return;
  }
  res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' });
  createReadStream(file).pipe(res);
});

const port = await new Promise((resolve) => {
  server.listen(0, '127.0.0.1', () => resolve(server.address().port));
});
const siteUrl = `http://127.0.0.1:${port}/index.html`;

let puppeteer = null;
for (const candidate of ['puppeteer', process.env.PUPPETEER_MODULE]) {
  if (!candidate) continue;
  try {
    puppeteer = require(candidate);
    break;
  } catch {
    /* try next */
  }
}
if (!puppeteer) {
  console.log('SKIP: puppeteer not found');
  server.close();
  process.exit(0);
}

let browser;
try {
  browser = await puppeteer.launch({
    headless: true,
    protocolTimeout: 120000,
    args: ['--no-sandbox', '--disable-dev-shm-usage']
  });
} catch (err) {
  console.log('SKIP: could not launch Chromium —', err.message.split('\n')[0]);
  server.close();
  process.exit(0);
}

const tick = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const SCENARIOS = [
  {
    name: 'image',
    hash: '#/images_gallery/',
    open: () => window.docsifyLightbox.open(0)
  },
  {
    name: 'svg-object',
    hash: '#/',
    open: () =>
      window.docsifyLightbox.open({
        src: '/medias/vector-complex.svg',
        alt: 'Vector diagram',
        mode: 'interactive'
      })
  },
  {
    name: 'svg-inline',
    hash: '#/',
    open: () =>
      window.docsifyLightbox.open({
        src: '/medias/vector-complex.svg',
        alt: 'Vector diagram',
        mode: 'inline'
      })
  }
];

mkdirSync(SNAPSHOT_DIR, { recursive: true });

const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
// deterministic rendering: no fades, no smooth scrolling
await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);

let failures = 0;
let created = 0;

for (const scenario of SCENARIOS) {
  await page.goto(`${siteUrl}${scenario.hash}`, { waitUntil: 'networkidle2' });
  await page.waitForFunction(() => !!window.docsifyLightbox, { timeout: 20000 });
  await page.waitForSelector('.markdown-section img');
  await page.evaluate(scenario.open);
  await page.waitForFunction(
    () => document.getElementById('image-lightbox')?.classList.contains('active'),
    { timeout: 20000 }
  );
  // let images decode and the fade finish
  await page.evaluate(async () => {
    const img = document.querySelector('.lightbox-image');
    if (img && img.decode) {
      try {
        await img.decode();
      } catch {
        /* ignore */
      }
    }
  });
  await tick(600);

  const handle = await page.$('#image-lightbox');
  // puppeteer returns a Uint8Array; pngjs needs a Buffer
  const buffer = Buffer.from(await handle.screenshot());
  const name = `${process.platform}-${scenario.name}.png`;
  const file = join(SNAPSHOT_DIR, name);

  if (UPDATE || !existsSync(file)) {
    writeFileSync(file, buffer);
    created++;
    console.log(`${UPDATE ? 'updated' : 'created'} ${name}`);
    continue;
  }

  const expected = PNG.sync.read(readFileSync(file));
  const actual = PNG.sync.read(buffer);
  if (expected.width !== actual.width || expected.height !== actual.height) {
    failures++;
    console.log(`✖ ${name}: size changed (${expected.width}x${expected.height} -> ${actual.width}x${actual.height})`);
    continue;
  }

  const diff = new PNG({ width: actual.width, height: actual.height });
  const changed = pixelmatch(expected.data, actual.data, diff.data, actual.width, actual.height, {
    threshold: 0.1
  });
  const ratio = changed / (actual.width * actual.height);

  if (ratio > THRESHOLD) {
    failures++;
    mkdirSync(DIFF_DIR, { recursive: true });
    writeFileSync(join(DIFF_DIR, name), PNG.sync.write(diff));
    console.log(`✖ ${name}: ${(ratio * 100).toFixed(2)}% pixels differ (diff: test/__snapshots__/__diff__/${name})`);
  } else {
    console.log(`✔ ${name} (${(ratio * 100).toFixed(3)}% diff)`);
  }
}

await browser.close();
server.close();

if (created && !UPDATE) {
  console.log(
    `\n${created} snapshot(s) created for ${process.platform} — commit them to enable enforcement on this platform.`
  );
}
if (failures) {
  console.log(`\n${failures} visual regression(s). Re-run with --update if the change is intended.`);
  process.exit(1);
}
console.log('\nvisual snapshots ok');
