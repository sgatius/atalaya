// Tests del visor Markdown vendorizado (node --test test/md-view.test.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderMarkdown, safeHref } from "../web/md-view.js";

test("estructura básica", () => {
  const h = renderMarkdown("# Título\n\nTexto **negrita** y `code`.\n\n- a\n- [x] b\n\n| A | B |\n|---|--:|\n| 1 | 2 |\n\n```js\nlet x = 1 < 2;\n```");
  assert.match(h, /<h1>Título<\/h1>/);
  assert.match(h, /<strong>negrita<\/strong>/);
  assert.match(h, /<code>code<\/code>/);
  assert.match(h, /<li class="task"><input type="checkbox" disabled checked> b/);
  assert.match(h, /<th style="text-align:right">B<\/th>/);
  assert.match(h, /<pre><code class="lang-js">let x = 1 &lt; 2;<\/code><\/pre>/);
});

test("sanitizado: sin HTML crudo ni scripts", () => {
  const h = renderMarkdown('<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n[x](javascript:alert(1))');
  assert.doesNotMatch(h, /<script|<img|javascript:/i);
  assert.match(h, /&lt;script&gt;/);
});

test("enlaces con rel=noopener e imágenes relativas ignoradas", () => {
  const h = renderMarkdown("[web](https://ex.com/a?b=1&c=2) ![rel](img/a.png) ![abs](https://ex.com/a.png)");
  assert.match(h, /<a href="https:\/\/ex.com\/a\?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">web<\/a>/);
  assert.match(h, /md-img-off[^>]*>\[rel\]/);
  assert.match(h, /<img src="https:\/\/ex.com\/a.png" alt="abs"/);
  assert.equal(safeHref("data:text/html,x"), "");
  assert.equal(safeHref("#sec"), "#sec");
});

test("frontmatter omitido", () => {
  assert.equal(renderMarkdown("---\na: 1\n---\nhola"), "<p>hola</p>");
});
