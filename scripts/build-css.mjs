/**
 * Extracts the stylesheet that the plugin injects by default and writes it to
 * docsify-lightbox.css, so strict-CSP sites can load it as a real stylesheet
 * (`<link>` + `window.$docsify.lightbox.injectStyles = false`).
 *
 *   node scripts/build-css.mjs           # write the file
 *   node scripts/build-css.mjs --check   # fail if the file is out of date
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = new URL('..', import.meta.url);
const PLUGIN = fileURLToPath(new URL('docsify-lightbox.js', ROOT));
const TARGET = fileURLToPath(new URL('docsify-lightbox.css', ROOT));

const HEADER = `/*
 * docsify-lightbox — default stylesheet (GENERATED, do not edit by hand)
 *
 * Source of truth: the LIGHTBOX_CSS template in docsify-lightbox.js.
 * Regenerate with: npm run build:css
 *
 * The plugin injects these rules automatically. Load this file yourself when a
 * Content-Security-Policy forbids inline <style> elements:
 *
 *   <link rel="stylesheet" href="/path/to/docsify-lightbox.css">
 *   <script>window.$docsify = { lightbox: { injectStyles: false } };</script>
 *
 * Every rule is scoped to #image-lightbox, and the injected copy is inserted as
 * the first node of <head>; repeating a selector in your own stylesheet wins by
 * document order, no !important needed.
 */
`;

export function extractCss(pluginSource) {
  const start = pluginSource.indexOf('var LIGHTBOX_CSS = `');
  if (start === -1) throw new Error('LIGHTBOX_CSS not found in docsify-lightbox.js');
  const from = start + 'var LIGHTBOX_CSS = `'.length;
  const end = pluginSource.indexOf('`;', from);
  if (end === -1) throw new Error('unterminated LIGHTBOX_CSS template literal');
  return pluginSource.slice(from, end);
}

const css = extractCss(readFileSync(PLUGIN, 'utf8'));
const output = `${HEADER}\n${css.trim()}\n`;

if (process.argv.includes('--check')) {
  let current = '';
  try {
    current = readFileSync(TARGET, 'utf8');
  } catch {
    current = '';
  }
  if (current !== output) {
    console.error(
      'docsify-lightbox.css is out of date — run `npm run build:css` and commit the result.'
    );
    process.exit(1);
  }
  console.log('docsify-lightbox.css is in sync with the plugin');
} else {
  writeFileSync(TARGET, output);
  console.log(`wrote ${TARGET} (${css.trim().split('\n').length} lines)`);
}
