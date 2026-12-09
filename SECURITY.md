# Security policy

## Reporting

Please report vulnerabilities privately via
[GitHub security advisories](https://github.com/gllmAR/docsify-lightbox-v5/security/advisories/new)
rather than in a public issue. You will get a response within a few days.

## Trust model

The plugin loads SVG files that you (or your content authors) reference. What a
file is allowed to do depends on the render mode:

| Mode | Isolation | Who must trust the file |
|---|---|---|
| `<img>` (default / `zoom`) | secure static mode | nobody — scripts, links and external references are disabled by the browser |
| `object` (`data-lightbox="interactive"`) | separate document | **you** — scripts inside the file run with the privileges of your page |
| `inline` (`data-lightbox="inline"`) | none (same document) | mitigated — the markup is sanitised before insertion |

`inline` sanitising removes `<script>` elements, every `on*` attribute
(including inside `<foreignObject>`), SMIL animation that would rewrite a URL or
an event handler (`<set attributeName="href">`), and
`javascript:`/`vbscript:`/`data:text/html` URLs in `href`/`xlink:href`/`src`.

Only use `interactive` for SVG files you control. If a diagram does not need
JavaScript, prefer `inline`: it inherits your theme and its markup is sanitised.

## Content Security Policy

The defaults are injected as a `<style>` element, which requires
`style-src 'unsafe-inline'` (or a nonce/hash). With a strict stylesheet policy
the dialog still opens but is unstyled. See the roadmap in the README for the
planned external stylesheet option.
