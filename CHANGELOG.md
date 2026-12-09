# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [5.2.0] — 2026-12-09

### Added

- **Groups**: `data-lightbox-group="…"` scopes prev/next (and the counter) to a
  subset of slides; ungrouped slides form their own group.
- **Media slides**: `<video>` elements are picked up automatically and play with
  native controls; `<iframe data-lightbox="iframe">` opts in. Neither takes zoom
  or pan gestures, and their controls stay visible.
- **Captions** fall back through `alt` → `<figcaption>` → `title` →
  `data-caption`, and an `n / m` counter is shown for multi-slide groups.
- **CSP support**: `docsify-lightbox.css` is generated from the plugin
  (`npm run build:css`) and `injectStyles: false` lets strict-CSP sites load it
  as a real stylesheet. Verified in Chromium with `style-src 'self'`.
- **Keyboard**: `Home`/`End`, `+`/`-`/`0` (zoom), `f` (fullscreen) on top of
  Esc and the arrow keys.
- **Downloads**: the bytes are fetched (same-origin/CORS) and saved through a
  blob URL, so the filename also sticks for cross-origin files.
- **Preloading**: the neighbouring slides are warmed on open, and the lightbox
  image uses `decoding="async"`.
- Public API: `docsifyLightbox.version`.

### Changed

- `window.$docsify.lightbox` gained `videoSelector`, `iframeSelector`,
  `injectStyles`, `preloadNeighbours`, `downloadBlob` and `zoomStep`, plus the
  `counter`, `video` and `fullscreen` labels.
- Non-zoom slides (interactive SVG, video, iframe) never auto-hide the controls.

### Tests

- 45 jsdom tests, including a layout shim so wheel/drag/double-tap/swipe run
  through the real DOM handlers.
- 15 Chromium checks: adds an axe-core audit of the open dialog (zoom and
  interactive), a strict-CSP page, and the earlier gesture/sanitising coverage.
- New `npm run test:visual`: pixel snapshots of the image, `<object>` and
  `inline` modes (`test/__snapshots__/`, platform-keyed, `--update` to refresh).
- New `npm run typecheck`: `tsc --noEmit` over the plugin via `// @ts-check`.
- CI: type checking in the unit jobs, a visual-snapshot job that uploads the
  references it generates, and `build:css --check` in `pretest`.

### Security

- `inline` mode now sanitises the injected SVG: `<script>` elements, every `on*`
  attribute (including inside `<foreignObject>`) and `javascript:`/`vbscript:`/
  `data:text/html` URLs are removed, with entity/whitespace-obfuscated schemes
  normalised first. Previously only `<script>` was stripped, so an inline SVG
  could run handlers with the page's privileges. `<object>` mode is unchanged
  and remains isolated by design.

### Added

- `window.docsifyLightbox.geometry` — pure zoom/pan maths (`zoomStateAt`,
  `clampScale`, `clampOffset`, `contentPointAt`), marked internal, so the
  anchoring/clamping behaviour is unit-tested without a layout engine.

### Fixed

- SMIL could smuggle a `javascript:` URL or an event handler past the inline
  sanitiser: `<set attributeName="href" to="javascript:…">` is applied at runtime
  and only static attributes were inspected. Animation elements that target a
  URL or an `on*` attribute are now dropped (harmless animation is kept).
- Pinch and wheel zoom could throw `Maximum call stack size exceeded` after the
  geometry refactor: the in-factory `clampScale` wrapper shadowed the pure
  helper and called itself. Caught by the new touch e2e check.
- The browser harness now fails a check when the page raised an uncaught
  exception, instead of reporting "the feature did nothing".

### Changed

- Node **20 dropped** (EOL): `engines` is now `>=22` and CI tests Node 22 + 24.
  Dev dependencies moved to jsdom 31 / puppeteer 26 and the workflows to
  `actions/checkout@v7` / `actions/setup-node@v7`.
- Demo site pinned to the stable Docsify `5.1.0` (was `^5.0.0-rc`) and to exact
  plugin versions; the browser suite now also proves the plugin on 5.1.0.
- CI: `permissions: contents: read`, per-job timeouts, a `package contents` job
  (`npm pack` must ship the runtime files and no dev files) and a job that
  rejects a release tag that does not match `package.json`.
- Added `SECURITY.md` (trust model per render mode), `.editorconfig` and
  Dependabot updates for npm and GitHub Actions.
- New npm scripts: `docs:sidebar` (regenerates `_sidebar.md`) and `test:all`.

### Tests

- 30 jsdom tests (added sanitiser + six geometry cases) and 13 Chromium checks
  (added hostile-SVG neutralisation and CDP touch gestures: pinch in/out,
  double-tap, swipe navigation).

## [5.1.0] — 2026-12-08

First version with automated tests, interactive SVG support and per-image opt-out.

### Added

- **Interactive SVG**: `data-lightbox="interactive"` renders the file as
  `<object type="image/svg+xml">` so scripts, links, SMIL and `<foreignObject>`
  HTML work; `data-lightbox="inline"` fetches and injects the SVG (scripts
  stripped, inherits page CSS). Globals `svgMode` and `autoInteractive`.
- **Per-image opt-out**: `data-lightbox="off|none|false|no|disable|disabled"`,
  `.no-lightbox`, `data-no-lightbox`. Images inside `<a>` stay links unless opted
  in with `data-lightbox="zoom"`.
- Config block `window.$docsify.lightbox` (modes, zoom limits, swipe threshold,
  hide delay, loop, preload timeout, selector, labels).
- Public API: `docsifyLightbox.open/close/refresh/items`, including ad-hoc
  slides via `open({ src, alt, mode })`.
- Examples page (`examples/README.md`) with seven worked examples and a
  compatibility matrix.
- 23 jsdom tests (`npm test`) and 11 real-browser checks (`npm run test:e2e`).

### Fixed

- Prev/next listeners were re-bound on every route render, so a single click
  could skip images.
- `findIndex() === -1` produced a wrong neighbour when navigating.
- Preloading had no error path: a broken image left the spinner running forever.
- Navigation timers could stack up; now guarded by a navigation token.
- Injected defaults overrode user stylesheets; they are now injected as the
  first node of `<head>` and scoped to `#image-lightbox`, which also stops theme
  rules such as docsify v5's `button[type] {}` from restyling the controls.
- SVG detection by `src$=".svg"` missed query strings, fragments and data URIs.
- Double-tap zoom used a wrong offset formula, so the zoom target drifted.
- Zoom limits were inconsistent between pinch/wheel/double-tap.
- `Touch`/`TouchList` objects were read inside `requestAnimationFrame`.
- `doneEach` could run before the dialog existed; no idempotency or teardown.
- Competing auto-hide timers; `body.overflow` was not restored; dead code.
- Focus never reached the dialog because it was hidden with a `visibility`
  transition; hiding now uses opacity + `pointer-events` + `inert`.
- Thumbnail clicks were bound per element, which broke as soon as another
  plugin cloned or re-parented images (e.g. `docsify-img-grid`). Clicks are now
  delegated on `document`.
- Auto-hidden controls kept a phantom hit area: an invisible button showed the
  hand cursor and stole clicks. Faded controls are now `pointer-events: none`,
  and the empty control strip no longer swallows backdrop clicks.
- The full-viewport `backdrop-filter` was dropped (it was re-blurred every frame
  while an interactive SVG animated underneath).
- Controls stay visible while an interactive SVG is open, because pointer
  activity inside an `<object>` cannot be observed.

### Changed

- Swipe uses a combined distance/velocity threshold; swipe start/end coordinates
  use `clientX/Y` instead of `screenX/Y`.
- Default styles are scoped to `#image-lightbox`, so overrides use
  `#image-lightbox .lightbox-…` selectors (see README).
- Captions are hidden when empty; download filenames come from the file name
  rather than the alt text.
- Accessibility: `role="dialog"`, `aria-modal`, `aria-live` caption, focus trap
  and focus restore, `prefers-reduced-motion`, labelled controls.
