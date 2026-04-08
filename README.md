# Docsify Lightbox v5

A self-contained lightbox plugin for [Docsify](https://docsify.js.org/). Single script, no extra CSS required.

Also works with Docsify v4, but may break as v5 gets eventually released.

## Install

Add a single `<script>` tag after the Docsify core script:

```html
<script src="https://gllmar.github.io/docsify-lightbox-v5/docsify-lightbox.js"></script>
```

That's it. All styles are injected automatically.

## Features

- Click any markdown image to open in a fullscreen lightbox
- Previous / Next navigation with keyboard arrows
- Touch gestures: swipe, pinch-to-zoom, double-tap zoom, drag when zoomed
- Mouse wheel zoom and click-drag pan on desktop
- Auto-hiding controls, captions from alt text, download button
- SVG support (including SVGs without explicit width/height)
- Responsive design with mobile optimizations

## Customize

To override the default styles, load your own CSS **after** the plugin script. The injected `<style>` has `id="docsify-lightbox-style"`, so you can also remove it entirely:

```js
document.getElementById('docsify-lightbox-style')?.remove();
```

An optional [docsify-lightbox.css](./docsify-lightbox.css) stub is included in this repo with override examples.

## Demo

![image](./images_gallery/medias/images_0.webp)

[images gallery](./images_gallery/README.md)

![capy-oke](./medias/capi-oke.svg)

![vector](./medias/vector-complex.svg)