/**
 * End-to-end test in a real browser (Puppeteer).
 *
 *   npm run test:e2e
 *
 * Serves the repo, loads the Docsify demo site and exercises the lightbox:
 * open, wheel zoom, Escape, interactive SVG (<object> + script execution),
 * per-image opt-out and single-step navigation.
 *
 * Puppeteer lookup order:
 *   1. local `node_modules`
 *   2. $PUPPETEER_MODULE (path to a puppeteer package)
 *   3. global Homebrew mermaid-cli install (dev convenience)
 */
import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(import.meta.url);

const PUPPETEER_CANDIDATES = [
  'puppeteer',
  process.env.PUPPETEER_MODULE,
  '/opt/homebrew/lib/node_modules/@mermaid-js/mermaid-cli/node_modules/puppeteer'
].filter(Boolean);

let puppeteer = null;
for (const candidate of PUPPETEER_CANDIDATES) {
  try {
    puppeteer = require(candidate);
    break;
  } catch {
    /* try next */
  }
}
if (!puppeteer) {
  console.log('SKIP: puppeteer not found (npm i -D puppeteer or set PUPPETEER_MODULE)');
  process.exit(0);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.md': 'text/markdown; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.json': 'application/json'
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
  const headers = { 'content-type': MIME[extname(file)] || 'application/octet-stream' };
  if (url === '/test/fixtures/csp.html') {
    headers['content-security-policy'] =
      "default-src 'self'; style-src 'self'; script-src 'self' 'unsafe-inline'; img-src 'self' data:";
  }
  res.writeHead(200, headers);
  createReadStream(file).pipe(res);
});

// Always navigate from the demo site, never from whatever page a check left
// behind (e.g. the CSP fixture).
const siteUrl = () => `http://127.0.0.1:${port}/index.html`;

const results = [];
const check = (name, fn) => results.push({ name, fn });

const tick = (ms) => new Promise((r) => setTimeout(r, ms));

const scaleOf = (page) =>
  page.$eval('.lightbox-image', (img) => {
    const m = /matrix\(([^)]+)\)/.exec(getComputedStyle(img).transform);
    return m ? parseFloat(m[1].split(',')[0]) : 1;
  });

// Click the first *eligible* slide. Never "the first <img> on the page": that
// could be a badge or a linked image, which the plugin intentionally skips.
const clickFirstSlide = (page) =>
  page.evaluate(() => {
    const items = window.docsifyLightbox.items();
    if (!items.length) return false;
    items[0].el.click();
    return true;
  });

const waitFor = async (page, fn, timeout = 5000) => {
  const start = Date.now();
  for (;;) {
    if (await page.evaluate(fn)) return true;
    if (Date.now() - start > timeout) return false;
    await tick(100);
  }
};

check('lightbox mounts and stays closed', async (page) => {
  await page.waitForSelector('#image-lightbox');
  assert.equal(await page.$eval('#image-lightbox', (el) => el.getAttribute('aria-hidden')), 'true');
  assert.equal(await page.$eval('#image-lightbox', (el) => el.classList.contains('active')), false);
});

check('clicking a markdown image opens it and closes with Escape', async (page) => {
  assert.equal(await clickFirstSlide(page), true, 'at least one eligible slide');
  await page.waitForFunction(() =>
    document.querySelector('#image-lightbox').classList.contains('active')
  );
  const src = await page.$eval('.lightbox-image', (img) => img.getAttribute('src'));
  assert.match(src, /images_0\.webp$/);
  // dialog semantics: focus lands in the dialog, closed dialog is inert
  assert.equal(
    await page.evaluate(() => document.activeElement.className),
    'lightbox-close',
    'focus should move to the close button'
  );
  assert.equal(await page.$eval('#image-lightbox', (el) => el.inert), false);
  assert.equal(await page.evaluate(() => document.body.style.overflow), 'hidden');
  assert.equal(await page.$eval('#image-lightbox', (el) => el.dataset.mode), 'zoom');

  await page.keyboard.press('Escape');
  await tick(150);
  assert.equal(
    await page.$eval('#image-lightbox', (el) => el.classList.contains('active')),
    false
  );
  assert.equal(await page.evaluate(() => document.body.style.overflow), '');
  assert.equal(await page.$eval('#image-lightbox', (el) => el.inert), true);
  assert.equal(await page.$eval('#image-lightbox', (el) => el.getAttribute('aria-hidden')), 'true');
});

check('wheel over the image zooms, and zoom anchors under the cursor', async (page) => {
  await clickFirstSlide(page);
  await tick(200);

  const box = await page.$eval('.lightbox-image', (img) => {
    const r = img.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });

  await page.mouse.move(box.x, box.y);
  await page.mouse.wheel({ deltaY: -400 });
  await tick(150);
  assert.ok((await scaleOf(page)) > 1.1, 'expected zoom > 1.1');

  // pan while zoomed with a drag
  const before = await page.$eval('.lightbox-image', (img) => img.style.transform);
  await page.mouse.down();
  await page.mouse.move(box.x + 40, box.y + 20, { steps: 5 });
  await page.mouse.up();
  const after = await page.$eval('.lightbox-image', (img) => img.style.transform);
  assert.notEqual(after, before, 'drag should translate a zoomed image');

  // zoom back out snaps to 1
  await page.mouse.wheel({ deltaY: 1200 });
  await tick(350);
  assert.ok((await scaleOf(page)) < 1.1, 'expected snap back to 1');

  await page.keyboard.press('Escape');
  await tick(150);
});

check('interactive SVG renders in <object> and runs its own script', async (page) => {
  const handle = await page.evaluateHandle(() =>
    Array.from(document.querySelectorAll('.markdown-section img')).find(
      (img) => img.dataset.lightbox === 'interactive'
    )
  );
  const clicked = await page.evaluate((el) => {
    if (!el) return false;
    el.click();
    return true;
  }, handle);
  assert.ok(clicked, 'interactive demo image found in README');

  await page.waitForSelector('.lightbox-svg object');
  await tick(500);

  assert.equal(await page.$eval('#image-lightbox', (el) => el.dataset.mode), 'interactive');
  assert.equal(await page.$eval('.lightbox-image', (el) => el.hidden), true);

  const info = await page.evaluate(() => {
    const obj = document.querySelector('.lightbox-svg object');
    const doc = obj.contentDocument;
    return {
      hasSvg: !!doc && !!doc.querySelector('svg'),
      scriptRan: !!doc && doc.documentElement.getAttribute('data-svg-script-ran') === '1',
      animation: !!doc && typeof doc.querySelector('style')?.textContent === 'string'
    };
  });
  assert.equal(info.hasSvg, true, 'object content document has an <svg>');
  assert.equal(info.scriptRan, true, 'scripts inside the SVG executed');
  assert.equal(info.animation, true, 'SVG stylesheet present (CSS animation runs)');

  await page.keyboard.press('Escape');
  await tick(200);
  assert.equal(await page.$('.lightbox-svg object'), null, 'object torn down on close');
});

check('inline SVG is injected into the page (no <object>)', async (page) => {
  const ok = await page.evaluate(() => {
    const el = Array.from(document.querySelectorAll('.markdown-section img')).find(
      (img) => img.dataset.lightbox === 'inline'
    );
    if (!el) return false;
    el.click();
    return true;
  });
  assert.ok(ok, 'inline demo image found');

  const injected = await waitFor(page, () => !!document.querySelector('.lightbox-svg > svg'));
  assert.equal(injected, true, 'inline <svg> injected');
  assert.equal(await page.$('.lightbox-svg object'), null);
  assert.equal(
    await page.evaluate(
      () => document.querySelectorAll('.lightbox-svg svg script').length
    ),
    0,
    'scripts stripped in inline mode'
  );

  await page.keyboard.press('Escape');
  await tick(200);
});

check('opted-out image does not open the lightbox', async (page) => {
  const ok = await page.evaluate(() => {
    const el = Array.from(document.querySelectorAll('.markdown-section img')).find(
      (img) => img.dataset.lightbox === 'off'
    );
    if (!el) return false;
    el.click();
    return true;
  });
  assert.ok(ok, 'opt-out demo image found');
  await tick(200);
  assert.equal(
    await page.$eval('#image-lightbox', (el) => el.classList.contains('active')),
    false
  );
});

check('examples page: script-driven SVG reacts to clicks inside <object>', async (page) => {
  await page.goto(siteUrl() + '#/examples/', { waitUntil: 'networkidle2' });
  await page.waitForSelector('.markdown-section img');
  await tick(300);

  const opened = await page.evaluate(() => {
    const el = Array.from(document.querySelectorAll('.markdown-section img')).find((img) =>
      img.src.endsWith('pipeline-js.svg') && img.dataset.lightbox === 'interactive'
    );
    if (!el) return false;
    el.click();
    return true;
  });
  assert.ok(opened, 'pipeline example found on the examples page');

  await page.waitForSelector('.lightbox-svg object');
  await tick(600);

  const before = await page.evaluate(() => {
    const doc = document.querySelector('.lightbox-svg object').contentDocument;
    return { status: doc.getElementById('status').textContent, done: doc.querySelectorAll('.stage.done').length };
  });
  assert.equal(before.done, 0);
  assert.match(before.status, /0 \/ 4/);

  // click two stages inside the SVG document
  const after = await page.evaluate(() => {
    const doc = document.querySelector('.lightbox-svg object').contentDocument;
    const stages = doc.querySelectorAll('.stage');
    stages[0].dispatchEvent(new doc.defaultView.MouseEvent('click', { bubbles: true }));
    stages[1].dispatchEvent(new doc.defaultView.MouseEvent('click', { bubbles: true }));
    return {
      done: doc.querySelectorAll('.stage.done').length,
      status: doc.getElementById('status').textContent,
      barWidth: Number(doc.getElementById('bar').getAttribute('width'))
    };
  });
  assert.equal(after.done, 2, 'clicking a stage marks it done');
  assert.match(after.status, /2 \/ 4/);
  assert.ok(after.barWidth > 0, 'progress bar updated by the SVG script');

  await page.keyboard.press('Escape');
  await tick(200);
});

check('examples page: ad-hoc docsifyLightbox.open({src}) works', async (page) => {
  const result = await page.evaluate(() =>
    window.docsifyLightbox.open({
      src: './examples/medias/foreignobject-card.svg',
      alt: 'HTML card',
      mode: 'interactive'
    })
  );
  assert.equal(result, true);
  await page.waitForSelector('.lightbox-svg object');
  await tick(500);

  const html = await page.evaluate(() => {
    const doc = document.querySelector('.lightbox-svg object').contentDocument;
    const card = doc.getElementById('card');
    doc.getElementById('toggle').dispatchEvent(new doc.defaultView.MouseEvent('click', { bubbles: true }));
    return { hasCard: !!card, light: card.classList.contains('light') };
  });
  assert.equal(html.hasCard, true, 'foreignObject HTML present');
  assert.equal(html.light, true, 'button inside foreignObject toggled the theme');

  await page.keyboard.press('Escape');
  await tick(200);
});

check('auto-hidden controls stop stealing cursor and clicks', async (page) => {
  await page.goto(siteUrl() + '#/images_gallery/', { waitUntil: 'networkidle2' });
  await page.waitForSelector('.markdown-section img');
  await tick(300);
  await clickFirstSlide(page);
  await page.waitForFunction(() =>
    document.querySelector('#image-lightbox').classList.contains('active')
  );

  // wait past hideDelay (1800ms) so the controls fade out
  await tick(2300);
  const hidden = await page.evaluate(() => {
    const controls = document.querySelector('.lightbox-controls');
    const close = document.querySelector('.lightbox-close');
    const rect = close.getBoundingClientRect();
    const under = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return {
      faded: controls.classList.contains('fade-out'),
      opacity: getComputedStyle(controls).opacity,
      closePointer: getComputedStyle(close).pointerEvents,
      underPointer: under ? under.className : null,
      cursor: under ? getComputedStyle(under).cursor : null
    };
  });
  assert.equal(hidden.faded, true, 'controls should fade out');
  assert.equal(hidden.opacity, '0');
  assert.equal(hidden.closePointer, 'none', 'faded button must not be hit-testable');
  assert.match(
    String(hidden.underPointer),
    /^lightbox(\s|$)/,
    `pointer must reach the backdrop, got ${hidden.underPointer}`
  );
  assert.notEqual(hidden.cursor, 'pointer', 'no phantom hand cursor');

  // clicking the empty control strip is a backdrop click -> closes
  const box = await page.$eval('.lightbox-controls', (el) => el.getBoundingClientRect().toJSON());
  await page.mouse.click(box.x + 60, box.y + box.height / 2);
  await tick(250);
  assert.equal(
    await page.$eval('#image-lightbox', (el) => el.classList.contains('active')),
    false,
    'backdrop click through the strip should close'
  );
});

check('interactive SVG keeps its controls visible (no pointer signal inside <object>)', async (page) => {
  await page.goto(siteUrl() + '#/examples/', { waitUntil: 'networkidle2' });
  await page.waitForSelector('.markdown-section img');
  await tick(300);
  await page.evaluate(() => {
    Array.from(document.querySelectorAll('.markdown-section img'))
      .find((img) => img.src.endsWith('pipeline-js.svg'))
      .click();
  });
  await page.waitForSelector('.lightbox-svg object');
  await tick(2400);
  const state = await page.evaluate(() => {
    const controls = document.querySelector('.lightbox-controls');
    const close = document.querySelector('.lightbox-close');
    const rect = close.getBoundingClientRect();
    const under = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return {
      faded: controls.classList.contains('fade-out'),
      opacity: getComputedStyle(controls).opacity,
      underPointer: under ? under.className : null,
      cursor: under ? getComputedStyle(under).cursor : null
    };
  });
  assert.equal(state.faded, false, 'controls stay visible in interactive mode');
  assert.equal(state.opacity, '1');
  assert.equal(state.underPointer, 'lightbox-close');
  assert.equal(state.cursor, 'pointer', 'the visible button shows the hand cursor');
  await page.keyboard.press('Escape');
  await tick(200);
});

check('inline mode neutralises a hostile SVG in a real browser', async (page) => {
  await page.goto(siteUrl() + '#/examples/', { waitUntil: 'networkidle2' });
  await page.evaluate(() => { window.__pwned = null; });

  const opened = await page.evaluate(() =>
    window.docsifyLightbox.open({
      src: '/test/fixtures/hostile.svg',
      alt: 'hostile',
      mode: 'inline'
    })
  );
  assert.equal(opened, true);
  assert.equal(await waitFor(page, () => !!document.querySelector('.lightbox-svg > svg')), true);
  await tick(200);

  const state = await page.evaluate(() => {
    const svg = document.querySelector('.lightbox-svg > svg');
    const evil = svg.querySelector('#evil');
    // a real click must not reach a handler
    evil.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    evil.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    return {
      pwned: window.__pwned,
      scripts: svg.querySelectorAll('script').length,
      onclick: evil.hasAttribute('onclick'),
      onmouseover: evil.hasAttribute('onmouseover'),
      jsHref: svg.querySelector('#js-link').getAttribute('href'),
      xlinkHref: svg.querySelector('#js-link-2').getAttributeNS(
        'http://www.w3.org/1999/xlink', 'href'
      ),
      entityHref: svg.querySelector('#js-link-3').getAttribute('href'),
      okHref: svg.querySelector('#ok-link').getAttribute('href'),
      rootOnload: svg.hasAttribute('onload'),
      smilRewriters: svg.querySelectorAll('#smil-link set, #smil-handler set').length,
      legitAnimation: !!svg.querySelector('#legit-anim'),
      hrefAfterSmil: (() => {
        const link = svg.querySelector('#smil-link');
        link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        return link.getAttribute('href');
      })()
    };
  });

  assert.equal(state.scripts, 0, 'no <script> survives');
  assert.equal(state.rootOnload, false);
  assert.equal(state.onclick, false);
  assert.equal(state.onmouseover, false);
  assert.equal(state.jsHref, null);
  assert.equal(state.xlinkHref, null);
  assert.equal(state.entityHref, null);
  assert.equal(state.okHref, 'https://docsify.js.org', 'safe links survive');
  assert.equal(state.smilRewriters, 0, 'SMIL attribute rewriters removed');
  assert.equal(state.legitAnimation, true, 'harmless SMIL animation kept');
  assert.equal(state.hrefAfterSmil, '#evil', 'SMIL could not install a javascript: URL');
  assert.equal(state.pwned, null, 'no SVG handler executed in the page context');

  await page.keyboard.press('Escape');
  await tick(200);
});

check('gallery: one Next click advances exactly one image', async (page) => {
  await page.goto(siteUrl() + '#/images_gallery/', { waitUntil: 'networkidle2' });
  await page.waitForSelector('.markdown-section img');
  await tick(300);

  // Expected order comes from the DOM (the gallery is sorted lexicographically).
  const order = await page.evaluate(() =>
    window.docsifyLightbox.items().map((item) => item.src)
  );
  assert.ok(order.length > 3);
  // docsify-img-grid clones every image into a wrapper: clicks must still work
  assert.ok(
    (await page.$$eval('.markdown-section img', (imgs) =>
      imgs.filter((img) => img.closest('.img-grid-item')).length
    )) > 0,
    'gallery images are grid clones'
  );

  await clickFirstSlide(page);
  await page.waitForFunction(() =>
    document.querySelector('#image-lightbox').classList.contains('active')
  );
  assert.equal(await page.$eval('.lightbox-image', (img) => img.src), order[0]);

  for (const step of [1, 2, 3]) {
    await page.click('.lightbox-next');
    await tick(600);
    const src = await page.$eval('.lightbox-image', (img) => img.src);
    assert.ok(
      src.endsWith(order[step]),
      `step ${step}: expected ${order[step]}, got ${src} (duplicate listeners would skip an image)`
    );
  }
});

check('touch: pinch zooms, double-tap zooms, swipe navigates', async (page) => {
  await page.setViewport({ width: 1280, height: 900, hasTouch: true });
  await page.goto(siteUrl() + '#/images_gallery/', { waitUntil: 'networkidle2' });
  await page.waitForSelector('.markdown-section img');
  await tick(300);
  await clickFirstSlide(page);
  await page.waitForFunction(() =>
    document.querySelector('#image-lightbox').classList.contains('active')
  );
  await tick(300);

  const client = await page.createCDPSession();
  const touch = (type, points) =>
    client.send('Input.dispatchTouchEvent', { type, touchPoints: points });

  const box = await page.$eval('.lightbox-image', (img) => {
    const r = img.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });

  // --- pinch out (two fingers moving apart) ---
  await touch('touchStart', [{ x: box.x - 30, y: box.y }, { x: box.x + 30, y: box.y }]);
  for (const gap of [50, 80, 110, 140]) {
    await touch('touchMove', [{ x: box.x - gap, y: box.y }, { x: box.x + gap, y: box.y }]);
    await tick(20);
  }
  await touch('touchEnd', []);
  await tick(350);
  const pinched = await scaleOf(page);
  assert.ok(pinched > 2, `pinch out should zoom, scale=${pinched}`);
  assert.ok(pinched <= 4.01, `pinch must respect maxScale, scale=${pinched}`);

  // --- pinch back in to 1 ---
  await touch('touchStart', [{ x: box.x - 140, y: box.y }, { x: box.x + 140, y: box.y }]);
  for (const gap of [100, 60, 30]) {
    await touch('touchMove', [{ x: box.x - gap, y: box.y }, { x: box.x + gap, y: box.y }]);
    await tick(20);
  }
  await touch('touchEnd', []);
  await tick(350);
  assert.ok((await scaleOf(page)) < 1.05, 'pinch in should return to 1');

  // --- double tap zooms ---
  const tap = async () => {
    await touch('touchStart', [{ x: box.x, y: box.y }]);
    await tick(40);
    await touch('touchEnd', []);
  };
  await tap();
  await tick(90);
  await tap();
  await tick(400);
  const doubleTapped = await scaleOf(page);
  assert.ok(doubleTapped > 2, `double tap should zoom, scale=${doubleTapped}`);

  await page.keyboard.press('Escape');
  await tick(300);
  assert.equal(
    await page.$eval('#image-lightbox', (el) => el.classList.contains('active')),
    false
  );

  // --- swipe left navigates to the next slide ---
  await clickFirstSlide(page);
  await page.waitForFunction(() =>
    document.querySelector('#image-lightbox').classList.contains('active')
  );
  const before = await page.$eval('.lightbox-image', (img) => img.src);
  await touch('touchStart', [{ x: box.x + 130, y: box.y }]);
  for (const dx of [80, 30, -20, -70]) {
    await touch('touchMove', [{ x: box.x + dx, y: box.y }]);
    await tick(20);
  }
  await touch('touchEnd', []);
  await tick(700);
  const after = await page.$eval('.lightbox-image', (img) => img.src);
  assert.notEqual(after, before, 'swipe left should advance one slide');

  await page.setViewport({ width: 1280, height: 900 });
  await page.keyboard.press('Escape');
  await tick(200);
});

check('strict CSP: external stylesheet + injectStyles: false is styled', async (page) => {
  const violations = [];
  const onConsole = (msg) => {
    if (/Content Security Policy/i.test(msg.text())) violations.push(msg.text());
  };
  page.on('console', onConsole);

  await page.goto(`http://127.0.0.1:${port}/test/fixtures/csp.html`, { waitUntil: 'networkidle2' });
  await page.waitForFunction(
    () => document.getElementById('image-lightbox')?.classList.contains('active'),
    { timeout: 15000 }
  );
  await tick(400);

  const state = await page.evaluate(() => {
    const root = document.getElementById('image-lightbox');
    const img = document.querySelector('.lightbox-image');
    const rootStyle = getComputedStyle(root);
    const imgStyle = getComputedStyle(img);
    return {
      position: rootStyle.position,
      background: rootStyle.backgroundColor,
      zIndex: rootStyle.zIndex,
      maxHeight: imgStyle.maxHeight,
      injected: !!document.getElementById('docsify-lightbox-style')
    };
  });

  assert.equal(state.injected, false, 'defaults must not be injected');
  assert.equal(state.position, 'fixed', 'external stylesheet applied');
  assert.notEqual(state.background, 'rgba(0, 0, 0, 0)');
  assert.equal(state.zIndex, '1000');
  assert.ok(
    parseFloat(state.maxHeight) > 100,
    `image sizing applied (max-height ${state.maxHeight})`
  );
  assert.deepEqual(violations, [], `CSP violations: ${violations.join(' | ')}`);

  page.off('console', onConsole);
});

check('a11y: the open dialog passes axe-core (zoom + interactive)', async (page) => {
  const axePath = require.resolve('axe-core/axe.min.js');

  const audit = async () => {
    await page.addScriptTag({ path: axePath });
    const result = await page.evaluate(async () => {
      const context = document.getElementById('image-lightbox');
      const report = await window.axe.run(context, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] }
      });
      return report.violations.map((violation) => ({
        id: violation.id,
        impact: violation.impact,
        nodes: violation.nodes.length,
        help: violation.help
      }));
    });
    return result;
  };

  // --- zoomable image ---
  await page.goto(siteUrl() + '#/images_gallery/', { waitUntil: 'networkidle2' });
  await page.waitForSelector('.markdown-section img');
  await tick(300);
  await clickFirstSlide(page);
  await page.waitForFunction(() =>
    document.querySelector('#image-lightbox').classList.contains('active')
  );
  await tick(300);

  const zoomViolations = (await audit()).filter((v) => v.impact === 'serious' || v.impact === 'critical');
  assert.deepEqual(
    zoomViolations.map((v) => `${v.id} (${v.nodes})`),
    [],
    `axe violations in zoom mode: ${JSON.stringify(zoomViolations)}`
  );

  // --- interactive SVG ---
  await page.goto(siteUrl() + '#/examples/', { waitUntil: 'networkidle2' });
  await page.waitForFunction(
    () =>
      Array.from(document.querySelectorAll('.markdown-section img')).some((img) =>
        img.src.endsWith('pipeline-js.svg')
      ),
    { timeout: 15000 }
  );
  await page.evaluate(() => {
    Array.from(document.querySelectorAll('.markdown-section img'))
      .find((img) => img.src.endsWith('pipeline-js.svg'))
      .click();
  });
  await page.waitForSelector('.lightbox-svg object');
  await tick(600);

  const svgViolations = (await audit()).filter((v) => v.impact === 'serious' || v.impact === 'critical');
  assert.deepEqual(
    svgViolations.map((v) => `${v.id} (${v.nodes})`),
    [],
    `axe violations in interactive mode: ${JSON.stringify(svgViolations)}`
  );

  await page.keyboard.press('Escape');
  await tick(200);
});

check('groups and video slides work in the browser', async (page) => {
  await page.goto(siteUrl() + '#/examples/', { waitUntil: 'networkidle2' });
  await page.waitForFunction(
    () =>
      Array.from(document.querySelectorAll('.markdown-section img')).some(
        (img) => img.dataset.lightboxGroup === 'group-a'
      ),
    { timeout: 15000 }
  );
  await tick(300);

  // --- group navigation stays inside the group ---
  const opened = await page.evaluate(() => {
    const img = Array.from(document.querySelectorAll('.markdown-section img')).find(
      (candidate) => candidate.dataset.lightboxGroup === 'group-a'
    );
    img.click();
    return true;
  });
  assert.equal(opened, true);
  await page.waitForFunction(() =>
    document.querySelector('#image-lightbox').classList.contains('active')
  );
  await tick(300);

  const counter = () =>
    page.$eval('.lightbox-counter', (el) => ({ text: el.textContent, hidden: el.hidden }));
  assert.deepEqual(await counter(), { text: '1 / 3', hidden: false });

  for (const expected of ['2 / 3', '3 / 3', '1 / 3']) {
    await page.click('.lightbox-next');
    await tick(500);
    assert.equal((await counter()).text, expected, 'group navigation wrapped incorrectly');
  }
  await page.keyboard.press('Escape');
  await tick(200);

  // --- video slide ---
  const videoOpened = await page.evaluate(() => {
    const video = document.querySelector('.markdown-section video');
    if (!video) return false;
    video.click();
    return true;
  });
  assert.equal(videoOpened, true, 'video demo found');
  await page.waitForSelector('.lightbox-video');
  await tick(300);

  const videoState = await page.evaluate(() => {
    const el = document.querySelector('.lightbox-video');
    return {
      controls: el.controls,
      src: el.getAttribute('src'),
      mode: document.getElementById('image-lightbox').dataset.mode,
      kind: document.getElementById('image-lightbox').dataset.kind,
      downloadHidden: document.querySelector('.lightbox-download').hidden
    };
  });
  assert.equal(videoState.controls, true);
  assert.ok(videoState.src.endsWith('clip.webm'));
  assert.equal(videoState.mode, 'media');
  assert.equal(videoState.kind, 'video');
  assert.equal(videoState.downloadHidden, false, 'video can be downloaded');

  await page.keyboard.press('Escape');
  await tick(300);
  assert.equal(await page.$('.lightbox-video'), null, 'video element removed on close');
});

/* -------------------------------------------------------------------- run */

const port = await new Promise((resolve) => {
  server.listen(0, '127.0.0.1', () => resolve(server.address().port));
});

let browser;
try {
  browser = await puppeteer.launch({
    headless: true,
    protocolTimeout: 120000,
    args: ['--no-sandbox', '--disable-dev-shm-usage']
  });
} catch (err) {
  // e.g. Chromium was not downloaded (PUPPETEER_SKIP_DOWNLOAD): do not fail the
  // build, and do not break `node --test test/` either.
  console.log('SKIP: could not launch Chromium —', err.message.split('\n')[0]);
  server.close();
  process.exit(0);
}

let failures = 0;
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900 });

  // Any uncaught exception in the page fails the check it happened in: a thrown
  // gesture handler otherwise just looks like "the feature did nothing".
  let pageErrors = [];
  const consoleErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('console', (msg) => {
    // Docsify probes for _sidebar.md in every folder and browsers ask for
    // favicon.ico; those 404s are expected and not plugin errors.
    if (msg.type() === 'error' && !/Failed to load resource/.test(msg.text())) {
      consoleErrors.push(msg.text());
    }
  });

  await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'networkidle2' });
  await waitFor(page, () => !!window.docsifyLightbox, 15000);

  for (const { name, fn } of results) {
    pageErrors = [];
    try {
      await fn(page);
      if (pageErrors.length) {
        throw new Error(`uncaught page error: ${pageErrors[0]}`);
      }
      console.log(`✔ ${name}`);
    } catch (err) {
      failures++;
      console.log(`✖ ${name}`);
      console.log('   ', err.message.split('\n')[0]);
    }
  }

  if (consoleErrors.length) {
    console.log(`\n${consoleErrors.length} console error(s):`);
    for (const message of [...new Set(consoleErrors)]) console.log('  -', message);
  }
} finally {
  await browser.close();
  server.close();
}

console.log(failures ? `\n${failures} e2e check(s) failed` : '\nall e2e checks passed');
process.exit(failures ? 1 : 0);
