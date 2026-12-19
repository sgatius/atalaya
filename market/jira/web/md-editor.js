// Editor por bloques del espejo Jira: parte el .md en metadatos, título, secciones y subtareas, y edita cada cuerpo con
// un editor enriquecido (contenteditable) sin caracteres Markdown visibles. Markdown→árbol→HTML al abrir y
// DOM→árbol→Markdown al guardar con las mismas reglas de escapado que adf-to-markdown.ts (forma canónica del espejo).
// Garantía de ida y vuelta: un bloque no tocado se devuelve con su texto original exacto y un bloque que no se puede
// reproducir idéntico se muestra como Markdown de solo lectura (se conserva tal cual). Sin dependencias.
"use strict";

// <md-core>
// Puro, sin DOM: lo prueba test/web-md-editor.test.mjs.

const MD_PUNCT = /[!-/:-@[-`{-~]/;
const mdEscHtml = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// ── Inline: Markdown → árbol ──────────────────────────────────────────────────
// Nodo = string (texto) | { t: "strong"|"em"|"del"|"code"|"a"|"br", a?: { href }, c?: Nodo[] }

function mdFindClose(s, from, delim) {
  const ch = delim[0];
  for (let k = from; k < s.length; k++) {
    if (s[k] === "\\") { k++; continue; }
    if (s[k] === "`") { // salta código en línea
      let n = 0; while (s[k + n] === "`") n++;
      const end = s.indexOf("`".repeat(n), k + n);
      if (end > 0) { k = end + n - 1; continue; }
      k += n - 1; continue;
    }
    if (delim.length === 1 && s[k] === ch && s[k + 1] === ch) { // en «*» simple, «**» es un par aparte
      const inner = mdFindClose(s, k + 2, ch + ch);
      if (inner > 0) { k = inner + 1; continue; }
      k++; continue;
    }
    if (s.startsWith(delim, k) && k > from && !/\s/.test(s[k - 1])) {
      while (s[k + delim.length] === ch && delim.length === 2) k++; // «***»: el cierre es el último par
      if (ch === "_" && /[A-Za-z0-9]/.test(s[k + delim.length] || "")) continue;
      return k;
    }
  }
  return -1;
}

function mdParseInline(s) {
  const out = [];
  let buf = "";
  const flush = () => { if (buf) { out.push(buf); buf = ""; } };
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === "\\") {
      const n = s[i + 1];
      if (n === "\n") { flush(); out.push({ t: "br" }); i += 2; continue; }
      if (n !== undefined && MD_PUNCT.test(n)) { buf += n; i += 2; continue; }
      buf += ch; i++; continue;
    }
    if (ch === "`") {
      let n = 0; while (s[i + n] === "`") n++;
      let found = -1;
      for (let k = s.indexOf("`".repeat(n), i + n); k >= 0; k = s.indexOf("`".repeat(n), k + 1)) {
        if (s[k + n] !== "`" && s[k - 1] !== "`") { found = k; break; }
      }
      if (found >= 0) {
        let code = s.slice(i + n, found).replace(/\n/g, " ");
        if (code.length > 2 && code[0] === " " && code[code.length - 1] === " " && code.trim()) code = code.slice(1, -1);
        flush(); out.push({ t: "code", c: [code] }); i = found + n; continue;
      }
      buf += "`".repeat(n); i += n; continue;
    }
    const two = s.slice(i, i + 2);
    if ((two === "**" || two === "__" || two === "~~") && s[i + 2] && !/\s/.test(s[i + 2])) {
      if (two !== "__" || !/[A-Za-z0-9]/.test(s[i - 1] || "")) {
        const end = mdFindClose(s, i + 2, two);
        if (end > 0) { flush(); out.push({ t: two === "~~" ? "del" : "strong", c: mdParseInline(s.slice(i + 2, end)) }); i = end + 2; continue; }
      }
    }
    if ((ch === "*" || ch === "_") && s[i + 1] && !/\s/.test(s[i + 1]) && s[i + 1] !== ch) {
      if (ch === "*" || !/[A-Za-z0-9]/.test(s[i - 1] || "")) {
        const end = mdFindClose(s, i + 1, ch);
        if (end > 0) { flush(); out.push({ t: "em", c: mdParseInline(s.slice(i + 1, end)) }); i = end + 1; continue; }
      }
    }
    if (ch === "[") {
      let depth = 0, k = i;
      for (; k < s.length; k++) {
        if (s[k] === "\\") { k++; continue; }
        if (s[k] === "[") depth++;
        else if (s[k] === "]" && --depth === 0) break;
      }
      if (k < s.length && s[k + 1] === "(") {
        let p = 0, e = k + 1;
        for (; e < s.length; e++) {
          if (s[e] === "\\") { e++; continue; }
          if (s[e] === "(") p++;
          else if (s[e] === ")" && --p === 0) break;
          else if (/\s/.test(s[e])) { e = s.length; break; }
        }
        if (e < s.length) {
          flush();
          out.push({ t: "a", a: { href: s.slice(k + 2, e) }, c: mdParseInline(s.slice(i + 1, k)) });
          i = e + 1; continue;
        }
      }
    }
    buf += ch; i++;
  }
  flush();
  return out;
}

// ── Inline: árbol → Markdown (mismas reglas que renderText de adf-to-markdown.ts) ──

function mdEscapeText(text) {
  return text.replace(/\\/g, "\\\\").replace(/([*`[\]<>|~])/g, "\\$1").replace(/(^|\W)_|_(?=\W|$)/g, (m) => m.replace("_", "\\_"));
}
function mdEscapeLineStart(line) {
  return line.replace(/^(\s*)(#{1,6}\s|>|[-+]\s|=+\s*$)/, "$1\\$2").replace(/^(\s*\d+)([.)]\s)/, "$1\\$2");
}
const mdTextOf = (n) => (typeof n === "string" ? n : (n.c || []).map(mdTextOf).join(""));

function mdRuns(nodes, m = {}, out = []) {
  for (const n of nodes || []) {
    if (typeof n === "string") { if (n) out.push({ text: n, m }); continue; }
    if (n.t === "br") out.push({ br: true });
    else if (n.t === "strong" || n.t === "em" || n.t === "del") mdRuns(n.c, { ...m, [n.t]: true }, out);
    else if (n.t === "code") { const tx = mdTextOf(n); if (tx) out.push({ text: tx, m: { ...m, code: true } }); }
    else if (n.t === "a") mdRuns(n.c, { ...m, href: n.a?.href ?? "" }, out);
    else mdRuns(n.c, m, out);
  }
  return out;
}

function mdInline(nodes) {
  const merged = [];
  for (const r of mdRuns(nodes)) {
    const last = merged[merged.length - 1];
    if (r.text !== undefined && last && last.text !== undefined && JSON.stringify(last.m) === JSON.stringify(r.m)) last.text += r.text;
    else merged.push(r.br ? r : { text: r.text, m: r.m });
  }
  return merged.map((r) => {
    if (r.br) return "\\\n";
    const { m, text } = r;
    let inner;
    if (m.code) {
      const fence = text.includes("`") ? "``" : "`";
      const pad = text.startsWith("`") || text.endsWith("`") ? " " : "";
      inner = `${fence}${pad}${text}${pad}${fence}`;
    } else inner = mdEscapeText(text);
    const lead = m.code ? "" : (inner.match(/^\s+/)?.[0] ?? "");
    const trail = m.code ? "" : (inner.match(/\s+$/)?.[0] ?? "");
    let core = m.code ? inner : inner.trim();
    if (!core) return inner;
    if (!m.code) {
      if (m.del) core = `~~${core}~~`;
      if (m.em) core = `*${core}*`;
      if (m.strong) core = `**${core}**`;
    }
    if (m.href !== undefined) core = `[${core}](${m.href})`;
    return lead + core + trail;
  }).join("");
}

// ── Bloques: Markdown → árbol ─────────────────────────────────────────────────

const MD_FENCE = /^(`{3,}|~{3,})(.*)$/;
const MD_HEADING = /^(#{1,6})(?:\s+(.*?))?\s*$/;
const MD_HR = /^(?:-{3,}|\*{3,}|_{3,})\s*$/;
const MD_LIST = /^( {0,3})([-*+]|\d{1,9}[.)])( +|$)/;
const MD_TABLE_SEP = /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

function mdStartsBlock(line) {
  return MD_FENCE.test(line) || MD_HEADING.test(line) || /^>/.test(line) || MD_LIST.test(line) || /^\|/.test(line);
}

/** Parte un Markdown en bloques de primer nivel { type, src, node }. */
function mdBlocks(md) {
  const lines = md.split("\n");
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    const start = i;
    const f = MD_FENCE.exec(line);
    if (f) {
      const ch = f[1][0], len = f[1].length;
      i++;
      const body = [];
      let closed = false;
      while (i < lines.length) {
        const c = /^(`{3,}|~{3,})\s*$/.exec(lines[i]);
        if (c && c[1][0] === ch && c[1].length >= len) { closed = true; i++; break; }
        body.push(lines[i++]);
      }
      const src = lines.slice(start, i).join("\n");
      out.push({ type: "code", src, node: closed ? { t: "pre", a: { lang: f[2].trim() }, c: [body.join("\n")] } : null });
      continue;
    }
    const hd = MD_HEADING.exec(line);
    if (hd) { i++; out.push({ type: "heading", src: line, node: { t: `h${hd[1].length}`, c: mdParseInline(hd[2] || "") } }); continue; }
    if (MD_HR.test(line)) { i++; out.push({ type: "hr", src: line, node: { t: "hr" } }); continue; }
    if (/^\|/.test(line) && lines[i + 1] !== undefined && MD_TABLE_SEP.test(lines[i + 1])) {
      i += 2;
      while (i < lines.length && /^\|/.test(lines[i])) i++;
      const src = lines.slice(start, i).join("\n");
      out.push({ type: "table", src, node: mdTable(lines.slice(start, i)) });
      continue;
    }
    if (/^>/.test(line)) {
      while (i < lines.length && /^>/.test(lines[i])) i++;
      const src = lines.slice(start, i).join("\n");
      const inner = mdBlocks(lines.slice(start, i).map((l) => l.replace(/^> ?/, "")).join("\n"));
      out.push({ type: "quote", src, node: inner.every((b) => b.node) ? { t: "blockquote", c: inner.map((b) => b.node) } : null });
      continue;
    }
    if (MD_LIST.test(line)) {
      const ordered = /\d/.test(MD_LIST.exec(line)[2]);
      i++;
      while (i < lines.length) {
        const l = lines[i];
        if (!l.trim()) {
          const next = lines.slice(i).find((x) => x.trim());
          const nm = next && MD_LIST.exec(next);
          if (next && (/^\s/.test(next) || (nm && /\d/.test(nm[2]) === ordered))) { i++; continue; }
          break;
        }
        if (/^\s/.test(l) || MD_LIST.test(l)) { i++; continue; }
        if (mdStartsBlock(l)) break;
        i++; // continuación perezosa
      }
      while (i > start + 1 && !lines[i - 1].trim()) i--;
      const src = lines.slice(start, i).join("\n");
      out.push({ type: "list", src, node: mdList(lines.slice(start, i)) });
      continue;
    }
    i++;
    while (i < lines.length && lines[i].trim() && !mdStartsBlock(lines[i]) && !MD_HR.test(lines[i])) i++;
    const src = lines.slice(start, i).join("\n");
    out.push({ type: "p", src, node: { t: "p", c: mdParseInline(src) } });
  }
  return out;
}

function mdCells(line) {
  let s = line.trim().replace(/^\|/, "");
  if (/(^|[^\\])\|$/.test(s)) s = s.slice(0, -1);
  const cells = [];
  let cur = "";
  for (let k = 0; k < s.length; k++) {
    if (s[k] === "\\" && s[k + 1] === "|") { cur += "\\|"; k++; continue; }
    if (s[k] === "|") { cells.push(cur); cur = ""; continue; }
    cur += s[k];
  }
  cells.push(cur);
  return cells.map((c) => c.trim());
}

function mdTable(lines) {
  const head = mdCells(lines[0]);
  const rows = lines.slice(2).map(mdCells);
  return { t: "table", c: [
    { t: "thead", c: [{ t: "tr", c: head.map((x) => ({ t: "th", c: mdParseInline(x) })) }] },
    { t: "tbody", c: rows.map((r) => ({ t: "tr", c: r.map((x) => ({ t: "td", c: mdParseInline(x) })) })) },
  ] };
}

function mdList(lines) {
  const first = MD_LIST.exec(lines[0]);
  const ordered = /\d/.test(first[2]);
  const base = first[1].length;
  const items = [];
  let cur = null;
  for (const line of lines) {
    const m = MD_LIST.exec(line);
    if (m && m[1].length === base && /\d/.test(m[2]) === ordered) {
      const width = m[0].length || m[1].length + m[2].length + 1;
      cur = { width, lines: [line.slice(m[0].length)] };
      items.push(cur);
    } else if (cur) {
      const pad = /^ */.exec(line)[0].length;
      cur.lines.push(line.slice(Math.min(pad, cur.width)));
    } else return null;
  }
  const li = [];
  for (const it of items) {
    const blocks = mdBlocks(it.lines.join("\n"));
    if (blocks.some((b) => !b.node)) return null;
    const c = [];
    blocks.forEach((b, k) => { if (b.node.t === "p" && k === 0) c.push(...b.node.c); else c.push(b.node); });
    li.push({ t: "li", c });
  }
  const node = { t: ordered ? "ol" : "ul", c: li };
  if (ordered) node.a = { start: Number(first[2].replace(/\D/g, "")) };
  return node;
}

// ── Bloques: árbol → Markdown (mismas reglas que renderBlock de adf-to-markdown.ts) ──

const MD_BLOCK_TAGS = new Set(["raw", "p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "pre", "blockquote", "hr", "table", "thead", "tbody", "tr", "th", "td"]);
const mdIsBlock = (n) => typeof n !== "string" && MD_BLOCK_TAGS.has(n.t);

/** Normaliza hijos mezclados en una lista de bloques (agrupa el inline suelto en párrafos, aplana div). */
function mdToBlocks(nodes) {
  const out = [];
  let inl = [];
  const flush = () => {
    if (inl.some((n) => n.t !== "br" && mdTextOf(n).trim() !== "" || (typeof n !== "string" && n.t === "code"))) out.push({ t: "p", c: inl });
    inl = [];
  };
  for (const n of nodes || []) {
    if (!mdIsBlock(n)) { inl.push(n); continue; }
    flush();
    if (n.t === "div" || (n.t === "p" && n.c?.some(mdIsBlock))) out.push(...mdToBlocks(n.c));
    else out.push(n);
  }
  flush();
  return out;
}

const mdIndent = (text, spaces) => text.split("\n").map((l, i) => (i === 0 || l === "" ? l : " ".repeat(spaces) + l)).join("\n");
const mdTrimBr = (c) => { const a = [...(c || [])]; while (a.length && typeof a[a.length - 1] !== "string" && a[a.length - 1].t === "br") a.pop(); return a; };

const mdItems = (n) => {
  const out = [];
  for (const x of n.c || []) {
    if (typeof x === "string" && !x.trim()) continue;
    if (x.t === "li") out.push({ ...x, c: [...(x.c || [])] });
    else if (out.length) out[out.length - 1].c.push(x); // lista anidada como hermana del <li> (indent del navegador)
    else out.push({ t: "li", c: [x] });
  }
  return out;
};

function mdBlock(n) {
  switch (n.t) {
    case "p": return mdInline(mdTrimBr(n.c)).split("\n").map(mdEscapeLineStart).join("\n");
    case "h1": case "h2": case "h3": case "h4": case "h5": case "h6":
      return `${"#".repeat(Number(n.t[1]))} ${mdInline(mdTrimBr(n.c)).replace(/\\\n/g, " ")}`;
    case "ul": return mdItems(n).map((li) => `- ${mdIndent(mdItem(li), 2)}`).join("\n");
    case "ol": {
      const start = Number(n.a?.start) || 1;
      return mdItems(n).map((li, k) => { const p = `${start + k}. `; return p + mdIndent(mdItem(li), p.length); }).join("\n");
    }
    case "pre": {
      const text = mdTextOf(n).replace(/\n$/, "");
      const lang = n.a?.lang ? String(n.a.lang) : "";
      const fence = text.includes("```") ? "~~~~" : "```";
      return `${fence}${lang}\n${text}\n${fence}`;
    }
    case "blockquote": return mdBlocksToMd(n.c).split("\n").map((l) => (l ? `> ${l}` : ">")).join("\n");
    case "hr": return "---";
    case "raw": return n.src || "";
    case "table": {
      const rows = [];
      const walk = (x) => { for (const c of x.c || []) { if (c.t === "tr") rows.push(c.c.filter((d) => d.t === "td" || d.t === "th")); else if (typeof c !== "string") walk(c); } };
      walk(n);
      if (!rows.length) return "";
      const cells = rows.map((r) => r.map((d) => mdInline(mdToBlocks(d.c).flatMap((b) => (b.t === "p" ? b.c : [mdTextOf(b)]))).replace(/\\\n|\n/g, " ").trim()));
      const width = Math.max(...cells.map((r) => r.length));
      const line = (r) => `| ${Array.from({ length: width }, (_, k) => r[k] ?? "").join(" | ")} |`;
      return [line(cells[0]), `| ${Array(width).fill("---").join(" | ")} |`, ...cells.slice(1).map(line)].join("\n");
    }
    default: return mdBlocksToMd(n.c);
  }
}
function mdItem(li) { return mdToBlocks(li.c).map(mdBlock).filter((b) => b !== "").join("\n"); }
function mdBlocksToMd(nodes) { return mdToBlocks(nodes).map(mdBlock).filter((b) => b !== "").join("\n\n"); }

// ── Árbol → HTML (escapado) ───────────────────────────────────────────────────

function mdHtml(n) {
  if (typeof n === "string") return mdEscHtml(n);
  const inner = (n.c || []).map(mdHtml).join("");
  switch (n.t) {
    case "br": return "<br>";
    case "hr": return "<hr>";
    case "a": return `<a href="${mdEscHtml(n.a?.href ?? "")}">${inner}</a>`;
    case "pre": return `<pre${n.a?.lang ? ` data-lang="${mdEscHtml(n.a.lang)}"` : ""}><code>${mdEscHtml(mdTextOf(n))}</code></pre>`;
    case "ol": return `<ol${n.a?.start && n.a.start !== 1 ? ` start="${n.a.start}"` : ""}>${inner}</ol>`;
    case "del": return `<s>${inner}</s>`;
    default: return `<${n.t}>${inner}</${n.t}>`;
  }
}

// ── Documento del espejo: frontmatter, título, secciones y subtareas ──────────

const MD_TASK_RE = /^###\s+(?:([A-Za-z][A-Za-z0-9_]*-\d+)\s*·\s*|NUEVA:\s*)(.*?)(?:\s+\[([^\]]*)\])?(?:\s+@(.+?))?\s*$/;
const MD_TASKS = "tareas";
const MD_READONLY = "<!-- jira: solo lectura";

/** Parte el fichero en piezas cuyo raw concatenado reproduce el texto exacto. */
function mirrorParse(text) {
  const lines = text.split("\n").map((l, k, a) => (k < a.length - 1 ? l + "\n" : l)).filter((l, k, a) => l !== "" || k < a.length - 1);
  const parts = [];
  let i = 0;
  if (lines[0] === "---\n") {
    let j = 1;
    while (j < lines.length && lines[j].replace(/\n$/, "") !== "---") j++;
    if (j < lines.length) {
      const raw = lines.slice(0, j + 1).join("");
      const meta = {};
      for (const l of lines.slice(1, j)) { const m = /^([A-Za-z][\w-]*):\s?(.*)$/.exec(l.replace(/\n$/, "")); if (m) meta[m[1]] = m[2].trim(); }
      parts.push({ kind: "fm", raw, meta });
      i = j + 1;
    }
  }
  let fence = false, cur = null, inTasks = false, title = false;
  const push = (p) => { parts.push(p); return p; };
  const body = (owner) => push({ kind: "body", raw: "", owner });
  for (; i < lines.length; i++) {
    const line = lines[i], bare = line.replace(/\n$/, "");
    if (/^(```|~~~)/.test(bare)) fence = !fence;
    if (!fence && !title && !inTasks && parts.every((p) => p.kind !== "sec") && /^#\s/.test(bare)) {
      title = true;
      const t = bare.replace(/^#\s+/, "").trim();
      const m = /^([A-Za-z][A-Za-z0-9_]*-\d+)\s*·\s*(.*)$/.exec(t);
      push({ kind: "title", raw: line, key: m ? m[1] : "", summary: (m ? m[2] : t).trim() });
      cur = null; continue;
    }
    if (!fence && /^##\s/.test(bare)) {
      const name = bare.replace(/^##\s+/, "").trim();
      inTasks = name.toLowerCase() === MD_TASKS;
      const sec = push({ kind: "sec", raw: line, name, tasks: inTasks });
      cur = body(sec); continue;
    }
    if (!fence && inTasks && /^###\s/.test(bare)) {
      const m = MD_TASK_RE.exec(bare);
      if (m) {
        const task = push({ kind: "task", raw: line, key: m[1] ? m[1].toUpperCase() : "", isNew: !m[1], summary: (m[2] || "").trim(), status: (m[3] || "").trim(), hasStatus: m[3] !== undefined, assignee: (m[4] || "").trim() });
        cur = body(task); continue;
      }
    }
    if (!cur) cur = push({ kind: "raw", raw: "" });
    cur.raw += line;
  }
  return parts;
}

const mirrorText = (parts) => parts.map((p) => p.raw).join("");

/** Sustituye el contenido de un cuerpo conservando sus saltos de línea alrededor. */
function mirrorSetBody(part, md, last) {
  const content = md.replace(/^\n+|\s+$/g, "");
  if (!part.raw.trim()) part.raw = content ? `\n${content}\n${last ? "" : "\n"}` : part.raw;
  else {
    const lead = /^\n*/.exec(part.raw)[0], trail = /\n*$/.exec(part.raw)[0];
    part.raw = content ? lead + content + trail : (last ? "\n" : "\n\n");
  }
}
const mirrorBodyMd = (part) => part.raw.replace(/^\n+|\s+$/g, "");

/** Reescribe un valor del frontmatter (solo la línea de esa clave; la añade si no existía). */
function mirrorSetMeta(fm, key, value) {
  const re = new RegExp(`^${key}:.*$`, "m");
  fm.raw = re.test(fm.raw) ? fm.raw.replace(re, () => `${key}: ${value}`) : fm.raw.replace(/---\n?$/, (end) => `${key}: ${value}\n${end}`);
  fm.meta[key] = value;
}

function mirrorTaskHeading(t) {
  const who = t.assignee ? ` @${t.assignee}` : "";
  if (t.isNew) return `### NUEVA: ${t.summary}${who}`;
  return `### ${t.key} · ${t.summary}${t.hasStatus ? ` [${t.status}]` : ""}${who}`;
}

/** Añade una subtarea nueva (sintaxis «### NUEVA: título @asignado» que entiende la subida). */
function mirrorAddTask(parts, summary, assignee = "", body = "") {
  const t = { kind: "task", raw: "", key: "", isNew: true, summary, status: "", hasStatus: false, assignee };
  t.raw = mirrorTaskHeading(t) + "\n";
  const b = { kind: "body", raw: "", owner: t };
  let at = parts.length;
  const sec = parts.findIndex((p) => p.kind === "sec" && p.tasks);
  if (sec >= 0) { at = sec + 1; while (at < parts.length && parts[at].kind !== "sec") at++; }
  else {
    const s = { kind: "sec", raw: "## Tareas\n", name: "Tareas", tasks: true };
    const prev = parts[parts.length - 1];
    if (prev && !/\n\n$/.test(prev.raw)) prev.raw = prev.raw.replace(/\n*$/, "\n\n");
    parts.push(s, { kind: "body", raw: "\n", owner: s });
    at = parts.length;
  }
  const prev = parts[at - 1];
  if (prev && !/\n\n$/.test(prev.raw)) prev.raw = prev.raw.replace(/\n*$/, prev.raw.trim() ? "\n\n" : "\n");
  const last = at === parts.length;
  parts.splice(at, 0, t, b);
  mirrorSetBody(b, body, last);
  if (!body) b.raw = last ? "" : "\n";
  return t;
}

function mirrorRemove(parts, task) {
  const k = parts.indexOf(task);
  if (k < 0) return;
  parts.splice(k, parts[k + 1]?.owner === task ? 2 : 1);
}

// </md-core>

// ── Editor enriquecido (DOM) ──────────────────────────────────────────────────

/** Contenteditable → árbol de nodos (ignora estilos; etiquetas desconocidas = transparentes). */
function mdDomTree(el) {
  const out = [];
  for (const n of el.childNodes) {
    if (n.nodeType === 3) { const t = n.data.replace(/\u00a0/g, " ").replace(/\u200b/g, ""); if (t) out.push(t); continue; }
    if (n.nodeType !== 1) continue;
    if (n.dataset?.raw) { out.push({ t: "raw", src: n.dataset.src || "" }); continue; }
    const tag = n.tagName.toLowerCase();
    const map = { b: "strong", strong: "strong", i: "em", em: "em", s: "del", strike: "del", del: "del", code: "code", a: "a", br: "br" };
    if (tag === "pre") { out.push({ t: "pre", a: { lang: n.dataset.lang || "" }, c: [n.innerText ?? n.textContent] }); continue; }
    if (map[tag] === "a") { out.push({ t: "a", a: { href: n.getAttribute("href") || "" }, c: mdDomTree(n) }); continue; }
    if (map[tag]) { out.push({ t: map[tag], c: mdDomTree(n) }); continue; }
    if (MD_BLOCK_TAGS.has(tag)) {
      const node = { t: tag, c: mdDomTree(n) };
      if (tag === "ol" && n.getAttribute("start")) node.a = { start: Number(n.getAttribute("start")) };
      out.push(node); continue;
    }
    if (tag === "span" && /bold|[6-9]00/.test(n.style?.fontWeight || "")) { out.push({ t: "strong", c: mdDomTree(n) }); continue; }
    if (tag === "span" && n.style?.fontStyle === "italic") { out.push({ t: "em", c: mdDomTree(n) }); continue; }
    out.push(...mdDomTree(n));
  }
  return out;
}

let mdEditorSeq = 0;

/**
 * Crea un editor enriquecido para un Markdown.
 * opts: { shift: nivel de las secciones (2 → títulos h3/h4), onChange, promptLink(actual) → Promise<url|null|"">, placeholder }
 */
function createRichEditor(md, opts = {}) {
  const shift = opts.shift ?? 2;
  const root = document.createElement("div");
  root.className = "rte-area md";
  root.contentEditable = "true";
  root.spellcheck = true;
  root.dataset.placeholder = opts.placeholder || "Escribe aquí…";
  const srcs = new Map();
  let changed = false;
  let rawCount = 0;
  const original = md;

  const load = (text) => {
    root.innerHTML = "";
    srcs.clear();
    rawCount = 0;
    for (const b of mdBlocks(text)) {
      const id = `b${++mdEditorSeq}`;
      let el = null;
      if (b.node && !text.includes(MD_READONLY)) {
        const tpl = document.createElement("template");
        tpl.innerHTML = mdHtml(b.node);
        el = tpl.content.firstElementChild;
        if (el) {
          const probe = document.createElement("div");
          probe.append(el.cloneNode(true));
          if (mdBlocksToMd(mdDomTree(probe)) !== b.src) el = null; // no reproducible idéntico → bloque Markdown conservado
          else root.append(el);
        }
      }
      if (!el) {
        rawCount++;
        el = document.createElement("div");
        el.className = "md-raw";
        el.contentEditable = "false";
        el.dataset.raw = "1";
        el.dataset.src = b.src;
        const tag = document.createElement("div");
        tag.className = "md-raw-tag";
        tag.textContent = "Markdown conservado tal cual · edítalo con «Markdown»";
        const pre = document.createElement("pre");
        pre.textContent = b.src;
        el.append(tag, pre);
        root.append(el);
      }
      el.dataset.srcId = id;
      srcs.set(id, { src: b.src, html: el.outerHTML, raw: Boolean(el.dataset.raw) });
    }
  };
  load(md);

  const getMarkdown = () => {
    if (!changed) return original;
    const parts = [];
    let loose = [];
    const flushLoose = () => { if (loose.length) { const s = mdBlocksToMd(loose); if (s) parts.push(s); loose = []; } };
    for (const n of root.childNodes) {
      const rec = n.nodeType === 1 && n.dataset.srcId ? srcs.get(n.dataset.srcId) : null;
      if (rec && (rec.raw || n.outerHTML === rec.html)) { flushLoose(); parts.push(rec.src); continue; }
      const tree = mdDomTree({ childNodes: [n] });
      if (n.nodeType === 1 && MD_BLOCK_TAGS.has(n.tagName.toLowerCase())) { flushLoose(); const s = mdBlocksToMd(tree); if (s) parts.push(s); }
      else loose.push(...tree);
    }
    flushLoose();
    return parts.join("\n\n");
  };

  const touch = () => { if (!changed) changed = true; opts.onChange?.(); updateState(); };
  root.addEventListener("input", touch);

  const exec = (cmd, val) => { root.focus(); document.execCommand(cmd, false, val); touch(); };
  const closestIn = (node, sel) => { const e = node?.nodeType === 1 ? node : node?.parentElement; const f = e?.closest(sel); return f && root.contains(f) ? f : null; };
  const selNode = () => { const s = getSelection(); return s.rangeCount ? s.getRangeAt(0).commonAncestorContainer : null; };
  const blockTag = () => { const b = closestIn(selNode(), "h1,h2,h3,h4,h5,h6,pre,blockquote,p,li"); return b ? b.tagName.toLowerCase() : "p"; };

  const toggleCode = () => {
    const s = getSelection();
    if (!s.rangeCount) return;
    const code = closestIn(selNode(), "code");
    if (code && !code.closest("pre")) {
      const r = document.createRange(); r.selectNode(code); s.removeAllRanges(); s.addRange(r);
      exec("insertText", code.textContent);
    } else if (!s.isCollapsed) exec("insertHTML", `<code>${mdEscHtml(s.toString())}</code>`);
  };
  const link = async () => {
    const a = closestIn(selNode(), "a");
    const s = getSelection();
    const saved = s.rangeCount ? s.getRangeAt(0).cloneRange() : null;
    const url = await (opts.promptLink || ((cur) => Promise.resolve(prompt("URL del enlace (vacío para quitarlo)", cur))))(a?.getAttribute("href") || "https://");
    if (url === null || url === undefined) return;
    root.focus();
    if (saved) { s.removeAllRanges(); s.addRange(saved); }
    if (a) { const r = document.createRange(); r.selectNodeContents(a); s.removeAllRanges(); s.addRange(r); }
    if (!url.trim()) return exec("unlink");
    if (s.isCollapsed) exec("insertHTML", `<a href="${mdEscHtml(url.trim())}">${mdEscHtml(url.trim())}</a>`);
    else exec("createLink", url.trim());
  };
  const setBlock = (tag) => {
    const cur = blockTag();
    exec("formatBlock", `<${cur === tag ? "p" : tag}>`);
  };
  const table = () => exec("insertHTML", "<table><thead><tr><th>Columna 1</th><th>Columna 2</th></tr></thead><tbody><tr><td>&nbsp;</td><td>&nbsp;</td></tr></tbody></table><p><br></p>");

  const H1 = `h${Math.min(6, shift + 1)}`, H2 = `h${Math.min(6, shift + 2)}`;
  const btn = (label, title, fn, cls = "") => {
    const b = document.createElement("button");
    b.type = "button"; b.className = `rte-btn ${cls}`; b.title = title; b.setAttribute("aria-label", title); b.innerHTML = label;
    b.addEventListener("mousedown", (e) => e.preventDefault());
    b.addEventListener("click", fn);
    return b;
  };
  const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl+";
  const blockSel = document.createElement("select");
  blockSel.className = "rte-block";
  blockSel.setAttribute("aria-label", "Tipo de párrafo");
  for (const [v, l] of [["p", "Texto"], [H1, "Título"], [H2, "Subtítulo"], ["pre", "Código"], ["blockquote", "Cita"]]) {
    const o = document.createElement("option"); o.value = v; o.textContent = l; blockSel.append(o);
  }
  blockSel.addEventListener("change", () => { exec("formatBlock", `<${blockSel.value}>`); });
  const bar = document.createElement("div");
  bar.className = "rte-bar";
  bar.setAttribute("role", "toolbar");
  bar.append(
    blockSel,
    btn("<b>B</b>", `Negrita (${mod}B)`, () => exec("bold")),
    btn("<i>I</i>", `Cursiva (${mod}I)`, () => exec("italic")),
    btn("<s>S</s>", `Tachado (${mod}Shift+X)`, () => exec("strikeThrough")),
    btn("<code>&lt;/&gt;</code>", `Código en línea (${mod}E)`, toggleCode),
    btn("🔗", `Enlace (${mod}K)`, link),
    sep(),
    btn("•≡", "Lista con viñetas", () => exec("insertUnorderedList")),
    btn("1≡", "Lista numerada", () => exec("insertOrderedList")),
    btn("⇥", "Sangrar (Tab en lista)", () => exec("indent")),
    btn("⇤", "Quitar sangría (Shift+Tab)", () => exec("outdent")),
    sep(),
    btn("❝", "Cita", () => setBlock("blockquote")),
    btn("{ }", "Bloque de código", () => setBlock("pre")),
    btn("▦", "Insertar tabla", table),
    btn("―", "Línea horizontal", () => exec("insertHorizontalRule")),
    sep(),
    btn("↶", `Deshacer (${mod}Z)`, () => exec("undo")),
    btn("↷", `Rehacer (${mod}Shift+Z)`, () => exec("redo")),
  );
  function sep() { const s = document.createElement("span"); s.className = "rte-sep"; return s; }

  const updateState = () => {
    if (!root.contains(selNode())) return;
    const t = blockTag();
    blockSel.value = [H1, H2, "pre", "blockquote"].includes(t) ? t : "p";
  };
  document.addEventListener("selectionchange", updateState);

  root.addEventListener("keydown", (e) => {
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      if (k === "k") { e.preventDefault(); link(); }
      else if (k === "e") { e.preventDefault(); toggleCode(); }
      else if (k === "x" && e.shiftKey) { e.preventDefault(); exec("strikeThrough"); }
      else if (k === "b" || k === "i" || k === "z" || k === "y") setTimeout(touch, 0);
      return;
    }
    if (e.key === "Tab") {
      const cell = closestIn(selNode(), "td,th");
      if (cell) {
        e.preventDefault();
        const cells = [...cell.closest("table").querySelectorAll("td,th")];
        let next = cells[cells.indexOf(cell) + (e.shiftKey ? -1 : 1)];
        if (!next && !e.shiftKey) {
          const row = cell.closest("tr");
          const nr = document.createElement("tr");
          for (let c = 0; c < row.children.length; c++) { const td = document.createElement("td"); td.innerHTML = "&nbsp;"; nr.append(td); }
          (cell.closest("table").tBodies[0] || cell.closest("table")).append(nr);
          next = nr.firstChild; touch();
        }
        if (next) { const r = document.createRange(); r.selectNodeContents(next); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
        return;
      }
      if (closestIn(selNode(), "li")) { e.preventDefault(); exec(e.shiftKey ? "outdent" : "indent"); }
    }
  });
  // Pegar: se limpia el HTML (solo las etiquetas que el Markdown representa)
  root.addEventListener("paste", (e) => {
    const html = e.clipboardData?.getData("text/html");
    const text = e.clipboardData?.getData("text/plain") || "";
    e.preventDefault();
    if (html) {
      const tpl = document.createElement("template");
      tpl.innerHTML = html;
      const clean = mdToBlocks(mdDomTree(tpl.content));
      const inlineOnly = clean.length === 1 && clean[0].t === "p";
      exec("insertHTML", inlineOnly ? clean[0].c.map(mdHtml).join("") : clean.map(mdHtml).join(""));
    } else exec("insertText", text);
  });

  const wrap = document.createElement("div");
  wrap.className = "rte";
  wrap.append(bar, root);
  try { document.execCommand("defaultParagraphSeparator", false, "p"); } catch { /* navegador sin soporte */ }
  return {
    el: wrap,
    area: root,
    getMarkdown,
    get changed() { return changed; },
    get rawBlocks() { return rawCount; },
    focus: () => root.focus(),
    destroy: () => document.removeEventListener("selectionchange", updateState),
  };
}
