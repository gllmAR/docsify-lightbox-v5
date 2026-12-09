# Interactive SVG examples

An `<img src="x.svg">` is rendered in *secure static mode*: no scripts, no links,
no interaction. To get a live SVG the lightbox swaps it for an `<object>` (or an
inline `<svg>`) — see [Interactive SVG](../README.md#interactive-svg) for the
full rules.

Embed an example with raw HTML (plain `![alt](x.svg)` cannot carry attributes):

```html
<img src="/examples/medias/pipeline-js.svg" alt="Pipeline" data-lightbox="interactive">
```

What works where:

| Feature | `<img>` | `<object>` (`data-lightbox="interactive"`) | `inline` (`data-lightbox="inline"`) |
|---|---|---|---|
| CSS animation, SMIL | ✅ | ✅ | ✅ |
| `<foreignObject>` HTML | ✅ renders, inert | ✅ interactive | ✅ interactive |
| `<a>` links | ❌ | ✅ (`target="_blank"` needed) | ✅ |
| `<script>` | ❌ | ✅ | ❌ stripped |
| Inherits page CSS / dark mode | ❌ | ❌ (isolated document) | ✅ |
| Lightbox zoom & pan | ✅ | ❌ (SVG owns the pointer) | ❌ |

---

## 1. Script-driven: a clickable pipeline

Real JavaScript inside the file: click (or Tab + Enter) each stage, the progress
bar and the status line update, `reset` clears everything.

<img src="/examples/medias/pipeline-js.svg" alt="Script-driven pipeline" data-lightbox="interactive">

This one only works in `object` mode — an `<img>` would show a frozen picture.

```html
<img src="/examples/medias/pipeline-js.svg" alt="Pipeline" data-lightbox="interactive">
```

Paths start with `/` so they resolve from the site root — Docsify's `relativePath`
option rewrites markdown links, not raw HTML attributes.

## 2. SMIL & CSS animation (no JS)

`<animateMotion>`, `<animate>`, `<animateTransform>` plus a CSS `@keyframes`
trail. Declarative animation is the one thing that already works in a plain
`<img>`, so this example is fine both ways:

<img src="/examples/medias/smil-orbit.svg" alt="SMIL animation" data-lightbox="interactive">

Plain markdown works too, because nothing here needs scripting:

```md
![SMIL animation](./medias/smil-orbit.svg)
```

## 3. HTML inside SVG (`foreignObject`)

Wrapping text, flexbox, real `<button>` elements. The buttons toggle a theme and
count clicks — they only respond in `object`/`inline` mode.

<img src="/examples/medias/foreignobject-card.svg" alt="HTML inside SVG" data-lightbox="interactive">

## 4. Clickable nodes (links)

Each box is an `<a>`. Inside `<object>` the anchor needs `target="_blank"`
(otherwise it would load inside the object frame).

<img src="/examples/medias/linked-nodes.svg" alt="Clickable nodes" data-lightbox="interactive">

Same file rendered inline, where links navigate the Docsify page normally:

<img src="/examples/medias/linked-nodes.svg" alt="Clickable nodes (inline)" data-lightbox="inline">

## 5. One file, two renderers

The same animated diagram as `object` (isolated, script-capable) and as `inline`
(fetched and injected, inherits this page's theme, scripts stripped):

<img src="/medias/interactive-demo.svg" alt="Interactive SVG demo (object)" data-lightbox="interactive">

<img src="/medias/interactive-demo.svg" alt="Interactive SVG demo (inline)" data-lightbox="inline">

## 6. Opening a diagram without a thumbnail

`docsifyLightbox.open()` accepts an ad-hoc source, so a normal button can open a
diagram that is not embedded in the page:

<button
  type="button"
  onclick="docsifyLightbox.open({src:'/examples/medias/pipeline-js.svg',alt:'Pipeline',mode:'interactive'})"
  style="cursor:pointer;font:inherit;padding:.5em 1.1em;border-radius:999px;border:1px solid #4f7fff;background:#1f2b56;color:#dfe6ff">
  Open the pipeline diagram
</button>

```js
docsifyLightbox.open({ src: '/examples/medias/pipeline-js.svg', alt: 'Pipeline', mode: 'interactive' });
docsifyLightbox.open('/examples/medias/smil-orbit.svg'); // by src, if it is on the page
docsifyLightbox.open(2);                                  // by index
```

## 7. Groups

Prev/next normally walks every slide on the page. `data-lightbox-group` scopes
the navigation (and the `n / m` counter) to a subset:

<img src="/examples/medias/smil-orbit.svg" alt="Group A, first" data-lightbox="interactive" data-lightbox-group="group-a">

<img src="/examples/medias/linked-nodes.svg" alt="Group A, second" data-lightbox="interactive" data-lightbox-group="group-a">

<img src="/examples/medias/foreignobject-card.svg" alt="Group A, third" data-lightbox="interactive" data-lightbox-group="group-a">

<img src="/medias/vector-complex.svg" alt="Group B, first" data-lightbox="interactive" data-lightbox-group="group-b">

<img src="/medias/capi-oke.svg" alt="Group B, second" data-lightbox="interactive" data-lightbox-group="group-b">

```html
<img src="a.svg" data-lightbox-group="group-a">
<img src="b.svg" data-lightbox-group="group-a">
```

Open one and use the arrows: it stays inside its group, and the counter reads
`2 / 3` instead of the total page count.

## 8. Video and embedded slides

`<video>` elements are picked up automatically and open with native controls
(no zoom/pan). Iframes only opt in, because an embedded map usually wants to
stay where it is.

<video src="/examples/medias/clip.webm" poster="/examples/medias/clip-poster.png" title="Generated clip"></video>

```html
<video src="/examples/medias/clip.webm" poster="/examples/medias/clip-poster.png" title="Generated clip"></video>
<iframe src="/examples/medias/smil-orbit.svg" data-lightbox="iframe" title="SMIL demo"></iframe>
```

An iframe slide (the SMIL example loaded as a document):

<iframe src="/examples/medias/smil-orbit.svg" data-lightbox="iframe" title="SMIL animation" style="width:100%;height:180px;border:0"></iframe>

## 9. Opting an example out

Any image can stay a plain image (no lightbox, link or no action at all):

<img src="/examples/medias/smil-orbit.svg" alt="Not in the lightbox" data-lightbox="off">

```html
<img src="/examples/medias/smil-orbit.svg" alt="Not in the lightbox" data-lightbox="off">
```

---

### Notes & gotchas

- `<video>` slides and `<iframe data-lightbox="iframe">` slides behave like
  interactive SVG: no zoom/pan, controls stay visible, the download button is
  hidden for iframes.
- Groups apply to every slide kind, so a video can share a group with images.

- Interactive slides disable zoom/pan and swipe: the SVG receives the pointer.
  Prev/next buttons, the backdrop and the close button still work.
- In `object` mode, keyboard shortcuts (Esc, ←/→) do not reach the page while the
  object has focus. Use `inline` if you need them, or click the backdrop.
- `inline` mode fetches the file, so it must be same-origin (or CORS-enabled); it
  falls back to a normal `<img>` when the fetch fails.
- Only point `interactive` at SVG files you control — scripts inside an `<object>`
  execute with the privileges of your page.
- Size the diagram from the lightbox, not the file: `#image-lightbox .lightbox-object`
  and `#image-lightbox .lightbox-svg` are `92% × min(72vh, 820px)` by default.
