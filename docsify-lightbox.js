// @ts-check
/*!
 * docsify-lightbox v5.2.0
 * Self-contained lightbox plugin for Docsify (v4 / v5).
 *
 * - zoom / pan: wheel, click-drag, pinch, double-tap, swipe navigation
 * - interactive SVG support: rendered as <object> (full JS + links) or inline
 * - per-image opt-out and per-image opt-in
 *
 * Default styles live in <style id="docsify-lightbox-style">, injected as the
 * FIRST node of <head>: ordinary class specificity keeps theme/UA element rules
 * (button {}, a {}) out of the dialog, while any user stylesheet placed after it
 * in document order overrides a default without !important. Remove the block to
 * start from scratch.
 *
 * Config:   window.$docsify.lightbox = { ... }   (see README)
 * API:      window.docsifyLightbox.open(srcOrIndex) / .close() / .refresh()
 */
(function () {
  'use strict';

  /* ------------------------------------------------------------------ consts */

  var SVG_MIME = 'image/svg+xml';

  /**
   * @typedef {Object} DocsifyGlobal
   * @property {Array<(hook: any, vm: any) => void>} [plugins]
   * @property {any} [lightbox]
   *
   * @typedef {Window & {
   *   $docsify?: DocsifyGlobal,
   *   docsifyLightbox?: any
   * }} DocsifyWindow
   */
  var docsifyWindow = /** @type {DocsifyWindow} */ (window);
  var EPS = 0.01;
  var MODE_ZOOM = 'zoom';
  var MODE_INTERACTIVE = 'interactive';
  var MODE_MEDIA = 'media';
  var OFF_VALUES = ['off', 'none', 'false', 'no', 'disable', 'disabled'];

  var DEFAULTS = {
    selector: '.markdown-section img',
    videoSelector: '.markdown-section video',
    iframeSelector: '.markdown-section iframe',
    // How to render an interactive SVG: 'object' (scripts, links, SMIL - fully
    // isolated) or 'inline' (CSS animations + links, inherits page styles).
    svgMode: 'object',
    // Treat every SVG as interactive (per-image opt-in otherwise).
    autoInteractive: false,
    maxScale: 4,
    doubleTapScale: 2.5,
    swipeThreshold: 50,
    swipeVelocity: 0.35, // px per ms that also counts as a swipe
    hideDelay: 1800,
    loop: true,
    preloadTimeout: 10000,
    // inject the defaults as a <style> element; set false for strict CSP and
    // load docsify-lightbox.css yourself
    injectStyles: true,
    // warm the browser cache for the neighbouring slides
    preloadNeighbours: true,
    // fetch same-origin/CORS files so `download` also works cross-origin
    downloadBlob: true,
    // keyboard zoom step (+ / -)
    zoomStep: 1.35,
    labels: {
      dialog: 'Image viewer',
      prev: 'Previous image',
      next: 'Next image',
      close: 'Close lightbox',
      download: 'Download image',
      counter: '{n} / {m}',
      video: 'Video player',
      fullscreen: 'Toggle fullscreen'
    }
  };

  /* -------------------------------------------------------------------- css */

  // Defaults are scoped to #image-lightbox so higher-specificity theme rules
  // (docsify v5 ships `button[type]{...}` and `a:not(.button){...}`) cannot leak
  // into the dialog. The <style> is injected as the FIRST node of <head>, so a
  // user stylesheet with the same selector wins purely by document order.
  var LIGHTBOX_CSS = `#image-lightbox {
  position: fixed;
  inset: 0;
  background-color: rgba(0, 0, 0, 0.9);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  z-index: 1000;
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.3s ease;
  overscroll-behavior: contain;
}
#image-lightbox.active {
  opacity: 1;
  pointer-events: auto;
}
/* Browsers without inert support would leave the closed dialog tabbable. */
#image-lightbox.no-inert:not(.active) {
  visibility: hidden;
}
#image-lightbox .lightbox-content {
  position: relative;
  max-width: 92%;
  max-height: 80%;
  display: flex;
  flex-direction: column;
  align-items: center;
  transition: transform 0.3s ease;
}
#image-lightbox .lightbox-image {
  max-width: 100%;
  max-height: 75vh;
  object-fit: contain;
  box-shadow: 0 5px 25px rgba(0, 0, 0, 0.2);
  border-radius: 4px;
  transition: opacity 0.3s ease, transform 0.15s cubic-bezier(0.4, 0.0, 0.2, 1);
  transform-origin: center;
  touch-action: none;
  will-change: transform;
  cursor: zoom-in;
  backface-visibility: hidden;
  -webkit-backface-visibility: hidden;
}
#image-lightbox .lightbox-image[hidden] {
  display: none;
}
#image-lightbox .lightbox-image--svg {
  width: 80vw;
  height: auto;
}
#image-lightbox .lightbox-image.zoomed {
  cursor: grab;
}
#image-lightbox .lightbox-image.zoomed:active, #image-lightbox .lightbox-image.panning {
  cursor: grabbing;
}
#image-lightbox .lightbox-content.interactive {
  width: 92%;
  max-width: 92%;
  max-height: 82%;
}
#image-lightbox .lightbox-object {
  display: block;
  width: 100%;
  height: min(72vh, 820px);
  border: 0;
  background: transparent;
}
#image-lightbox .lightbox-svg {
  display: block;
  width: 100%;
  max-height: 75vh;
  min-height: 0;
}
#image-lightbox .lightbox-svg > svg {
  display: block;
  width: 100%;
  height: auto;
  max-height: 75vh;
}
#image-lightbox .lightbox-caption {
  color: white;
  padding: 12px 16px;
  text-align: center;
  font-size: 16px;
  width: 100%;
  max-width: 80%;
  margin-bottom: 15px;
  font-weight: 300;
  opacity: 0.9;
  transition: opacity 0.3s ease;
  background-color: rgba(0, 0, 0, 0.5);
  border-radius: 4px;
  backdrop-filter: blur(5px);
  -webkit-backdrop-filter: blur(5px);
}
#image-lightbox .lightbox-caption:empty {
  display: none;
}
#image-lightbox .lightbox-counter {
  position: fixed;
  top: 18px;
  right: 18px;
  z-index: 1001;
  color: white;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  padding: 4px 10px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.15);
  backdrop-filter: blur(5px);
  -webkit-backdrop-filter: blur(5px);
  transition: opacity 0.3s ease;
}
#image-lightbox .lightbox-counter[hidden],
#image-lightbox .lightbox-counter.fade-out {
  display: none;
}
#image-lightbox .lightbox-media {
  display: block;
  width: 100%;
  min-height: 0;
}
#image-lightbox .lightbox-video,
#image-lightbox .lightbox-frame {
  display: block;
  width: 100%;
  height: min(72vh, 820px);
  border: 0;
  border-radius: 8px;
  background: #000;
  object-fit: contain;
}
#image-lightbox .lightbox-controls {
  position: fixed;
  bottom: 30px;
  left: 0;
  right: 0;
  display: flex;
  justify-content: center;
  gap: 20px;
  z-index: 1001;
  transition: opacity 0.3s ease;
  /* the empty strip must not swallow clicks meant for the backdrop */
  pointer-events: none;
}
#image-lightbox .lightbox-close, #image-lightbox .lightbox-prev, #image-lightbox .lightbox-next, #image-lightbox .lightbox-download {
  background: rgba(255, 255, 255, 0.15);
  color: white;
  border: none;
  padding: 0;
  margin: 0;
  outline: none;
  box-shadow: none;
  width: 44px;
  min-width: 0;
  height: 44px;
  font-size: 24px;
  line-height: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: all 0.2s ease;
  border-radius: 50%;
  backdrop-filter: blur(5px);
  -webkit-backdrop-filter: blur(5px);
  text-decoration: none;
  pointer-events: auto;
}
#image-lightbox .lightbox-close:hover, #image-lightbox .lightbox-prev:hover, #image-lightbox .lightbox-next:hover, #image-lightbox .lightbox-download:hover {
  background-color: rgba(255, 255, 255, 0.25);
  transform: scale(1.05);
}
#image-lightbox .lightbox-close:focus-visible, #image-lightbox .lightbox-prev:focus-visible, #image-lightbox .lightbox-next:focus-visible, #image-lightbox .lightbox-download:focus-visible {
  outline: 2px solid #fff;
  outline-offset: 3px;
}
#image-lightbox .lightbox-close:disabled, #image-lightbox .lightbox-prev:disabled, #image-lightbox .lightbox-next:disabled {
  opacity: 0.35;
  cursor: default;
}
#image-lightbox .lightbox-prev[hidden], #image-lightbox .lightbox-next[hidden], #image-lightbox .lightbox-download[hidden] {
  display: none;
}
#image-lightbox .fade-out {
  opacity: 0;
  pointer-events: none;
}
/* buttons opt back in with pointer-events: auto, so they need an explicit off */
#image-lightbox .fade-out .lightbox-close,
#image-lightbox .fade-out .lightbox-prev,
#image-lightbox .fade-out .lightbox-next,
#image-lightbox .fade-out .lightbox-download {
  pointer-events: none;
}
#image-lightbox .lightbox-loading {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 40px;
  height: 40px;
  border: 3px solid rgba(255, 255, 255, 0.2);
  border-radius: 50%;
  border-top-color: white;
  animation: spin 1s ease-in-out infinite;
  display: none;
  pointer-events: none;
}
#image-lightbox.loading .lightbox-loading {
  display: block;
}
@keyframes spin {
to { transform: translate(-50%, -50%) rotate(360deg); }
}
#image-lightbox .lightbox-fade {
  opacity: 0;
  transition: opacity 0.25s ease;
}
#image-lightbox .lightbox-fade-in {
  opacity: 1;
}
.lightbox-thumb {
  cursor: zoom-in;
}
@media (max-width: 768px) {
  #image-lightbox .lightbox-controls {
    bottom: 20px;
  }
  #image-lightbox .lightbox-close,
  #image-lightbox .lightbox-prev,
  #image-lightbox .lightbox-next,
  #image-lightbox .lightbox-download {
    width: 40px;
    height: 40px;
  }
  #image-lightbox .lightbox-caption {
    font-size: 14px;
    padding: 8px 12px;
    margin-bottom: 10px;
  }
}
@media (prefers-reduced-motion: reduce) {
  #image-lightbox,
  #image-lightbox .lightbox-image,
  #image-lightbox .lightbox-caption,
  #image-lightbox .lightbox-controls,
  #image-lightbox .lightbox-content {
    transition-duration: 0.01ms !important;
    transition-delay: 0s !important;
  }
  #image-lightbox .lightbox-loading {
    animation-duration: 3s;
  }
}
`;

  /* ----------------------------------------------------------------- helpers */

  function isSvgUrl(url) {
    if (!url) return false;
    var clean = String(url).split('#')[0].split('?')[0].toLowerCase();
    return clean.slice(-4) === '.svg' || /^data:image\/svg\+xml/.test(String(url).toLowerCase());
  }

  // Attributes that can carry a URL. Any other on* attribute is an event handler.
  var URL_ATTRIBUTES = ['href', 'xlink:href', 'src', 'xlink:src', 'action', 'formaction'];

  // Animation elements can rewrite attributes at runtime (SMIL), which would
  // bypass attribute sanitising: <set attributeName="href" to="javascript:...">.
  var ANIMATION_TAGS = ['set', 'animate', 'animatecolor', 'animatemotion', 'animatetransform'];

  function isDangerousAttributeName(name) {
    var normalized = String(name || '').toLowerCase().trim();
    if (!normalized) return false;
    if (normalized.length > 2 && normalized.slice(0, 2) === 'on') return true;
    return URL_ATTRIBUTES.indexOf(normalized) !== -1;
  }

  function isUnsafeUrl(value) {
    // Decoded attribute values can still hide the scheme behind whitespace or
    // control characters (e.g. "java\nscript:"), so strip them before matching.
    var normalized = String(value).replace(/[\u0000-\u0020]+/g, '').toLowerCase();
    return normalized.indexOf('javascript:') === 0 ||
      normalized.indexOf('vbscript:') === 0 ||
      normalized.indexOf('data:text/html') === 0;
  }

  /**
   * Inline SVGs are injected into the *page* document, so unlike <object> they
   * are not isolated: event-handler attributes and javascript: URLs would run
   * with the page's privileges. Scripts are already inert when inserted via the
   * DOM, but inline handlers do fire, so strip both.
   *
   * Only used for `inline` mode; <object> keeps full interactivity on purpose.
   */
  function sanitizeSvg(root) {
    var nodes = [root].concat(Array.prototype.slice.call(root.querySelectorAll('*')));

    nodes.forEach(function (el) {
      var tag = (el.nodeName || '').toLowerCase();
      if (tag === 'script') {
        if (el.parentNode) el.parentNode.removeChild(el);
        return;
      }
      // drop SMIL that would rewrite a URL or an event handler at runtime
      if (ANIMATION_TAGS.indexOf(tag) !== -1) {
        var target = el.getAttribute('attributeName') || el.getAttribute('attributename');
        if (isDangerousAttributeName(target) && el.parentNode) {
          el.parentNode.removeChild(el);
        }
        return;
      }
      var attributes = Array.prototype.slice.call(el.attributes || []);
      attributes.forEach(function (attr) {
        var name = attr.name.toLowerCase();
        if (name.length > 2 && name.slice(0, 2) === 'on') {
          el.removeAttribute(attr.name);
        } else if (URL_ATTRIBUTES.indexOf(name) !== -1 && isUnsafeUrl(attr.value)) {
          el.removeAttribute(attr.name);
        }
      });
    });

    return root;
  }

  /* ---------------------------------------------------------- geometry ---
   * Pure functions, no DOM access: the zoom/pan maths is the easiest thing to
   * get wrong and the hardest to assert in a layout-less environment, so it
   * lives here and is unit-tested directly (window.docsifyLightbox.geometry).
   */

  var MIN_SCALE = 1;
  var GEOM_EPS = 0.01;

  function clampScaleTo(value, min, max) {
    if (!isFinite(value)) return min;
    return Math.min(max, Math.max(min, value));
  }

  // Largest allowed pan offset for a scale, given the untransformed box size.
  function maxOffset(scale, size, min) {
    if (scale <= min + GEOM_EPS) return 0;
    return (scale - 1) * size / 2;
  }

  function clampOffset(value, scale, size, min) {
    var limit = maxOffset(scale, size, min);
    if (limit === 0) return 0;
    return Math.min(limit, Math.max(-limit, value));
  }

  /** Content-space point currently rendered under a screen point. */
  function contentPointAt(state, center, point) {
    return {
      x: (point.x - center.x - state.tx) / state.scale,
      y: (point.y - center.y - state.ty) / state.scale
    };
  }

  /**
   * Zoom to `requestedScale` keeping the content under `point` stationary.
   *
   * transform is `translate(t) scale(s)` about the layout centre C, so a screen
   * point p maps to base-space v = (p - C - t) / s and must satisfy
   * p = C + t' + s' * v  =>  t' = p - C - s' * v.
   *
   * @param {{scale:number, tx:number, ty:number}} state
   * @param {{x:number, y:number}} center  untransformed layout centre (screen)
   * @param {{width:number, height:number}} size  untransformed layout box
   * @param {{x:number, y:number}} point   screen point to keep fixed
   * @param {number} requestedScale
   * @param {{min:number, max:number}} limits
   * @returns {{scale:number, tx:number, ty:number}} new state (input untouched)
   */
  function zoomStateAt(state, center, size, point, requestedScale, limits) {
    var min = limits.min;
    var scale = clampScaleTo(requestedScale, min, limits.max);
    if (scale <= min + GEOM_EPS) return { scale: min, tx: 0, ty: 0 };

    var v = contentPointAt(state, center, point);
    return {
      scale: scale,
      tx: clampOffset(point.x - center.x - scale * v.x, scale, size.width, min),
      ty: clampOffset(point.y - center.y - scale * v.y, scale, size.height, min)
    };
  }

  function distance(a, b) {
    var dx = a.x - b.x;
    var dy = a.y - b.y;
    return Math.sqrt(dx * dx + dy * dy) || 0.0001;
  }

  function midpoint(a, b) {
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function touchPoint(touch) {
    return { x: touch.clientX, y: touch.clientY };
  }

  function isTypingTarget(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.isContentEditable) return true;
    return /^(input|textarea|select)$/i.test(el.tagName);
  }

  function basename(url) {
    try {
      var clean = String(url).split('#')[0].split('?')[0];
      if (/^data:/i.test(clean)) return '';
      var name = clean.split('/').pop();
      return name ? decodeURIComponent(name) : '';
    } catch (e) {
      return '';
    }
  }

  function injectStyles() {
    if (document.getElementById('docsify-lightbox-style')) return;
    var style = document.createElement('style');
    style.id = 'docsify-lightbox-style';
    style.textContent = LIGHTBOX_CSS;
    // Insert FIRST so every user stylesheet (already in <head> or added later)
    // comes after it in document order and therefore wins at equal specificity.
    document.head.insertBefore(style, document.head.firstChild);
  }

  /* ------------------------------------------------------------------ plugin */

  /**
   * @type {((hook: any, vm: any) => void) & {
   *   open?: (target: any) => boolean,
   *   close?: () => void,
   *   refresh?: () => any[],
   *   items?: () => any[]
   * }}
   */
  var lightboxPlugin = function (hook, vm) {
    var cfg = null;
    var els = {};
    var items = [];
    var current = null;
    var mode = MODE_ZOOM;
    var inited = false;

    // transform state (single source of truth, in CSS px)
    var scale = 1;
    var tx = 0;
    var ty = 0;

    // timers / tokens
    var hideTimer = null;
    var navTimer = null;
    var navToken = 0;
    var svgToken = 0;
    var zoomIdleTimer = null;

    var prevOverflow = '';
    var lastFocus = null;

    // gesture state
    var g = {
      mode: 'idle', // idle | pan | pinch
      startX: 0,
      startY: 0,
      startTime: 0,
      lastX: 0,
      lastY: 0,
      pinchStartDist: 0,
      pinchStartScale: 1,
      mousePan: false,
      suppressClick: false,
      lastTapTime: 0,
      lastTapX: 0,
      lastTapY: 0,
      raf: null
    };

    /* ------------------------------------------------------------- config */

    function readConfig() {
      var user = (docsifyWindow.$docsify && docsifyWindow.$docsify.lightbox) || {};
      var config = {};
      var key;
      for (key in DEFAULTS) {
        if (Object.prototype.hasOwnProperty.call(DEFAULTS, key)) config[key] = DEFAULTS[key];
      }
      for (key in user) {
        if (!Object.prototype.hasOwnProperty.call(user, key)) continue;
        if (key === 'labels') {
          config.labels = {};
          for (var label in DEFAULTS.labels) {
            if (Object.prototype.hasOwnProperty.call(DEFAULTS.labels, label)) {
              config.labels[label] = DEFAULTS.labels[label];
            }
          }
          for (label in user.labels || {}) {
            if (Object.prototype.hasOwnProperty.call(user.labels, label)) {
              config.labels[label] = user.labels[label];
            }
          }
        } else {
          config[key] = user[key];
        }
      }
      return config;
    }

    /* ---------------------------------------------------------------- dom */

    function buildDom() {
      var root = document.createElement('div');
      root.id = 'image-lightbox';
      root.className = 'lightbox';
      root.setAttribute('role', 'dialog');
      root.setAttribute('aria-modal', 'true');
      root.setAttribute('aria-hidden', 'true');
      root.setAttribute('inert', '');
      root.innerHTML =
        '<div class="lightbox-caption" aria-live="polite"></div>' +
        '<div class="lightbox-counter" aria-hidden="true" hidden></div>' +
        '<div class="lightbox-content">' +
          '<div class="lightbox-loading" aria-hidden="true"></div>' +
          '<img src="" alt="" class="lightbox-image" decoding="async" hidden>' +
          '<div class="lightbox-svg"></div>' +
          '<div class="lightbox-media"></div>' +
        '</div>' +
        '<div class="lightbox-controls">' +
          '<button type="button" class="lightbox-prev" aria-label="' + cfg.labels.prev + '">&lsaquo;</button>' +
          '<button type="button" class="lightbox-close" aria-label="' + cfg.labels.close + '">&times;</button>' +
          '<a class="lightbox-download" aria-label="' + cfg.labels.download + '" download hidden>' +
            '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
              'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
              '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>' +
              '<polyline points="7 10 12 15 17 10"></polyline>' +
              '<line x1="12" y1="15" x2="12" y2="3"></line>' +
            '</svg>' +
          '</a>' +
          '<button type="button" class="lightbox-next" aria-label="' + cfg.labels.next + '">&rsaquo;</button>' +
        '</div>';
      document.body.appendChild(root);

      els.root = root;
      els.content = root.querySelector('.lightbox-content');
      els.img = root.querySelector('.lightbox-image');
      els.svgHost = root.querySelector('.lightbox-svg');
      els.mediaHost = root.querySelector('.lightbox-media');
      els.counter = root.querySelector('.lightbox-counter');
      els.caption = root.querySelector('.lightbox-caption');
      els.controls = root.querySelector('.lightbox-controls');
      els.close = root.querySelector('.lightbox-close');
      els.prev = root.querySelector('.lightbox-prev');
      els.next = root.querySelector('.lightbox-next');
      els.download = root.querySelector('.lightbox-download');
    }

    function isActive() {
      return !!(els.root && els.root.classList.contains('active'));
    }

    /* --------------------------------------------------------- transform */

    function applyTransform(animate) {
      if (!els.img || mode !== MODE_ZOOM) return;
      els.img.style.transition = animate ? '' : 'none';
      els.img.style.transform =
        'translate3d(' + tx + 'px, ' + ty + 'px, 0) scale(' + scale + ')';
      els.img.classList.toggle('zoomed', scale > 1 + EPS);
    }

    function scaleLimits() {
      return { min: MIN_SCALE, max: cfg.maxScale };
    }

    function clampScale(value) {
      return clampScaleTo(value, MIN_SCALE, cfg.maxScale);
    }

    // NOTE: layout box of the <img> is used (offset*), never the transformed
    // rect, so panning limits stay stable while zooming.
    function clampTranslate() {
      tx = clampOffset(tx, scale, els.img.offsetWidth, MIN_SCALE);
      ty = clampOffset(ty, scale, els.img.offsetHeight, MIN_SCALE);
    }

    function zoomAt(px, py, nextScale, animate) {
      if (!els.img || mode !== MODE_ZOOM) return;
      // The layout centre C is the rect centre minus the applied translation.
      var rect = els.img.getBoundingClientRect();
      var center = {
        x: rect.left + rect.width / 2 - tx,
        y: rect.top + rect.height / 2 - ty
      };
      var size = { width: els.img.offsetWidth, height: els.img.offsetHeight };
      var next = zoomStateAt(
        { scale: scale, tx: tx, ty: ty },
        center,
        size,
        { x: px, y: py },
        nextScale,
        scaleLimits()
      );
      scale = next.scale;
      tx = next.tx;
      ty = next.ty;
      applyTransform(animate !== false);
    }

    function resetZoom(animate) {
      scale = 1;
      tx = 0;
      ty = 0;
      if (!els.img) return;
      els.img.classList.remove('zoomed', 'panning');
      if (animate) {
        els.img.style.transition = '';
        els.img.style.transform = 'translate3d(0, 0, 0) scale(1)';
        return;
      }
      // Jump without animating, then restore the stylesheet transition so the
      // opacity fade-in still animates.
      els.img.style.transition = 'none';
      els.img.style.transform = 'translate3d(0, 0, 0) scale(1)';
      window.requestAnimationFrame(function () {
        if (scale === 1 && !g.mousePan) els.img.style.transition = '';
      });
    }

    function isInsideImage(point) {
      if (!els.img || els.img.hidden) return false;
      var rect = els.img.getBoundingClientRect();
      return point.x >= rect.left && point.x <= rect.right &&
        point.y >= rect.top && point.y <= rect.bottom;
    }

    /* ------------------------------------------------------------ controls */

    function showControls() {
      clearTimeout(hideTimer);
      if (!els.controls) return;
      els.controls.classList.remove('fade-out');
      els.caption.classList.remove('fade-out');

      // An <object>/<video>/<iframe> swallows pointer events, so we cannot see
      // the user moving over it: keep the controls available instead of guessing.
      if (mode !== MODE_ZOOM) return;

      hideTimer = setTimeout(function () {
        if (!isActive()) return;
        els.controls.classList.add('fade-out');
        els.caption.classList.add('fade-out');
      }, cfg.hideDelay);
    }

    // mousemove fires dozens of times per second; coalesce to one call/frame.
    var controlsRaf = null;
    function showControlsSoon() {
      if (controlsRaf !== null) return;
      controlsRaf = window.requestAnimationFrame(function () {
        controlsRaf = null;
        showControls();
      });
    }

    function updateCounter(siblings, item) {
      if (!els.counter) return;
      if (siblings.length < 2) {
        els.counter.hidden = true;
        els.counter.textContent = '';
        return;
      }
      var position = siblings.indexOf(item) + 1;
      els.counter.hidden = false;
      els.counter.textContent = String(cfg.labels.counter)
        .replace('{n}', String(position))
        .replace('{m}', String(siblings.length));
    }

    function toggleNav(show) {
      var hidden = !show;
      els.prev.hidden = hidden;
      els.next.hidden = hidden;
      els.prev.disabled = hidden;
      els.next.disabled = hidden;
    }

    /* -------------------------------------------------------- items / mode */

    // alt -> <figcaption> (docsify-img-caption) -> title -> data-caption
    function captionFor(el) {
      var alt = (el.getAttribute('alt') || '').trim();
      if (alt) return alt;

      var figure = el.closest ? el.closest('figure') : null;
      var figcaption = figure && figure.querySelector('figcaption');
      if (figcaption && figcaption.textContent.trim()) return figcaption.textContent.trim();

      var title = (el.getAttribute('title') || '').trim();
      if (title) return title;

      return (el.getAttribute('data-caption') || '').trim();
    }

    function groupFor(el) {
      var group = el.getAttribute('data-lightbox-group');
      return group ? group.trim() : null;
    }

    function isOptedOut(el) {
      var raw = (el.getAttribute('data-lightbox') || '').trim().toLowerCase();
      return el.hasAttribute('data-no-lightbox') ||
        el.classList.contains('no-lightbox') ||
        OFF_VALUES.indexOf(raw) !== -1;
    }

    function resolveItem(img) {
      var raw = (img.getAttribute('data-lightbox') || '').trim().toLowerCase();
      var explicit = raw !== '';

      if (isOptedOut(img)) return null;

      // Images wrapped in a link keep their native behaviour unless opted in.
      if (!explicit && img.closest('a')) return null;

      var src = img.currentSrc || img.src || img.getAttribute('src');
      if (!src) return null;

      var svg = isSvgUrl(src);
      var itemMode = MODE_ZOOM;
      var render = cfg.svgMode;

      // Interactive rendering only makes sense for SVG; anything else silently
      // falls back to the normal zoomable image instead of disappearing.
      if (explicit && raw === 'inline' && svg) {
        itemMode = MODE_INTERACTIVE;
        render = 'inline';
      } else if (explicit && svg &&
          (raw === 'interactive' || raw === 'object' || raw === 'iframe' || raw === 'svg')) {
        itemMode = MODE_INTERACTIVE;
      } else if (!explicit && svg && cfg.autoInteractive) {
        itemMode = MODE_INTERACTIVE;
      }

      return {
        el: img,
        kind: 'image',
        index: 0,
        src: src,
        alt: captionFor(img),
        group: groupFor(img),
        mode: itemMode,
        render: render
      };
    }

    function resolveVideo(video) {
      if (isOptedOut(video)) return null;
      var source = video.querySelector('source[src]');
      var src = video.currentSrc || video.getAttribute('src') ||
        (source ? source.src : '');
      if (!src) return null;

      return {
        el: video,
        kind: 'video',
        index: 0,
        src: src,
        poster: video.getAttribute('poster') || '',
        alt: captionFor(video) || video.getAttribute('aria-label') || '',
        group: groupFor(video),
        mode: MODE_MEDIA,
        render: 'video'
      };
    }

    // iframes are only picked up when they opt in, since an embedded map or
    // video player usually wants to stay where it is
    function resolveIframe(frame) {
      var raw = (frame.getAttribute('data-lightbox') || '').trim().toLowerCase();
      if (raw !== 'iframe' && raw !== 'embed') return null;
      var src = frame.getAttribute('src');
      if (!src) return null;

      return {
        el: frame,
        kind: 'iframe',
        index: 0,
        src: src,
        alt: captionFor(frame) || frame.getAttribute('title') || '',
        group: groupFor(frame),
        mode: MODE_MEDIA,
        render: 'iframe'
      };
    }

    function byDocumentOrder(a, b) {
      if (a.el === b.el) return 0;
      if (!a.el || !b.el) return 0;
      // DOCUMENT_POSITION_FOLLOWING
      return a.el.compareDocumentPosition(b.el) & 4 ? -1 : 1;
    }

    function siblingsOf(item) {
      if (!item) return [];
      var group = item.group || null;
      return items.filter(function (candidate) {
        return (candidate.group || null) === group;
      });
    }

    function refreshItems() {
      var found = [];

      function collect(selector, resolver) {
        var nodes;
        try {
          nodes = document.querySelectorAll(selector);
        } catch (e) {
          return;
        }
        for (var i = 0; i < nodes.length; i++) {
          var item = resolver(nodes[i]);
          if (item) found.push(item);
        }
      }

      collect(cfg.selector, resolveItem);
      collect(cfg.videoSelector, resolveVideo);
      collect(cfg.iframeSelector, resolveIframe);

      found.sort(byDocumentOrder);
      for (var i = 0; i < found.length; i++) found[i].index = i;
      items = found;
      return items;
    }

    /* --------------------------------------------------------------- show */

    function clearHost(host) {
      if (!host) return;
      if (typeof host.replaceChildren === 'function') host.replaceChildren();
      else host.innerHTML = '';
    }

    function teardownMedia() {
      svgToken++; // cancels pending inline fetches
      var video = els.mediaHost && els.mediaHost.querySelector('video');
      if (video) {
        try {
          video.pause();
        } catch (e) {
          /* ignore */
        }
        video.removeAttribute('src');
        if (typeof video.load === 'function') video.load();
      }
      clearHost(els.mediaHost);
      clearHost(els.svgHost);
      if (els.content) els.content.classList.remove('interactive');
    }

    function downloadName(item) {
      var name = basename(item.src);
      if (name && name.indexOf('.') > -1) return name;
      var fallback = String(item.alt || 'image').replace(/[\\/:*?"<>|]+/g, '-').trim();
      return fallback || 'image';
    }

    function show(item) {
      var previous = current;
      current = item;
      mode = item.mode;

      var siblings = siblingsOf(item);

      els.root.dataset.mode = mode;
      els.root.dataset.kind = item.kind || 'image';
      els.caption.textContent = item.alt || '';
      els.root.setAttribute('aria-label', item.alt || defaultLabelFor(item));

      updateCounter(siblings, item);
      toggleNav(siblings.length > 1);

      if (els.download) {
        els.download.href = item.src;
        els.download.setAttribute('download', downloadName(item));
        // an embedded frame cannot be downloaded
        els.download.hidden = item.kind === 'iframe';
      }

      teardownMedia();

      if (mode === MODE_MEDIA) {
        els.img.hidden = true;
        els.img.removeAttribute('src');
        els.img.classList.remove('lightbox-fade', 'lightbox-fade-in');
        els.content.classList.add('interactive');
        renderMedia(item);
      } else if (mode === MODE_INTERACTIVE) {
        els.img.hidden = true;
        els.img.removeAttribute('src');
        els.img.classList.remove('lightbox-fade', 'lightbox-fade-in', 'zoomable');
        els.content.classList.add('interactive');
        if (item.render === 'inline') renderInline(item);
        else renderObject(item);
      } else {
        els.img.hidden = false;
        els.img.alt = item.alt || '';
        els.img.classList.toggle('lightbox-image--svg', isSvgUrl(item.src));
        els.content.classList.remove('interactive');
        els.img.src = item.src;
        resetZoom(false);
        els.img.classList.remove('lightbox-fade', 'lightbox-fade-in');
        if (previous !== item) {
          // fade in on the next frame, only if this item is still current
          window.requestAnimationFrame(function () {
            if (current === item) els.img.classList.add('lightbox-fade-in');
          });
        } else {
          els.img.classList.add('lightbox-fade-in');
        }
        preloadNeighbours(item);
      }

      showControls();
    }

    function defaultLabelFor(item) {
      return item.kind === 'video' ? cfg.labels.video : cfg.labels.dialog;
    }

    function preloadNeighbours(item) {
      if (!cfg.preloadNeighbours || item.mode !== MODE_ZOOM) return;
      var siblings = siblingsOf(item);
      if (siblings.length < 2) return;
      var position = siblings.indexOf(item);

      [position - 1, position + 1].forEach(function (offset) {
        var neighbour = siblings[(offset + siblings.length) % siblings.length];
        if (!neighbour || neighbour.mode !== MODE_ZOOM || neighbour === item) return;
        var preload = new Image();
        preload.decoding = 'async';
        preload.src = neighbour.src;
      });
    }

    function renderMedia(item) {
      if (item.render === 'video') {
        var video = document.createElement('video');
        video.className = 'lightbox-video';
        video.controls = true;
        video.autoplay = true;
        video.playsInline = true;
        video.preload = 'metadata';
        if (item.poster) video.poster = item.poster;
        video.src = item.src;
        video.setAttribute('aria-label', item.alt || cfg.labels.video);
        els.mediaHost.appendChild(video);
        els.root.classList.remove('loading');
        return;
      }

      var source = item.el;
      var frame = document.createElement('iframe');
      frame.className = 'lightbox-frame';
      frame.src = item.src;
      frame.setAttribute('title', item.alt || cfg.labels.dialog);
      if (source && source.getAttribute('sandbox') !== null) {
        frame.setAttribute('sandbox', source.getAttribute('sandbox') || '');
      }
      if (source && source.getAttribute('allow')) {
        frame.setAttribute('allow', source.getAttribute('allow'));
      }
      frame.setAttribute('allowfullscreen', '');
      els.mediaHost.appendChild(frame);
      els.root.classList.remove('loading');
    }

    /* --------------------------------------------------------------- svg */

    function renderObject(item) {
      var obj = document.createElement('object');
      obj.className = 'lightbox-object';
      obj.type = SVG_MIME;
      obj.data = item.src;
      obj.setAttribute('aria-label', item.alt || cfg.labels.dialog);

      // Fallback content shown if the SVG cannot be loaded/rendered.
      var fallback = document.createElement('img');
      fallback.src = item.src;
      fallback.alt = item.alt || '';
      fallback.className = 'lightbox-image lightbox-image--svg';
      obj.appendChild(fallback);

      obj.addEventListener('load', function () {
        els.root.classList.remove('loading');
      });
      obj.addEventListener('error', function () {
        els.root.classList.remove('loading');
      });

      els.svgHost.appendChild(obj);
      els.root.classList.remove('loading');
    }

    /**
     * Inline mode: the SVG is fetched, sanitised (scripts removed) and injected
     * into the DOM so the page's own CSS applies. JS inside the SVG will not
     * run; links, CSS animations and :hover/:focus styles do.
     */
    function renderInline(item) {
      var token = ++svgToken;
      els.root.classList.add('loading');

      function fallbackToImage() {
        if (token !== svgToken || current !== item) return;
        els.root.classList.remove('loading');
        mode = MODE_ZOOM;
        els.content.classList.remove('interactive');
        els.img.hidden = false;
        els.img.alt = item.alt || '';
        els.img.classList.add('lightbox-image--svg');
        els.img.src = item.src;
        resetZoom(false);
      }

      if (typeof window.fetch !== 'function' || typeof window.DOMParser !== 'function') {
        fallbackToImage();
        return;
      }

      window.fetch(item.src, { credentials: 'same-origin' })
        .then(function (response) {
          if (!response.ok) throw new Error('HTTP ' + response.status);
          return response.text();
        })
        .then(function (text) {
          if (token !== svgToken) return;
          var doc = new window.DOMParser().parseFromString(
            text,
            /** @type {DOMParserSupportedType} */ (SVG_MIME)
          );
          var root = doc.documentElement;
          if (!root || root.nodeName.toLowerCase() !== 'svg') {
            throw new Error('not an SVG document');
          }
          var imported = document.importNode(sanitizeSvg(root), true);
          els.svgHost.replaceChildren(imported);
          els.root.classList.remove('loading');
        })
        .catch(function () {
          fallbackToImage();
        });
    }

    /* ---------------------------------------------------------- open/close */

    function open(item) {
      if (!item) return;
      if (!isActive()) {
        prevOverflow = document.body.style.overflow;
        lastFocus = document.activeElement;
        document.body.style.overflow = 'hidden';
        els.root.removeAttribute('inert');
        els.root.classList.add('active');
        els.root.setAttribute('aria-hidden', 'false');
      }
      navToken++;
      show(item);
      // The dialog is focusable as soon as it is active: it is hidden with
      // opacity + inert, never with `visibility`, so focus() is not refused.
      if (els.close && typeof els.close.focus === 'function') {
        els.close.focus({ preventScroll: true });
      }
      showControls();
    }

    function close() {
      if (!isActive()) return;
      var restore = lastFocus;
      lastFocus = null;

      navToken++;
      clearTimeout(navTimer);
      clearTimeout(hideTimer);
      clearTimeout(zoomIdleTimer);

      els.root.classList.remove('active', 'loading');
      document.body.style.overflow = prevOverflow || '';
      prevOverflow = '';

      teardownMedia();
      resetZoom(false);
      els.img.removeAttribute('src');
      current = null;
      mode = MODE_ZOOM;

      // Restore focus before hiding the dialog from screen readers.
      if (restore && typeof restore.focus === 'function' && document.contains(restore)) {
        restore.focus({ preventScroll: true });
      }
      els.root.setAttribute('aria-hidden', 'true');
      els.root.setAttribute('inert', '');
    }

    /* ---------------------------------------------------------- navigation */

    function loadSlide(item) {
      var token = ++navToken;
      clearTimeout(navTimer);

      if (mode === MODE_ZOOM && els.img) els.img.classList.add('lightbox-fade');
      els.root.classList.add('loading');

      var settled = false;
      function settle() {
        if (settled || token !== navToken) return;
        settled = true;
        clearTimeout(navTimer);
        els.root.classList.remove('loading');
        show(item);
      }

      // Only images need preloading; SVG and media slides load themselves.
      if (item.mode !== MODE_ZOOM) {
        settle();
        return;
      }

      navTimer = setTimeout(settle, cfg.preloadTimeout);

      var preload = new Image();
      preload.onload = settle;
      preload.onerror = settle; // BUGFIX: never leave the spinner running
      preload.src = item.src;
    }

    function navigate(direction) {
      if (!current) return;
      var siblings = siblingsOf(current);
      if (siblings.length < 2) return;

      var position = siblings.indexOf(current);
      var next;
      if (direction === 'first') next = 0;
      else if (direction === 'last') next = siblings.length - 1;
      else {
        var step = direction === 'prev' || direction === -1 ? -1 : 1;
        next = position + step;
        if (!cfg.loop && (next < 0 || next >= siblings.length)) return;
        next = (next % siblings.length + siblings.length) % siblings.length;
      }
      if (next === position) return;
      loadSlide(siblings[next]);
    }

    /* ------------------------------------------------------------- gestures */

    function cancelRaf() {
      if (g.raf) {
        window.cancelAnimationFrame(g.raf);
        g.raf = null;
      }
    }

    function handleDoubleTap(x, y) {
      if (!isInsideImage({ x: x, y: y })) return;
      var now = Date.now();
      var isDouble = now - g.lastTapTime < 300 &&
        Math.abs(x - g.lastTapX) < 30 &&
        Math.abs(y - g.lastTapY) < 30;

      if (isDouble) {
        g.lastTapTime = 0;
        if (scale > 1 + EPS) resetZoom(true);
        else zoomAt(x, y, cfg.doubleTapScale, true);
      } else {
        g.lastTapTime = now;
        g.lastTapX = x;
        g.lastTapY = y;
      }
    }

    function onTouchStart(e) {
      if (!isActive()) return;
      showControls();
      // Only zoomable images take gestures; SVG/media slides own their pointer.
      if (mode !== MODE_ZOOM) return;
      var touches = e.touches;

      if (touches.length === 1) {
        var point = touchPoint(touches[0]);
        g.mode = scale > 1 + EPS && isInsideImage(point) ? 'pan' : 'tap';
        g.startX = g.lastX = point.x;
        g.startY = g.lastY = point.y;
        g.startTime = Date.now();
        g.suppressClick = false;
        if (g.mode === 'pan') applyTransform(false);
      } else if (touches.length === 2) {
        e.preventDefault();
        cancelRaf();
        g.mode = 'pinch';
        g.suppressClick = true;
        g.pinchStartDist = distance(touchPoint(touches[0]), touchPoint(touches[1]));
        g.pinchStartScale = scale;
        applyTransform(false);
      }
    }

    function onTouchMove(e) {
      if (!isActive() || mode !== MODE_ZOOM) return;
      var touches = e.touches;

      if (touches.length === 2 && g.mode === 'pinch') {
        e.preventDefault();
        // Capture values now: Touch/TouchList objects must not be read inside rAF.
        var a = touchPoint(touches[0]);
        var b = touchPoint(touches[1]);
        var dist = distance(a, b);
        var center = midpoint(a, b);

        cancelRaf();
        g.raf = window.requestAnimationFrame(function () {
          g.raf = null;
          var nextScale = clampScale(g.pinchStartScale * (dist / g.pinchStartDist));
          zoomAt(center.x, center.y, nextScale, false);
        });
        return;
      }

      if (touches.length === 1 && g.mode === 'pan') {
        e.preventDefault();
        var x = touches[0].clientX;
        var y = touches[0].clientY;
        var dx = x - g.lastX;
        var dy = y - g.lastY;
        tx += dx;
        ty += dy;
        g.lastX = x;
        g.lastY = y;

        cancelRaf();
        g.raf = window.requestAnimationFrame(function () {
          g.raf = null;
          clampTranslate();
          applyTransform(false);
        });
      }
    }

    function onTouchEnd(e) {
      if (!isActive() || mode !== MODE_ZOOM) return;
      cancelRaf();

      var gesture = g.mode;
      var touch = e.changedTouches && e.changedTouches[0];
      g.mode = 'idle';

      if (gesture === 'pinch') {
        if (scale < 1 + 0.02) resetZoom(true);
        else {
          clampTranslate();
          applyTransform(true);
        }
        showControls();
        return;
      }

      if (!touch) return;

      var x = touch.clientX;
      var y = touch.clientY;
      var dx = x - g.startX;
      var dy = y - g.startY;
      var elapsed = Date.now() - g.startTime;
      var moved = Math.abs(dx) > 10 || Math.abs(dy) > 10;

      if (gesture === 'pan' && scale > 1 + EPS) {
        clampTranslate();
        applyTransform(true);
        return;
      }

      if (!moved && elapsed < 300) {
        handleDoubleTap(x, y);
        return;
      }

      // swipe navigation (only when not zoomed)
      if (scale <= 1 + EPS) {
        var horizontal = Math.abs(dx);
        var vertical = Math.abs(dy);
        var fast = horizontal / Math.max(elapsed, 1) > cfg.swipeVelocity;
        if (horizontal > vertical && (horizontal > cfg.swipeThreshold || (fast && horizontal > 24))) {
          g.suppressClick = true;
          navigate(dx < 0 ? 'next' : 'prev');
        }
      }
    }

    function onWheel(e) {
      if (!isActive() || mode !== MODE_ZOOM) return;
      if (!isInsideImage({ x: e.clientX, y: e.clientY })) return;

      e.preventDefault();
      var unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1;
      var factor = clamp(Math.exp(-e.deltaY * unit * 0.0015), 0.6, 1.6);
      zoomAt(e.clientX, e.clientY, scale * factor, false);
      showControls();

      clearTimeout(zoomIdleTimer);
      zoomIdleTimer = setTimeout(function () {
        if (!isActive()) return;
        if (scale <= 1 + EPS) resetZoom(true);
        else applyTransform(true);
      }, 200);
    }

    function bindGestures() {
      // touch
      els.root.addEventListener('touchstart', onTouchStart, { passive: false });
      els.root.addEventListener('touchmove', onTouchMove, { passive: false });
      els.root.addEventListener('touchend', onTouchEnd, { passive: true });
      els.root.addEventListener('touchcancel', onTouchEnd, { passive: true });

      // wheel zoom (only over the image, so the caption stays scrollable)
      els.img.addEventListener('wheel', onWheel, { passive: false });

      // mouse drag-to-pan
      els.img.addEventListener('mousedown', function (e) {
        if (!isActive() || mode !== MODE_ZOOM || scale <= 1 + EPS) return;
        e.preventDefault();
        g.mousePan = true;
        g.lastX = e.clientX;
        g.lastY = e.clientY;
        els.img.classList.add('panning');
        applyTransform(false);
      });

      window.addEventListener('mousemove', function (e) {
        if (!g.mousePan) return;
        tx += e.clientX - g.lastX;
        ty += e.clientY - g.lastY;
        g.lastX = e.clientX;
        g.lastY = e.clientY;
        clampTranslate();
        applyTransform(false);
        showControlsSoon();
      }, { passive: true });

      window.addEventListener('mouseup', function () {
        if (!g.mousePan) return;
        g.mousePan = false;
        els.img.classList.remove('panning');
        clampTranslate();
        applyTransform(true);
      }, { passive: true });

      // auto-hiding controls (touchstart already goes through onTouchStart)
      els.root.addEventListener('mousemove', showControlsSoon, { passive: true });

      // click handling
      els.root.addEventListener('click', function (e) {
        if (g.suppressClick) {
          g.suppressClick = false;
          return;
        }
        if (e.target === els.root || e.target === els.content) close();
      });

      // Delegated: other plugins (img-grid, img-caption, lazy loaders) clone or
      // re-parent images after doneEach, which would orphan per-element
      // listeners and leave stale `data-*` markers on the clones.
      document.addEventListener('click', onThumbnailClick);

      els.download.addEventListener('click', onDownloadClick);
      els.close.addEventListener('click', close);
      els.prev.addEventListener('click', function () { navigate('prev'); });
      els.next.addEventListener('click', function () { navigate('next'); });

      // keyboard
      document.addEventListener('keydown', function (e) {
        if (!isActive() || isTypingTarget(e.target)) return;
        if (e.key === 'Escape') {
          e.preventDefault();
          close();
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          navigate('prev');
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          navigate('next');
        } else if (e.key === 'Home') {
          e.preventDefault();
          navigate('first');
        } else if (e.key === 'End') {
          e.preventDefault();
          navigate('last');
        } else if (e.key === '+' || e.key === '=') {
          e.preventDefault();
          zoomCentreBy(cfg.zoomStep);
        } else if (e.key === '-' || e.key === '_') {
          e.preventDefault();
          zoomCentreBy(1 / cfg.zoomStep);
        } else if (e.key === '0') {
          e.preventDefault();
          resetZoom(true);
        } else if (e.key === 'f' || e.key === 'F') {
          e.preventDefault();
          toggleFullscreen();
        } else if (e.key === 'Tab') {
          trapFocus(e);
        }
      });
    }

    // `download` is ignored for cross-origin files; fetching the bytes and
    // handing the browser a blob URL makes the filename stick.
    function onDownloadClick(event) {
      if (!cfg.downloadBlob || !current || !current.src) return;
      if (/^data:/i.test(current.src)) return;

      var item = current;
      event.preventDefault();

      function save(blob) {
        var objectUrl = URL.createObjectURL(blob);
        triggerDownload(objectUrl, downloadName(item));
        window.setTimeout(function () { URL.revokeObjectURL(objectUrl); }, 10000);
      }

      function triggerDownload(href, filename) {
        var link = document.createElement('a');
        link.href = href;
        link.download = filename;
        link.rel = 'noopener';
        document.body.appendChild(link);
        link.click();
        link.remove();
      }

      if (typeof window.fetch !== 'function') {
        triggerDownload(item.src, downloadName(item));
        return;
      }

      window.fetch(item.src, { credentials: 'same-origin' })
        .then(function (response) {
          if (!response.ok) throw new Error('HTTP ' + response.status);
          return response.blob();
        })
        .then(save)
        .catch(function () {
          // opaque/CORS-blocked: let the browser do whatever it can
          triggerDownload(item.src, downloadName(item));
        });
    }

    function zoomCentreBy(factor) {
      if (!isActive() || mode !== MODE_ZOOM || !els.img) return;
      var rect = els.img.getBoundingClientRect();
      zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, scale * factor, true);
      showControls();
    }

    function toggleFullscreen() {
      if (!els.root) return;
      if (document.fullscreenElement) {
        if (document.exitFullscreen) document.exitFullscreen();
        return;
      }
      if (typeof els.root.requestFullscreen === 'function') {
        var request = els.root.requestFullscreen();
        if (request && typeof request.catch === 'function') request.catch(function () {});
      }
    }

    var CLICKABLE = ['IMG', 'VIDEO', 'IFRAME'];

    function onThumbnailClick(e) {
      if (isActive()) return;
      var target = e.target;
      if (!target || target.nodeType !== 1) return;
      if (CLICKABLE.indexOf(target.tagName) === -1) return;

      var selector = target.tagName === 'VIDEO' ? cfg.videoSelector
        : target.tagName === 'IFRAME' ? cfg.iframeSelector
        : cfg.selector;
      try {
        if (!target.matches(selector)) return;
      } catch (err) {
        return;
      }
      if (e.defaultPrevented || e.button !== 0 && typeof e.button === 'number') return;

      refreshItems();
      for (var i = 0; i < items.length; i++) {
        if (items[i].el === target) {
          e.preventDefault();
          open(items[i]);
          return;
        }
      }
    }

    function focusables() {
      return Array.prototype.slice
        .call(els.root.querySelectorAll('button, a[href], [tabindex]:not([tabindex="-1"])'))
        .filter(function (el) {
          return !el.disabled && !el.hidden && el.getClientRects().length > 0;
        });
    }

    function trapFocus(e) {
      var list = focusables();
      if (!list.length) return;
      var first = list[0];
      var last = list[list.length - 1];
      var active = document.activeElement;

      if (!els.root.contains(active)) {
        e.preventDefault();
        first.focus({ preventScroll: true });
        return;
      }
      if (e.shiftKey && (active === first || active === els.root)) {
        e.preventDefault();
        last.focus({ preventScroll: true });
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus({ preventScroll: true });
      }
    }

    /* --------------------------------------------------------------- init */

    function init() {
      if (inited) return;
      inited = true;
      cfg = readConfig();
      if (cfg.injectStyles !== false) injectStyles();
      buildDom();
      if (!('inert' in window.HTMLElement.prototype)) {
        els.root.classList.add('no-inert');
      }
      bindGestures();
    }

    /* --------------------------------------------------------------- hooks */

    hook.mounted(function () {
      init();
    });

    hook.doneEach(function () {
      // Defensive: doneEach can fire before mounted on some setups.
      if (!inited) init();

      if (isActive()) close();

      refreshItems().forEach(function (item) {
        item.el.classList.add('lightbox-thumb');
      });
    });

    /* ----------------------------------------------------------- public api */

    lightboxPlugin.open = function (target) {
      if (!inited) init();
      refreshItems();
      var item = null;

      // Ad-hoc slide: docsifyLightbox.open({ src, alt, mode }) — no <img> needed.
      if (target && typeof target === 'object' && target.src) {
        var adhocMode = target.mode === MODE_INTERACTIVE || target.mode === 'object' ||
          target.mode === 'inline' ? MODE_INTERACTIVE : MODE_ZOOM;
        if (adhocMode === MODE_INTERACTIVE && !isSvgUrl(target.src)) adhocMode = MODE_ZOOM;
        item = {
          el: null,
          index: 0,
          src: target.src,
          alt: target.alt || '',
          mode: adhocMode,
          render: target.mode === 'inline' ? 'inline' : cfg.svgMode
        };
        items = [item];
        open(item);
        return true;
      }

      if (typeof target === 'number') item = items[target] || null;
      else {
        for (var i = 0; i < items.length; i++) {
          if (items[i].src === target || items[i].el === target) {
            item = items[i];
            break;
          }
        }
      }
      if (item) open(item);
      return !!item;
    };
    lightboxPlugin.close = close;
    lightboxPlugin.refresh = function () {
      if (!inited) init();
      return refreshItems();
    };
    lightboxPlugin.items = function () { return items.slice(); };
  };

  /* ------------------------------------------------------------- register */

  docsifyWindow.$docsify = docsifyWindow.$docsify || {};
  docsifyWindow.$docsify.plugins = docsifyWindow.$docsify.plugins || [];
  docsifyWindow.$docsify.plugins.push(lightboxPlugin);

  // Public API. The factory properties only exist once Docsify has instantiated
  // the plugin, hence the typeof guards.
  docsifyWindow.docsifyLightbox = {
    version: '5.2.0',
    open: function (target) {
      return typeof lightboxPlugin.open === 'function' && lightboxPlugin.open(target);
    },
    close: function () {
      return typeof lightboxPlugin.close === 'function' && lightboxPlugin.close();
    },
    refresh: function () {
      return typeof lightboxPlugin.refresh === 'function' && lightboxPlugin.refresh();
    },
    items: function () {
      return typeof lightboxPlugin.items === 'function' ? lightboxPlugin.items() : [];
    },
    // Internal: pure geometry, exposed for tests. May change in a minor release.
    geometry: {
      zoomStateAt: zoomStateAt,
      clampScale: clampScaleTo,
      clampOffset: clampOffset,
      contentPointAt: contentPointAt,
      minScale: MIN_SCALE
    }
  };
})();
