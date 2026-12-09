/**
 * Smoke tests for docsify-lightbox — run with `npm test`.
 *
 * jsdom has no layout, so rect-based gestures are out of scope here; these
 * tests cover plugin wiring, per-image opt-out, interactive SVG rendering,
 * listener duplication and dialog lifecycle.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const HOSTILE_SVG = readFileSync(
  fileURLToPath(new URL('./fixtures/hostile.svg', import.meta.url)),
  'utf8'
);

const PLUGIN_CODE = readFileSync(
  fileURLToPath(new URL('../docsify-lightbox.js', import.meta.url)),
  'utf8'
);

const SVG = `<?xml version="1.0"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <script>window.__pwned = true;<\/script>
  <rect width="100" height="100" />
</svg>`;

function tick(ms = 0) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createEnv({ body = '', config = {}, autoRun = true } = {}) {
  const dom = new JSDOM(
    `<!DOCTYPE html><html><head></head><body>
       <main class="markdown-section">${body}</main>
     </body></html>`,
    { url: 'https://example.com/docs/', runScripts: 'outside-only', pretendToBeVisual: true }
  );

  const { window } = dom;
  window.$docsify = Object.assign({ plugins: [] }, config);
  window.eval(PLUGIN_CODE);

  const hooks = { mounted: [], doneEach: [] };
  const plugin = window.$docsify.plugins[0];
  plugin(
    {
      mounted: (fn) => hooks.mounted.push(fn),
      doneEach: (fn) => hooks.doneEach.push(fn)
    },
    {}
  );

  const runMounted = () => hooks.mounted.forEach((fn) => fn());
  const runDoneEach = () => hooks.doneEach.forEach((fn) => fn());

  if (autoRun) {
    runMounted();
    runDoneEach();
  }

  const document = window.document;
  return {
    dom,
    window,
    document,
    plugin,
    runMounted,
    runDoneEach,
    qs: (sel) => document.querySelector(sel),
    qsa: (sel) => Array.from(document.querySelectorAll(sel)),
    lightbox: () => document.getElementById('image-lightbox'),
    shown: () => document.querySelector('.lightbox-image').getAttribute('src'),
    caption: () => document.querySelector('.lightbox-caption').textContent,
    api: () => window.docsifyLightbox
  };
}

/** Count addEventListener calls per `element-class|type`. */
function countListeners(window) {
  const counts = new Map();
  const original = window.Element.prototype.addEventListener;
  const label = (el) => (typeof el.className === 'string' ? el.className : '') || el.tagName;

  window.Element.prototype.addEventListener = function (type, fn, opts) {
    const key = `${label(this)}|${type}`;
    counts.set(key, (counts.get(key) || 0) + 1);
    return original.call(this, type, fn, opts);
  };
  return counts;
}

/* ------------------------------------------------------------------ setup */

test('registers one accessible dialog and injects zero-specificity styles', () => {
  const env = createEnv({ body: '<img src="a.png" alt="A">' });

  assert.equal(env.qsa('#image-lightbox').length, 1);
  assert.equal(env.lightbox().getAttribute('role'), 'dialog');
  assert.equal(env.lightbox().getAttribute('aria-modal'), 'true');
  assert.equal(env.lightbox().getAttribute('aria-hidden'), 'true');
  assert.equal(env.lightbox().hasAttribute('inert'), true, 'closed dialog is inert');

  const style = env.document.getElementById('docsify-lightbox-style');
  assert.ok(style, 'style block injected');
  // Injected first, so user stylesheets are later in document order and win.
  assert.equal(env.document.head.firstElementChild, style);
  // Scoped to the dialog id so theme rules like `button[type]{}` cannot leak in
  assert.match(style.textContent, /#image-lightbox \{/);
  assert.match(style.textContent, /#image-lightbox \.lightbox-prev/);
  assert.doesNotMatch(style.textContent, /:where\(/);
  // faded-out controls must not keep a phantom hit area (hand cursor + clicks)
  assert.match(style.textContent, /\.fade-out \{[^}]*pointer-events: none/);
  assert.match(style.textContent, /\.lightbox-controls \{[^}]*pointer-events: none/);
});

test('styles are injected only once', () => {
  const env = createEnv({ body: '<img src="a.png">' });
  env.runMounted();
  env.runMounted();
  assert.equal(env.qsa('#docsify-lightbox-style').length, 1);
  assert.equal(env.qsa('#image-lightbox').length, 1);
});

/* ----------------------------------------------------------------- opt-out */

test('per-image opt-out: off value, no-lightbox class and data-no-lightbox', () => {
  const env = createEnv({
    body: [
      '<img src="a.png" alt="A">',
      '<img src="b.png" data-lightbox="off">',
      '<img src="c.png" class="no-lightbox">',
      '<img src="d.png" data-lightbox="none">',
      '<img src="e.png" data-no-lightbox>',
      '<img src="f.png" data-lightbox="zoom">'
    ].join('')
  });

  const srcs = env.api().items().map((item) => item.src.split('/').pop());
  assert.deepEqual([...srcs], ['a.png', 'f.png']);
});

test('images inside links are skipped unless explicitly opted in', () => {
  const env = createEnv({
    body: [
      '<a href="#x"><img src="linked.png"></a>',
      '<a href="#y"><img src="linked2.png" data-lightbox="zoom"></a>',
      '<img src="plain.png">'
    ].join('')
  });

  const srcs = env.api().items().map((item) => item.src.split('/').pop());
  assert.deepEqual([...srcs], ['linked2.png', 'plain.png']);
});

/* --------------------------------------------------------- interactive svg */

test('interactive SVG renders in an <object> with the image hidden', () => {
  const env = createEnv({
    body: '<img src="diagram.svg" alt="Diagram" data-lightbox="interactive">'
  });

  assert.equal(env.api().items()[0].mode, 'interactive');
  env.api().open(0);

  const object = env.qs('.lightbox-svg object');
  assert.ok(object, '<object> created');
  assert.equal(object.getAttribute('type'), 'image/svg+xml');
  assert.ok(object.getAttribute('data').endsWith('diagram.svg'));

  const img = env.qs('.lightbox-image');
  assert.equal(img.hidden, true);
  assert.equal(img.hasAttribute('src'), false);
  assert.equal(env.qs('.lightbox-content').classList.contains('interactive'), true);
  assert.equal(env.caption(), 'Diagram');
  assert.equal(env.lightbox().dataset.mode, 'interactive');
});

test('interactive on a non-SVG falls back to zoom instead of disappearing', () => {
  const env = createEnv({
    body: '<img src="photo.png" data-lightbox="interactive"><img src="pic.jpg">'
  });
  const modes = env.api().items().map((item) => item.mode);
  assert.deepEqual([...modes], ['zoom', 'zoom']);
});

test('closing an interactive slide removes the <object>', () => {
  const env = createEnv({ body: '<img src="diagram.svg" data-lightbox="interactive">' });
  env.api().open(0);
  assert.ok(env.qs('.lightbox-svg object'));
  env.api().close();
  assert.equal(env.qs('.lightbox-svg object'), null);
});

test('inline mode injects sanitised SVG from fetch', async () => {
  const env = createEnv({
    body: '<img src="diagram.svg" data-lightbox="inline">',
    config: { lightbox: { preloadTimeout: 0 } }
  });

  env.window.fetch = async () => ({ ok: true, text: async () => SVG });

  env.api().open(0);
  await tick(20);

  const svg = env.qs('.lightbox-svg > svg');
  assert.ok(svg, 'inline <svg> injected');
  assert.equal(svg.querySelectorAll('script').length, 0, 'script nodes stripped');
  assert.equal(env.lightbox().classList.contains('loading'), false);
});

test('inline mode strips scripts, event handlers and javascript: URLs', async () => {
  const env = createEnv({ body: '<img src="hostile.svg" data-lightbox="inline">' });
  env.window.fetch = async () => ({ ok: true, text: async () => HOSTILE_SVG });

  env.api().open(0);
  await tick(20);

  const svg = env.qs('.lightbox-svg > svg');
  assert.ok(svg, 'inline <svg> injected');
  assert.equal(svg.querySelectorAll('script').length, 0, 'script elements removed');
  assert.equal(svg.hasAttribute('onload'), false, 'root handler removed');

  const evil = env.qs('.lightbox-svg #evil');
  assert.equal(evil.hasAttribute('onclick'), false);
  assert.equal(evil.hasAttribute('onmouseover'), false);

  assert.equal(env.qs('.lightbox-svg #js-link').hasAttribute('href'), false);
  assert.equal(
    env.qs('.lightbox-svg #js-link-2').hasAttributeNS('http://www.w3.org/1999/xlink', 'href'),
    false
  );
  assert.equal(
    env.qs('.lightbox-svg #js-link-3').hasAttribute('href'),
    false,
    'entity-encoded javascript: is still caught'
  );
  assert.equal(env.qs('.lightbox-svg #fo-btn').hasAttribute('onclick'), false, 'foreignObject too');

  // SMIL that would rewrite href/onclick is dropped, harmless animation is kept
  assert.equal(
    env.qs('.lightbox-svg #smil-link').querySelector('set'),
    null,
    'SMIL href rewriter removed'
  );
  assert.equal(
    env.qs('.lightbox-svg #smil-handler').querySelector('set'),
    null,
    'SMIL handler rewriter removed'
  );
  assert.equal(env.qs('.lightbox-svg #smil-link').getAttribute('href'), '#evil');
  assert.ok(env.qs('.lightbox-svg #legit-anim'), 'animateTransform survives');

  // safe links must survive
  assert.equal(
    env.qs('.lightbox-svg #ok-link').getAttribute('href'),
    'https://docsify.js.org'
  );
  assert.equal(env.qs('.lightbox-svg #hash-link').getAttribute('href'), '#evil');
});

test('inline mode falls back to <img> when fetch fails', async () => {
  const env = createEnv({ body: '<img src="diagram.svg" data-lightbox="inline">' });
  env.window.fetch = async () => ({ ok: false, status: 404, text: async () => '' });

  env.api().open(0);
  await tick(20);

  const img = env.qs('.lightbox-image');
  assert.equal(img.hidden, false);
  assert.ok(img.getAttribute('src').endsWith('diagram.svg'));
  assert.equal(env.qs('.lightbox-content').classList.contains('interactive'), false);
});

/* ------------------------------------------------------------- duplicates */

test('prev/next listeners are bound exactly once across route renders', () => {
  const env = createEnv({
    body: '<img src="a.png"><img src="b.png"><img src="c.png">',
    autoRun: false
  });
  const counts = countListeners(env.window);

  env.runMounted();
  env.runDoneEach();
  env.runDoneEach();
  env.runDoneEach();

  assert.equal(counts.get('lightbox-prev|click'), 1);
  assert.equal(counts.get('lightbox-next|click'), 1);
});

test('clicks are delegated: cloned/re-parented thumbnails still open', () => {
  const env = createEnv({ body: '<img src="a.png" alt="A"><img src="b.png" alt="B">' });

  // Simulate docsify-img-grid: images are cloned into wrappers after rendering.
  const grid = env.document.createElement('div');
  grid.className = 'img-grid-item';
  env.qsa('.markdown-section img').forEach((img) => grid.appendChild(img.cloneNode(true)));
  env.qs('.markdown-section').replaceChildren(grid);

  const clone = env.qsa('.markdown-section img')[1];
  assert.equal(clone.dataset.lightboxBound, undefined, 'no binding marker leaks into clones');
  clone.click();

  assert.equal(env.lightbox().classList.contains('active'), true);
  assert.ok(env.shown().endsWith('b.png'));
  assert.equal(env.caption(), 'B');
});

test('no per-image click listeners are attached (delegation only)', () => {
  const env = createEnv({
    body: '<img src="a.png"><img src="b.png">',
    autoRun: false
  });
  const counts = countListeners(env.window);

  env.runMounted();
  env.runDoneEach();
  env.runDoneEach();

  const attrs = counts.get('lightbox-prev|click');
  assert.equal(attrs, 1, 'controls still bound once');
  const thumbKeys = [...counts.keys()].filter((key) => key.startsWith('lightbox-thumb|'));
  assert.deepEqual(thumbKeys, [], 'no listener is attached to individual thumbnails');
});

/* ------------------------------------------------------------- navigation */

test('a single next click advances exactly one image', async () => {
  const env = createEnv({
    body: '<img src="a.png" alt="A"><img src="b.png" alt="B"><img src="c.png" alt="C">',
    config: { lightbox: { preloadTimeout: 0 } }
  });

  env.qsa('.markdown-section img')[0].click();
  assert.ok(env.lightbox().classList.contains('active'));
  assert.ok(env.shown().endsWith('a.png'));

  env.qs('.lightbox-next').click();
  await tick(30);
  assert.ok(env.shown().endsWith('b.png'), `expected b.png, got ${env.shown()}`);
  assert.equal(env.caption(), 'B');

  env.qs('.lightbox-next').click();
  await tick(30);
  assert.ok(env.shown().endsWith('c.png'));

  env.qs('.lightbox-next').click();
  await tick(30);
  assert.ok(env.shown().endsWith('a.png'), 'wraps around');
});

test('navigation buttons are hidden for a single image', () => {
  const env = createEnv({ body: '<img src="only.png">' });
  env.qsa('.markdown-section img')[0].click();
  assert.equal(env.qs('.lightbox-prev').hidden, true);
  assert.equal(env.qs('.lightbox-next').hidden, true);
  assert.equal(env.qs('.lightbox-download').hidden, false);
});

test('download link uses the file name, not the alt text', () => {
  const env = createEnv({ body: '<img src="img/photo.png" alt="Some alt">' });
  env.qsa('.markdown-section img')[0].click();
  const link = env.qs('.lightbox-download');
  assert.equal(link.getAttribute('download'), 'photo.png');
  assert.ok(link.getAttribute('href').endsWith('img/photo.png'));
});

/* ---------------------------------------------------------------- lifecycle */

test('open/close restores body scroll and focus', () => {
  const env = createEnv({ body: '<button id="trigger">open</button><img src="a.png" alt="A">' });
  const thumb = env.qsa('.markdown-section img')[0];
  const trigger = env.qs('#trigger');
  env.document.body.style.overflow = 'scroll';

  trigger.focus();
  thumb.click();
  assert.equal(env.document.body.style.overflow, 'hidden');
  assert.equal(env.lightbox().getAttribute('aria-hidden'), 'false');
  assert.equal(env.document.activeElement, env.qs('.lightbox-close'));
  assert.equal(env.lightbox().hasAttribute('inert'), false, 'open dialog is not inert');

  env.api().close();
  assert.equal(env.document.body.style.overflow, 'scroll', 'previous inline value restored');
  assert.equal(env.lightbox().getAttribute('aria-hidden'), 'true');
  assert.equal(env.document.activeElement, trigger);
});

test('escape closes, arrows navigate', async () => {
  const env = createEnv({
    body: '<img src="a.png"><img src="b.png">',
    config: { lightbox: { preloadTimeout: 0 } }
  });

  const [first] = env.qsa('.markdown-section img');
  first.click();

  const press = (key) => {
    const event = new env.window.KeyboardEvent('keydown', { key, bubbles: true });
    env.document.dispatchEvent(event);
  };

  press('ArrowRight');
  await tick(30);
  assert.ok(env.shown().endsWith('b.png'));

  press('Escape');
  assert.equal(env.lightbox().classList.contains('active'), false);
});

test('route change releases the lightbox instead of leaking state', () => {
  const env = createEnv({ body: '<img src="a.png">' });
  env.qsa('.markdown-section img')[0].click();
  assert.ok(env.lightbox().classList.contains('active'));

  env.runDoneEach();
  assert.equal(env.lightbox().classList.contains('active'), false);
  assert.equal(env.document.body.style.overflow, '');
});

test('API open() accepts an index or a source', () => {
  const env = createEnv({ body: '<img src="a.png"><img src="b.png">' });
  assert.equal(env.api().open(1), true);
  assert.ok(env.shown().endsWith('b.png'));
  env.api().close();
  assert.equal(env.api().open('https://example.com/docs/a.png'), true);
  assert.ok(env.shown().endsWith('a.png'));
  assert.equal(env.api().open(99), false);
});

test('API open() accepts an ad-hoc slide (no thumbnail on the page)', () => {
  const env = createEnv({ body: '<img src="a.png">' });
  assert.equal(
    env.api().open({ src: './medias/pipeline-js.svg', alt: 'Pipeline', mode: 'interactive' }),
    true
  );
  assert.equal(env.lightbox().dataset.mode, 'interactive');
  assert.ok(env.qs('.lightbox-svg object'), 'ad-hoc interactive SVG renders as <object>');
  assert.equal(env.caption(), 'Pipeline');
  assert.equal(env.qs('.lightbox-prev').hidden, true, 'no navigation for a single ad-hoc slide');

  env.api().close();
  assert.equal(env.api().open({ src: './medias/smil-orbit.svg' }), true);
  assert.equal(env.lightbox().dataset.mode, 'zoom', 'defaults to zoom when mode is omitted');
  assert.equal(env.qs('.lightbox-image').hidden, false);
});

test('custom labels and options are honoured', () => {
  const env = createEnv({
    body: '<img src="a.png">',
    config: { lightbox: { labels: { close: 'Fermer' }, maxScale: 6 } }
  });
  assert.equal(env.qs('.lightbox-close').getAttribute('aria-label'), 'Fermer');
  assert.equal(env.qs('.lightbox-prev').getAttribute('aria-label'), 'Previous image');
});

/* -------------------------------------------------------------------- svg */

test('static SVG keeps zoom mode and gets the svg sizing class', () => {
  const env = createEnv({ body: '<img src="art.svg?v=2#frag">' });
  assert.equal(env.api().items()[0].mode, 'zoom');
  env.api().open(0);
  const img = env.qs('.lightbox-image');
  assert.equal(img.classList.contains('lightbox-image--svg'), true, 'query strings must not defeat SVG detection');
  assert.equal(img.hidden, false);
});

test('autoInteractive promotes every SVG to interactive', () => {
  const env = createEnv({
    body: '<img src="art.svg"><img src="pic.png">',
    config: { lightbox: { autoInteractive: true } }
  });
  const modes = env.api().items().map((item) => item.mode);
  assert.deepEqual([...modes], ['interactive', 'zoom']);
});

/* ------------------------------------------------------------- geometry */

const geometry = (env) => env.api().geometry;
const CENTER = { x: 500, y: 300 };
const SIZE = { width: 800, height: 600 };
const LIMITS = { min: 1, max: 4 };
const IDENTITY = { scale: 1, tx: 0, ty: 0 };

test('geometry: zooming at the image centre does not translate', () => {
  const { zoomStateAt } = geometry(createEnv({ body: '' }));
  const next = zoomStateAt(IDENTITY, CENTER, SIZE, CENTER, 2, LIMITS);
  assert.equal(next.scale, 2);
  assert.equal(next.tx, 0);
  assert.equal(next.ty, 0);
});

test('geometry: zooming keeps the content point under the cursor', () => {
  const { zoomStateAt, contentPointAt } = geometry(createEnv({ body: '' }));
  // points far enough from the edges that pan limits do not kick in
  const points = [
    { x: 500, y: 300 },
    { x: 640, y: 300 },
    { x: 500, y: 400 },
    { x: 400, y: 220 }
  ];

  for (const point of points) {
    const before = contentPointAt(IDENTITY, CENTER, point);
    const next = zoomStateAt(IDENTITY, CENTER, SIZE, point, 2.5, LIMITS);
    const after = contentPointAt(next, CENTER, point);
    assert.ok(Math.abs(before.x - after.x) < 1e-9, `x drift at ${JSON.stringify(point)}`);
    assert.ok(Math.abs(before.y - after.y) < 1e-9, `y drift at ${JSON.stringify(point)}`);
  }
});

test('geometry: zoom point offset has the expected sign and magnitude', () => {
  const { zoomStateAt } = geometry(createEnv({ body: '' }));
  const next = zoomStateAt(IDENTITY, CENTER, SIZE, { x: 700, y: 300 }, 2, LIMITS);
  // v = 200, so t' = (700 - 500) - 2 * 200 = -200
  assert.equal(next.tx, -200);
  assert.equal(next.ty, 0);
});

test('geometry: pan offset is clamped to the zoomed overflow', () => {
  const { zoomStateAt, clampOffset } = geometry(createEnv({ body: '' }));
  const next = zoomStateAt(IDENTITY, CENTER, SIZE, { x: 1400, y: 300 }, 2, LIMITS);
  // requested t' = -900, limit = (2 - 1) * 800 / 2 = 400
  assert.equal(next.tx, -400);
  assert.equal(clampOffset(1000, 2, 800, 1), 400);
  assert.equal(clampOffset(-1000, 2, 800, 1), -400);
  assert.equal(clampOffset(37, 1, 800, 1), 0, 'no panning at scale 1');
});

test('geometry: scale is clamped and zooming out resets the translation', () => {
  const { zoomStateAt } = geometry(createEnv({ body: '' }));
  assert.equal(zoomStateAt(IDENTITY, CENTER, SIZE, CENTER, 99, LIMITS).scale, 4);
  assert.equal(zoomStateAt(IDENTITY, CENTER, SIZE, CENTER, 0.2, LIMITS).scale, 1);

  const zoomed = { scale: 2, tx: -100, ty: -50 };
  const out = zoomStateAt(zoomed, CENTER, SIZE, CENTER, 0.5, LIMITS);
  assert.equal(out.scale, 1);
  assert.equal(out.tx, 0);
  assert.equal(out.ty, 0);
});

test('geometry: pinch ratio composes with the gesture start scale', () => {
  const { zoomStateAt, clampScale } = geometry(createEnv({ body: '' }));
  const start = 2;
  const ratio = 1.5;
  const next = zoomStateAt({ scale: start, tx: 0, ty: 0 }, CENTER, SIZE, CENTER, clampScale(start * ratio, 1, 4), LIMITS);
  assert.equal(next.scale, 3);

  const capped = zoomStateAt({ scale: 3, tx: 0, ty: 0 }, CENTER, SIZE, CENTER, clampScale(3 * 4, 1, 4), LIMITS);
  assert.equal(capped.scale, 4);
});

/* ------------------------------------------------- groups, captions, media */

test('groups: prev/next stay inside the same group', async () => {
  const env = createEnv({
    body: [
      '<img src="a.png" data-lightbox-group="one">',
      '<img src="b.png" data-lightbox-group="two">',
      '<img src="c.png" data-lightbox-group="one">',
      '<img src="d.png">',
      '<img src="e.png" data-lightbox-group="one">'
    ].join(''),
    config: { lightbox: { preloadTimeout: 0 } }
  });

  assert.equal(env.api().items().length, 5);
  env.api().open('https://example.com/docs/a.png');
  assert.equal(env.caption(), '');
  assert.equal(env.qs('.lightbox-counter').textContent, '1 / 3');

  env.qs('.lightbox-next').click();
  await tick(30);
  assert.ok(env.shown().endsWith('c.png'), `group jump: ${env.shown()}`);
  assert.equal(env.qs('.lightbox-counter').textContent, '2 / 3');

  env.qs('.lightbox-next').click();
  await tick(30);
  assert.ok(env.shown().endsWith('e.png'));
  assert.equal(env.qs('.lightbox-counter').textContent, '3 / 3');

  // loops back inside the group only
  env.qs('.lightbox-next').click();
  await tick(30);
  assert.ok(env.shown().endsWith('a.png'));
  assert.equal(env.qs('.lightbox-counter').textContent, '1 / 3');

  // the ungrouped image is not reachable from a group
  env.qs('.lightbox-prev').click();
  await tick(30);
  assert.ok(env.shown().endsWith('e.png'));
});

test('ungrouped images form their own group and ignore grouped ones', async () => {
  const env = createEnv({
    body: [
      '<img src="a.png" data-lightbox-group="x">',
      '<img src="b.png">',
      '<img src="c.png">'
    ].join(''),
    config: { lightbox: { preloadTimeout: 0 } }
  });

  env.api().open('https://example.com/docs/b.png');
  assert.equal(env.qs('.lightbox-counter').textContent, '1 / 2');
  env.qs('.lightbox-next').click();
  await tick(30);
  assert.ok(env.shown().endsWith('c.png'));
});

test('captions fall back to figcaption, title and data-caption', () => {
  const env = createEnv({
    body: [
      '<figure><img src="a.png"><figcaption>From figcaption</figcaption></figure>',
      '<img src="b.png" title="From title">',
      '<img src="c.png" data-caption="From data-caption">',
      '<img src="d.png" alt="From alt">'
    ].join('')
  });
  const captions = env.api().items().map((item) => item.alt);
  assert.deepEqual([...captions], [
    'From figcaption',
    'From title',
    'From data-caption',
    'From alt'
  ]);
});

test('video elements become media slides', () => {
  const env = createEnv({
    body: '<video src="clip.mp4" poster="poster.png" title="Clip"></video>'
  });
  const [item] = env.api().items();
  assert.equal(item.kind, 'video');
  assert.equal(item.mode, 'media');

  // clicking the element in the page opens it, like an image
  env.qs('.markdown-section video').click();
  assert.equal(env.lightbox().classList.contains('active'), true, 'video click opens the lightbox');
  const video = env.qs('.lightbox-video');
  assert.ok(video, 'video element created');
  assert.equal(video.controls, true);
  assert.equal(video.getAttribute('poster'), 'poster.png');
  assert.equal(env.lightbox().dataset.mode, 'media');
  assert.equal(env.caption(), 'Clip');
  assert.equal(env.qs('.lightbox-counter').hidden, true);

  env.api().close();
  assert.equal(env.qs('.lightbox-video'), null, 'video removed on close');
});

test('video can be opted out like an image', () => {
  const env = createEnv({
    body: '<video src="clip.mp4" data-lightbox="off"></video><video src="b.mp4"></video>'
  });
  assert.deepEqual([...env.api().items().map((i) => i.src.split('/').pop())], ['b.mp4']);
});

test('iframes are only picked up when they opt in', () => {
  const env = createEnv({
    body: [
      '<iframe src="https://example.com/map"></iframe>',
      '<iframe src="https://example.com/embed" data-lightbox="iframe" title="Embed"></iframe>'
    ].join('')
  });
  const items = env.api().items();
  assert.equal(items.length, 1);
  assert.equal(items[0].kind, 'iframe');

  env.api().open(0);
  const frame = env.qs('.lightbox-frame');
  assert.ok(frame);
  assert.equal(frame.getAttribute('title'), 'Embed');
  assert.equal(env.qs('.lightbox-download').hidden, true, 'cannot download an iframe');
});

test('media slides keep their controls (no pointer signal inside)', async () => {
  const env = createEnv({ body: '<video src="clip.mp4"></video>' });
  env.api().open(0);
  await tick(2000); // longer than hideDelay
  assert.equal(env.qs('.lightbox-controls').classList.contains('fade-out'), false);
});

test('injectStyles: false leaves the page without the injected sheet', () => {
  const env = createEnv({
    body: '<img src="a.png">',
    config: { lightbox: { injectStyles: false } }
  });
  assert.equal(env.document.getElementById('docsify-lightbox-style'), null);
  assert.ok(env.lightbox(), 'dialog still built');
});

/* --------------------------------------------------------- keyboard extras */

test('keyboard: + / - / 0 zoom and Home / End navigate', async () => {
  const env = createEnv({
    body: '<img src="a.png"><img src="b.png"><img src="c.png">',
    config: { lightbox: { preloadTimeout: 0 } }
  });
  env.api().open(0);
  layoutImage(env);

  const press = (key) => {
    env.document.dispatchEvent(new env.window.KeyboardEvent('keydown', { key, bubbles: true }));
  };
  const scale = () => Number(/scale\(([\d.]+)\)/.exec(env.qs('.lightbox-image').style.transform)?.[1] || 1);

  press('+');
  assert.ok(scale() > 1.3, `expected zoom in, got ${scale()}`);
  press('-');
  assert.ok(scale() < 1.05, `expected zoom out, got ${scale()}`);
  press('+');
  press('0');
  assert.equal(scale(), 1);

  press('End');
  await tick(40);
  assert.ok(env.shown().endsWith('c.png'));
  press('Home');
  await tick(40);
  assert.ok(env.shown().endsWith('a.png'));
});

/* ------------------------------------------------------ layout-shim tests */

// jsdom has no layout: give the lightbox image a deterministic box so the DOM
// wrappers around the pure geometry can be exercised too.
function layoutImage(env, box = {}) {
  const img = env.qs('.lightbox-image');
  const rect = Object.assign({ x: 240, y: 150, width: 800, height: 600 }, box);
  const full = {
    left: rect.x,
    top: rect.y,
    width: rect.width,
    height: rect.height,
    right: rect.x + rect.width,
    bottom: rect.y + rect.height,
    x: rect.x,
    y: rect.y
  };
  Object.defineProperty(img, 'getBoundingClientRect', { configurable: true, value: () => full });
  Object.defineProperty(img, 'offsetWidth', { configurable: true, value: rect.width });
  Object.defineProperty(img, 'offsetHeight', { configurable: true, value: rect.height });
  return img;
}

const transformOf = (env) => {
  const style = env.qs('.lightbox-image').style.transform;
  const scale = Number(/scale\(([\d.]+)\)/.exec(style)?.[1] || 1);
  const translate = /translate3d\((-?[\d.]+)px,\s*(-?[\d.]+)px/.exec(style);
  return { scale, tx: Number(translate?.[1] || 0), ty: Number(translate?.[2] || 0), style };
};

function touchEvent(env, type, points) {
  const event = new env.window.Event(type, { bubbles: true, cancelable: true });
  const touches = points.map((point, i) => ({
    clientX: point.x,
    clientY: point.y,
    screenX: point.x,
    screenY: point.y,
    identifier: i
  }));
  Object.defineProperty(event, 'touches', { value: type === 'touchend' ? [] : touches });
  Object.defineProperty(event, 'changedTouches', { value: touches });
  return event;
}

test('wheel over the image zooms around the cursor (DOM path)', () => {
  const env = createEnv({ body: '<img src="a.png">' });
  env.api().open(0);
  const img = layoutImage(env);

  img.dispatchEvent(new env.window.WheelEvent('wheel', {
    deltaY: -300, clientX: 700, clientY: 450, bubbles: true, cancelable: true
  }));

  const { scale, tx } = transformOf(env);
  assert.ok(scale > 1.5, `expected zoom, got ${scale}`);
  assert.ok(tx < 0, `zooming right of centre must pan left, got ${tx}`);

  // wheel outside the image does nothing
  const before = transformOf(env).style;
  img.dispatchEvent(new env.window.WheelEvent('wheel', {
    deltaY: -300, clientX: 10, clientY: 10, bubbles: true, cancelable: true
  }));
  assert.equal(transformOf(env).style, before);
});

test('mouse drag pans a zoomed image and is clamped', () => {
  const env = createEnv({ body: '<img src="a.png">' });
  env.api().open(0);
  const img = layoutImage(env);

  img.dispatchEvent(new env.window.WheelEvent('wheel', {
    deltaY: -400, clientX: 640, clientY: 450, bubbles: true, cancelable: true
  }));
  const zoomed = transformOf(env).scale;

  img.dispatchEvent(new env.window.MouseEvent('mousedown', { clientX: 640, clientY: 450, bubbles: true, cancelable: true }));
  env.document.dispatchEvent(new env.window.MouseEvent('mousemove', { clientX: 700, clientY: 480, bubbles: true }));
  env.document.dispatchEvent(new env.window.MouseEvent('mouseup', { bubbles: true }));

  const { tx, ty } = transformOf(env);
  assert.equal(tx, 60);
  assert.equal(ty, 30);

  // drag far beyond the overflow limit
  img.dispatchEvent(new env.window.MouseEvent('mousedown', { clientX: 640, clientY: 450, bubbles: true, cancelable: true }));
  env.document.dispatchEvent(new env.window.MouseEvent('mousemove', { clientX: 5000, clientY: 5000, bubbles: true }));
  env.document.dispatchEvent(new env.window.MouseEvent('mouseup', { bubbles: true }));

  const maxX = ((zoomed - 1) * 800) / 2;
  assert.ok(Math.abs(transformOf(env).tx) <= maxX + 0.5, 'pan must be clamped');
});

test('double tap zooms, swipe navigates (synthetic touch)', async () => {
  const env = createEnv({
    body: '<img src="a.png"><img src="b.png">',
    config: { lightbox: { preloadTimeout: 0 } }
  });
  env.api().open(0);
  const img = layoutImage(env);
  const root = env.lightbox();

  const tap = () => {
    root.dispatchEvent(touchEvent(env, 'touchstart', [{ x: 700, y: 450 }]));
    root.dispatchEvent(touchEvent(env, 'touchend', [{ x: 700, y: 450 }]));
  };
  tap();
  tap();
  assert.ok(transformOf(env).scale > 2, `double tap should zoom, got ${transformOf(env).scale}`);

  // back to 1 for the swipe
  env.document.dispatchEvent(new env.window.KeyboardEvent('keydown', { key: '0', bubbles: true }));
  assert.equal(transformOf(env).scale, 1);

  const before = env.shown();
  root.dispatchEvent(touchEvent(env, 'touchstart', [{ x: 800, y: 450 }]));
  root.dispatchEvent(touchEvent(env, 'touchmove', [{ x: 700, y: 450 }]));
  root.dispatchEvent(touchEvent(env, 'touchend', [{ x: 600, y: 450 }]));
  await tick(40);

  assert.notEqual(env.shown(), before, 'swipe left should navigate');
  assert.ok(env.shown().endsWith('b.png'));
});

/* ------------------------------------------------------------- download */

test('download fetches the bytes so cross-origin files keep their name', async () => {
  const env = createEnv({ body: '<img src="img/photo.png" alt="Photo">' });
  env.api().open(0);

  const saved = [];
  env.window.URL.createObjectURL = () => 'blob:fake';
  env.window.URL.revokeObjectURL = () => {};
  env.window.fetch = async () => ({
    ok: true,
    blob: async () => new env.window.Blob(['bytes'], { type: 'image/png' })
  });
  env.window.HTMLAnchorElement.prototype.click = function () {
    saved.push({ href: this.getAttribute('href'), download: this.getAttribute('download') });
  };

  env.qs('.lightbox-download').dispatchEvent(
    new env.window.MouseEvent('click', { bubbles: true, cancelable: true })
  );
  await tick(20);

  assert.equal(saved.length, 1, 'one programmatic download');
  assert.equal(saved[0].href, 'blob:fake');
  assert.equal(saved[0].download, 'photo.png');
});

/* -------------------------------------------------------- CSP / stylesheet */

test('the shipped stylesheet matches the injected defaults', () => {
  const pluginSource = readFileSync(
    fileURLToPath(new URL('../docsify-lightbox.js', import.meta.url)),
    'utf8'
  );
  const start = pluginSource.indexOf('var LIGHTBOX_CSS = `') + 'var LIGHTBOX_CSS = `'.length;
  const injected = pluginSource.slice(start, pluginSource.indexOf('`;', start)).trim();

  const shipped = readFileSync(
    fileURLToPath(new URL('../docsify-lightbox.css', import.meta.url)),
    'utf8'
  ).trim();

  assert.ok(
    shipped.endsWith(injected),
    'docsify-lightbox.css is stale — run `npm run build:css`'
  );
});

test('strict CSP setup: external stylesheet + injectStyles: false', () => {
  const env = createEnv({
    body: '<img src="a.png">',
    config: { lightbox: { injectStyles: false } }
  });
  env.api().open(0);
  // the dialog works without the injected sheet; the external one styles it
  assert.equal(env.document.getElementById('docsify-lightbox-style'), null);
  assert.equal(env.lightbox().classList.contains('active'), true);
  assert.ok(env.qs('.lightbox-image').getAttribute('src').endsWith('a.png'));
});

test('mixed slides keep document order', () => {
  const env = createEnv({
    body: [
      '<img src="one.png">',
      '<video src="two.mp4"></video>',
      '<iframe src="https://example.com/embed" data-lightbox="iframe"></iframe>',
      '<img src="three.png">'
    ].join('')
  });

  const order = env.api().items().map((item) => item.kind);
  assert.deepEqual([...order], ['image', 'video', 'iframe', 'image']);
  assert.deepEqual([...env.api().items().map((i) => i.index)], [0, 1, 2, 3]);
});
