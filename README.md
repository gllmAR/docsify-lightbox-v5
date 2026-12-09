# Docsify Lightbox v5

[![CI](https://github.com/gllmAR/docsify-lightbox-v5/actions/workflows/ci.yml/badge.svg)](https://github.com/gllmAR/docsify-lightbox-v5/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)

A self-contained lightbox plugin for [Docsify](https://docsify.js.org/). One script, no extra CSS required.

Built and tested against Docsify v5 (`5.0.0-rc`); also works with v4.

## Install

Add a single `<script>` tag **after** the Docsify core script:

```html
<script src="https://gllmar.github.io/docsify-lightbox-v5/docsify-lightbox.js"></script>
```

That's it — the default styles are injected automatically.

## Features

- Click any markdown image to open it fullscreen
- Zoom & pan: mouse wheel, click-drag, pinch-to-zoom, double-tap
- Previous / Next with buttons, arrow keys, or swipe
- Auto-hiding controls, captions from alt text, download button
- **Interactive SVG**: scripts, links, `<foreignObject>` HTML, SMIL and CSS animations keep working
- **Per-image opt-out** (and opt-in) via `data-lightbox`
- Dialog semantics: focus trap, focus restore, `aria-live` captions, `prefers-reduced-motion`
- Responsive, mobile-tuned, no dependencies

---

## Interactive SVG

An `<img src="something.svg">` renders the SVG in *secure static mode*: no scripts,
no links, no external references, no `<foreignObject>`. For diagrams that need to
be *interactive* the lightbox renders an `<object>` (or an inline `<svg>`) instead,
so those features work.

Interactive rendering is **opt-in per image** (or globally, see `autoInteractive`):

```html
<img src="./medias/interactive-demo.svg" alt="Build pipeline" data-lightbox="interactive">
```

Inside Docsify markdown you must use raw HTML for that — plain `![alt](x.svg)`
syntax cannot carry attributes.

### Rendering modes

| `data-lightbox` value | Rendered as | Scripts | Links | CSS animations | Page CSS | Note |
|---|---|---|---|---|---|---|
| *(none)* / `zoom` | `<img>` | – | – | – | – | zoom + pan |
| `interactive` / `object` / `iframe` / `svg` | `<object type="image/svg+xml">` | ✅ | ✅ | ✅ | ❌ (isolated) | best fidelity |
| `inline` | inline `<svg>` | ❌ (stripped + sanitised) | ✅ | ✅ | ✅ | inherits your theme |

`svgMode` in the config sets the default renderer for `interactive`; `inline`
always wins when used explicitly.

### Which mode to choose

- **`object` (default)** — full interactivity. The SVG is a separate document:
  its own scripts run, its IDs/CSS cannot clash with the page, and page CSS does
  not leak in. Good for D3/Cytoscape/plotly exports, dashboards, SMIL animation.
- **`inline`** — the file is fetched, sanitised, and the `<svg>` is injected
  into the page. Use this when the diagram should inherit your docsify theme
  (CSS variables, dark mode) and when you want keyboard shortcuts (Esc / ← / →)
  to keep working while the diagram has focus.

  Because the markup lands in your document (unlike `<object>`, it is *not*
  isolated), the sanitiser removes `<script>` elements, every `on*` event
  attribute and `javascript:`/`vbscript:`/`data:text/html` URLs; safe links and
  `#anchors` are kept. So `inline` gives you CSS animation, hover/focus styles,
  links and `<foreignObject>` HTML — but no JavaScript.

### Behaviour in interactive mode

- Zoom, pan, pinch and double-tap are **disabled** for that slide — the SVG owns
  the pointer, so its own interactions win. Swipe navigation also does not fire
  over an `<object>`.
- Prev / next buttons, backdrop click, Esc (in `inline` mode) and the close
  button still work.
- Controls stay visible instead of auto-hiding: pointer moves inside an
  `<object>` cannot be observed, so hiding them would leave no way to bring them
  back without moving to the backdrop.
- The state is exposed as `data-mode="interactive"` (or `"zoom"`) on the
  lightbox root, so you can restyle controls per mode:

```css
.lightbox[data-mode="interactive"] .lightbox-controls { bottom: 12px; }
```

### Sizing & styling hooks

| Element | Class / selector |
|---|---|
| dialog root | `.lightbox` (+ `[data-mode]`, `.active`, `.loading`) |
| content wrapper | `.lightbox-content` (+ `.interactive`) |
| zoomable image | `.lightbox-image` (+ `.lightbox-image--svg`, `.zoomed`, `.panning`) |
| `<object>` | `.lightbox-object` |
| inline SVG host | `.lightbox-svg` (direct child `<svg>`) |
| caption | `.lightbox-caption` |

Interactive slides are sized `92% × min(72vh, 820px)` by default; override
`.lightbox-object` / `.lightbox-svg` if your diagram needs more room.

### Caveats

- An `<object>` is its own document: while it has focus, page-level keyboard
  shortcuts (Esc, ←/→) do not reach the lightbox — click the backdrop or use the
  buttons. Prefer `inline` if that matters.
- Scripts inside an `<object>` run **same-origin or cross-origin**. Only point it
  at SVG files you control. If scripts are not needed, prefer `inline`: its
  markup is sanitised before it reaches your page.
- `inline` mode requires `fetch()` and a same-origin (or CORS-enabled) file; if
  either fails it falls back to a normal zoomable `<img>` automatically.

---

## Opting out per photo

Any of these keeps an image out of the lightbox:

```html
<img src="a.png" data-lightbox="off">
<img src="b.png" data-lightbox="none">
<img src="c.png" class="no-lightbox">
<img src="d.png" data-no-lightbox>
```

Accepted "off" values: `off`, `none`, `false`, `no`, `disable`, `disabled`
(case-insensitive). A `false`/empty data attribute is ignored.

Other rules:

- Images wrapped in a link (`<a><img></a>`) are skipped so the link keeps
  working. Opt one back in with `data-lightbox="zoom"`.
- If `data-lightbox` is set to an interactive mode on a non-SVG file, the image
  falls back to the normal zoomable view instead of breaking.

---

## Configuration

```html
<script>
  window.$docsify = {
    lightbox: {
      svgMode: 'object',      // 'object' | 'inline' — renderer for interactive SVGs
      autoInteractive: false, // true: treat every SVG as interactive
      maxScale: 4,            // maximum zoom
      doubleTapScale: 2.5,    // double-tap / double-click zoom target
      swipeThreshold: 50,     // px of horizontal travel to navigate
      swipeVelocity: 0.35,    // px/ms fast-flick threshold
      hideDelay: 1800,        // ms before controls auto-hide
      loop: true,             // wrap around at first/last image
      preloadTimeout: 10000,  // ms before giving up on a preload
      selector: '.markdown-section img',
      labels: {
        dialog: 'Image viewer',
        prev: 'Previous image',
        next: 'Next image',
        close: 'Close lightbox',
        download: 'Download image'
      }
    }
  };
</script>
```

## Sanitising (inline mode)

`inline` is the only mode that puts foreign markup in your document, so it is
the only one that sanitises. Removed:

- `<script>` elements (they would be inert anyway, but they are dropped)
- every `on*` attribute — `onclick`, `onload`, `onmouseover`, SMIL handlers, and
  the same inside `<foreignObject>`
- `href`/`xlink:href`/`src` values using `javascript:`, `vbscript:` or
  `data:text/html` (entity- and whitespace-obfuscated variants are normalised
  first)

Kept: relative/absolute links, `#fragment` links, `<use>`, `<image>`, CSS, SMIL
timing, `<foreignObject>` HTML.

## Programmatic API

```js
docsifyLightbox.open(0);                       // by index
docsifyLightbox.open('./medias/chart.svg');    // by src of a slide on the page
docsifyLightbox.items();                       // resolved slides for this page
docsifyLightbox.refresh();                     // re-scan the DOM
docsifyLightbox.close();

// ad-hoc slide, no <img> needed in the page:
docsifyLightbox.open({
  src: '/examples/medias/pipeline-js.svg',
  alt: 'Pipeline',
  mode: 'interactive'   // 'interactive' | 'inline' | omitted => zoom
});
```

See [examples/README.md](./examples/README.md) for a live button doing exactly this.

## Customize styles

The injected `<style id="docsify-lightbox-style">` is inserted as the **first**
node of `<head>` and every default is scoped to the dialog id:

```css
#image-lightbox { ... }                 /* the dialog */
#image-lightbox .lightbox-image { ... } /* children */
```

That combination is deliberate:

- the `#image-lightbox` scope outranks theme element rules such as docsify v5's
  `button[type] { padding: … }`, which would otherwise restyle the controls;
- because the block comes *first* in `<head>`, repeating the same selector in
  any stylesheet you add wins by document order — no `!important`, no load-order
  juggling.

```css
#image-lightbox { background-color: rgba(0, 0, 0, 0.95); }
#image-lightbox .lightbox-image { border-radius: 8px; }
#image-lightbox .lightbox-caption { font-family: ui-monospace, monospace; }
```

You can also drop the defaults completely and ship your own sheet (keep the
`#image-lightbox` scope):

```js
document.getElementById('docsify-lightbox-style')?.remove();
```

An optional [docsify-lightbox.css](./docsify-lightbox.css) stub is included with
override examples.

## Accessibility

- `role="dialog"`, `aria-modal="true"`, `aria-hidden` toggling, labelled by the
  image alt text
- Focus moves to the close button on open, is trapped inside the dialog and
  restored to the trigger on close
- Caption is `aria-live="polite"`; decorative icons are `aria-hidden`
- `prefers-reduced-motion` disables transitions

## Development

Requires Node 22+.

```bash
npm install                            # jsdom + puppeteer (dev only)
npx puppeteer browsers install chrome  # only if npm skipped install scripts
npm test                               # 30 jsdom tests: wiring, opt-out, SVG modes,
                                       # sanitiser, zoom geometry, navigation
npm run test:e2e                       # 13 Chromium checks: wheel zoom, pan, pinch,
                                       # double-tap, swipe, <object> scripts, inline
                                       # sanitising, opt-out, hit areas, navigation
```

`test:e2e` resolves Puppeteer from `node_modules`, `$PUPPETEER_MODULE` or a global
install, and skips cleanly when Chromium cannot be launched. CI
(`.github/workflows/ci.yml`) runs the unit tests on Node 22 and 24, the browser
suite on Chromium, checks the `npm pack` contents, and verifies that the
generated `_sidebar.md` is committed.

## Demo

![image](./images_gallery/medias/images_0.webp)

[images gallery](./images_gallery/README.md)

![capy-oke](./medias/capi-oke.svg)

![vector](./medias/vector-complex.svg)

Interactive SVG (open it, then hover/focus the nodes and click the link):

<img src="./medias/interactive-demo.svg" alt="Interactive SVG demo" data-lightbox="interactive">

More, fully worked examples — script-driven pipeline, SMIL, `<foreignObject>`,
clickable nodes, ad-hoc opening — live in
[examples/README.md](./examples/README.md).

Same file rendered inline, so it inherits this page's theme:

<img src="./medias/interactive-demo.svg" alt="Interactive SVG demo (inline)" data-lightbox="inline">

Opted-out image (clicking it does nothing):

<img src="./medias/vector-complex.svg" alt="Not a lightbox image" data-lightbox="off">

## Known limitations & roadmap

- **Strict CSS Content-Security-Policy**: the defaults are injected as a
  `<style>` element, so `style-src` needs `'unsafe-inline'` (or a nonce/hash).
  With a strict policy the dialog opens unstyled. The transform/zoom path is
  already CSP-safe (CSSOM), so the planned fix is shipping the defaults as an
  external stylesheet plus an `injectStyles: false` option.
- `inline` sanitising covers the usual vectors (scripts, `on*` handlers,
  `javascript:` URLs, SMIL attribute rewriters). It is a targeted deny-list, not
  a full HTML sanitiser — for untrusted files prefer `<img>` or `<object>`.
- One gallery per page: `data-lightbox-group="…"` to scope prev/next to a subset
  is not implemented yet.
- Slides are images (and SVG). `<video>`/`<iframe>` slides are not supported.
- `download` is ignored by browsers for cross-origin files; a blob download
  fallback is planned.

## License

[MIT](./LICENSE). See [CHANGELOG.md](./CHANGELOG.md) for release notes.

## How it works

1. `hook.mounted` — injects the stylesheet, builds the dialog, binds gestures
   (touch, wheel, drag, keyboard) exactly once.
2. `hook.doneEach` — on every route render, resolves the page images into slides
   (mode + renderer), binds a click handler once per `<img>`, and releases the
   dialog if it is still open.
3. Clicking a slide preloads the asset (with timeout + error fallback), then
   swaps content with a fade; SVGs in interactive mode replace the `<img>` with
   an `<object>` or an inline `<svg>` and tear it down on close.
