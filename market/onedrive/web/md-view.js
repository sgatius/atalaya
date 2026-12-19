// Visor Markdown de solo lectura (0.11.0). Renderizador propio y mínimo, sin dependencias, vendorizado para la
// pantalla del plugin. Imita el resultado de dashboard/src/views/docs/docmd.ts (marked + DOMPurify) con un
// subconjunto de GFM: encabezados, párrafos, énfasis, código en línea y en bloque, citas, listas (anidadas por
// sangría, tareas), tablas, reglas y enlaces/imágenes. Seguro por construcción: TODO el texto se escapa y solo se
// emiten etiquetas de una lista fija; los enlaces solo admiten http(s)/mailto/#, con target=_blank rel=noopener;
// las imágenes solo con URL absoluta https (las relativas se sustituyen por su texto alternativo).
// Función pura (string → string): se prueba con node --test (test/md-view.test.mjs).

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export function safeHref(u) {
  const s = String(u || "").trim();
  if (/^(https?:|mailto:)/i.test(s)) return s;
  if (/^#[\w-]*$/.test(s)) return s;
  return "";
}
export function safeImg(u) {
  const s = String(u || "").trim();
  return /^https:\/\//i.test(s) ? s : "";
}

function inline(src) {
  const codes = [];
  let s = String(src).replace(/`([^`\n]+)`/g, (_, c) => `\u0000${codes.push(c) - 1}\u0000`);
  s = esc(s);
  // imágenes y enlaces (texto ya escapado; la URL se des-escapa para validar y se re-escapa)
  const unesc = (t) => t.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, (_, alt, u) => {
    const ok = safeImg(unesc(u));
    return ok ? `<img src="${esc(ok)}" alt="${alt}" loading="lazy" referrerpolicy="no-referrer">` : `<span class="md-img-off" title="Imagen relativa no disponible">[${alt || "imagen"}]</span>`;
  });
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, (_, t, u) => {
    const ok = safeHref(unesc(u));
    if (!ok) return t;
    return ok.startsWith("#") ? `<a href="${esc(ok)}">${t}</a>` : `<a href="${esc(ok)}" target="_blank" rel="noopener noreferrer">${t}</a>`;
  });
  s = s.replace(/(^|[\s(])(https?:\/\/[^\s<]+[^\s<.,;:)])/g, (_, p, u) => `${p}<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`);
  s = s.replace(/\*\*([^*]+)\*\*|__([^_]+)__/g, (_, a, b) => `<strong>${a ?? b}</strong>`);
  s = s.replace(/(^|[^*\w])\*([^*\s][^*]*)\*(?!\*)/g, "$1<em>$2</em>").replace(/(^|[^_\w])_([^_\s][^_]*)_(?![_\w])/g, "$1<em>$2</em>");
  s = s.replace(/~~([^~]+)~~/g, "<del>$1</del>");
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(codes[+i])}</code>`);
}

const cells = (line) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
const isSep = (l) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);
const LIST = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;

function list(lines, i) {
  const items = [];
  const base = LIST.exec(lines[i])[1].length;
  const ordered = /\d/.test(LIST.exec(lines[i])[2]);
  while (i < lines.length) {
    const m = LIST.exec(lines[i]);
    if (!m || m[1].length < base) break;
    if (m[1].length > base) {
      const sub = list(lines, i);
      if (items.length) items[items.length - 1].sub += sub.html;
      i = sub.i;
      continue;
    }
    items.push({ text: m[3], sub: "" });
    i++;
    while (i < lines.length && lines[i].trim() && !LIST.test(lines[i]) && /^\s+/.test(lines[i])) items[items.length - 1].text += " " + lines[i++].trim();
  }
  const li = items
    .map(({ text, sub }) => {
      const t = /^\[( |x|X)\]\s+(.*)$/.exec(text);
      return t ? `<li class="task"><input type="checkbox" disabled${t[1] !== " " ? " checked" : ""}> ${inline(t[2])}${sub}</li>` : `<li>${inline(text)}${sub}</li>`;
    })
    .join("");
  return { html: ordered ? `<ol>${li}</ol>` : `<ul>${li}</ul>`, i };
}

export function renderMarkdown(md) {
  const lines = String(md ?? "").replace(/\r\n?/g, "\n").split("\n");
  // frontmatter
  let i = 0;
  if (lines[0] === "---") {
    const end = lines.indexOf("---", 1);
    if (end > 0) i = end + 1;
  }
  const out = [];
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    const fence = /^\s*(```|~~~)\s*([\w+-]*)/.exec(l);
    if (fence) {
      const buf = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) buf.push(lines[i++]);
      i++;
      out.push(`<pre><code${fence[2] ? ` class="lang-${esc(fence[2])}"` : ""}>${esc(buf.join("\n"))}</code></pre>`);
      continue;
    }
    const h = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(l);
    if (h) { out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`); i++; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { out.push("<hr>"); i++; continue; }
    if (/^\s*>/.test(l)) {
      const buf = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ""));
      out.push(`<blockquote>${renderMarkdown(buf.join("\n"))}</blockquote>`);
      continue;
    }
    if (l.includes("|") && i + 1 < lines.length && isSep(lines[i + 1])) {
      const head = cells(l);
      const al = cells(lines[i + 1]).map((c) => (c.startsWith(":") && c.endsWith(":") ? "center" : c.endsWith(":") ? "right" : ""));
      const a = (k) => (al[k] ? ` style="text-align:${al[k]}"` : "");
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].includes("|") && lines[i].trim()) rows.push(cells(lines[i++]));
      out.push(`<div class="md-table"><table><thead><tr>${head.map((c, k) => `<th${a(k)}>${inline(c)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${head.map((_, k) => `<td${a(k)}>${inline(r[k] ?? "")}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`);
      continue;
    }
    if (LIST.test(l)) { const r = list(lines, i); out.push(r.html); i = r.i; continue; }
    if (/^( {4}|\t)/.test(l)) {
      const buf = [];
      while (i < lines.length && (/^( {4}|\t)/.test(lines[i]) || !lines[i].trim())) buf.push(lines[i++].replace(/^( {4}|\t)/, ""));
      out.push(`<pre><code>${esc(buf.join("\n").replace(/\n+$/, ""))}</code></pre>`);
      continue;
    }
    const buf = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|\s*>|\s*(```|~~~))/.test(lines[i]) && !LIST.test(lines[i]) && !(lines[i].includes("|") && isSep(lines[i + 1] || ""))) buf.push(lines[i++]);
    out.push(`<p>${buf.map((b) => inline(b.trim())).join("<br>")}</p>`);
  }
  return out.join("\n");
}

// Pantalla (scripts clásicos): expone el renderizador en globalThis.
globalThis.nxMarkdown = { renderMarkdown };
