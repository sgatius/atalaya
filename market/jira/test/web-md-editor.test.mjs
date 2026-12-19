// Ida y vuelta del editor por bloques (web/md-editor.js, bloque <md-core>): parseo del fichero del espejo en piezas,
// Markdown → árbol → Markdown por bloque y HTML → árbol → Markdown (lo que hace el editor al guardar).
// Con JIRA_MIRROR_DIR=<ruta a .atalaya/jira/PROY> recorre además un espejo real y exige ida y vuelta exacta del documento.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const src = readFileSync(new URL("../web/md-editor.js", import.meta.url), "utf8");
const block = /\/\/ <md-core>([\s\S]*?)\/\/ <\/md-core>/.exec(src)[1];
const H = new Function(`${block}; return { mdBlocks, mdBlocksToMd, mdHtml, mdParseInline, mdInline, mirrorParse, mirrorText, mirrorBodyMd, mirrorSetBody, mirrorSetMeta, mirrorTaskHeading, mirrorAddTask, mirrorRemove };`)();

const FIX = new URL("./fixtures/mirror/", import.meta.url);
const fixtures = readdirSync(FIX).filter((f) => f.endsWith(".md")).map((f) => [f, readFileSync(new URL(f, FIX), "utf8")]);

// Mini parser HTML (solo el HTML que genera mdHtml) → árbol con la forma de mdDomTree
const TAGS = { b: "strong", strong: "strong", i: "em", em: "em", s: "del", del: "del", code: "code", a: "a" };
function parseHtml(html) {
  const root = { t: "#root", c: [] };
  const stack = [root];
  const ent = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
  const re = /<(\/?)([a-z0-9]+)([^>]*)>|([^<]+)/g;
  let m;
  while ((m = re.exec(html))) {
    const top = stack[stack.length - 1];
    if (m[4] !== undefined) { top.c.push(ent(m[4])); continue; }
    const [, close, tag, attrs] = m;
    if (close) { stack.pop(); continue; }
    const attr = (n) => { const x = new RegExp(`${n}="([^"]*)"`).exec(attrs); return x ? ent(x[1]) : undefined; };
    if (tag === "br" || tag === "hr") { top.c.push({ t: tag }); continue; }
    const node = { t: TAGS[tag] || tag, c: [] };
    if (tag === "a") node.a = { href: attr("href") ?? "" };
    if (tag === "ol" && attr("start")) node.a = { start: Number(attr("start")) };
    if (tag === "pre") node.a = { lang: attr("data-lang") || "" };
    top.c.push(node);
    stack.push(node);
  }
  const fix = (n) => { if (typeof n === "string") return n; if (n.t === "pre") return { t: "pre", a: n.a, c: [n.c.map((x) => (typeof x === "string" ? x : x.c.join(""))).join("")] }; return { ...n, c: n.c?.map(fix) }; };
  return root.c.map(fix);
}

function checkBlocks(text, where) {
  let ok = 0, raw = 0;
  for (const p of H.mirrorParse(text).filter((p) => p.kind === "body" && !p.raw.includes("<!-- jira: solo lectura"))) {
    for (const b of H.mdBlocks(H.mirrorBodyMd(p))) {
      const viaTree = b.node ? H.mdBlocksToMd([b.node]) : null;
      const viaHtml = b.node ? H.mdBlocksToMd(parseHtml(H.mdHtml(b.node))) : null;
      if (viaTree === b.src && viaHtml === b.src) ok++;
      else raw++;
      if (where) assert.equal(viaHtml, b.src, `${where}: bloque ${b.type}`);
    }
  }
  return { ok, raw };
}

test("mirrorParse reproduce exacto cada fixture y reconoce piezas", () => {
  for (const [name, text] of fixtures) assert.equal(H.mirrorText(H.mirrorParse(text)), text, name);
  const parts = H.mirrorParse(fixtures.find(([n]) => n === "historia.md")[1]);
  assert.deepEqual(parts.map((p) => p.kind).filter((k) => k !== "body" && k !== "raw"), ["fm", "title", "sec", "sec", "sec", "sec", "task", "task", "task"]);
  const fm = parts[0];
  assert.equal(fm.meta.key, "DEMO-101");
  assert.equal(fm.meta.priority, "2-Should have");
  const tasks = parts.filter((p) => p.kind === "task");
  assert.deepEqual(tasks.map((t) => [t.key, t.summary, t.status, t.assignee]), [
    ["DEMO-102", "[DIS] Diseño", "En curso", "Ana Pérez"],
    ["DEMO-103", "[CONS] Construcción", "To Do", ""],
    ["", "Pruebas de regresión", "", "Luis Gil"],
  ]);
  assert.equal(tasks[2].isNew, true);
});

test("cada bloque de los fixtures (tablas, listas anidadas, código, enlaces Jira, escapes) vuelve idéntico vía HTML", () => {
  for (const [name, text] of fixtures) checkBlocks(text, name);
});

test("inline: escapes, ***negrita cursiva***, código, enlaces y saltos duros", () => {
  for (const s of ["Los \\_id de \\<entorno\\>", "***importante***", "**a** y *b* y ~~c~~", "`a|b` y ``x`y``", "[DEMO-1](https://jira.example.com/browse/DEMO-1)", "uno\\\ndos", "ver [**doc**](https://x.y/z_(1))", "1\\. no es lista", "**CERRADA: \\_id CLOSED**"]) {
    const md = H.mdBlocksToMd(H.mdBlocks(s).map((b) => b.node));
    assert.equal(md, s);
  }
});

test("editar: cuerpo, metadatos, título de subtarea y nueva subtarea con la sintaxis de la subida", () => {
  const text = fixtures.find(([n]) => n === "historia.md")[1];
  const parts = H.mirrorParse(text);
  H.mirrorSetMeta(parts[0], "storyPoints", "5");
  H.mirrorSetMeta(parts[0], "labels", "[a, b]");
  const desc = parts.find((p) => p.kind === "body" && p.owner.name === "Descripción");
  H.mirrorSetBody(desc, "Nuevo **texto**", false);
  const t = parts.find((p) => p.kind === "task" && p.key === "DEMO-103");
  t.summary = "[CONS] Construcción v2"; t.assignee = "Ana Pérez"; t.raw = H.mirrorTaskHeading(t) + "\n";
  H.mirrorAddTask(parts, "Documentar", "Luis Gil", "Detalle de la *tarea*");
  const out = H.mirrorText(parts);
  assert.match(out, /^storyPoints: 5$/m);
  assert.match(out, /^labels: \[a, b\]$/m);
  assert.match(out, /## Descripción\n\nNuevo \*\*texto\*\*\n\n## Criterios/);
  assert.match(out, /^### DEMO-103 · \[CONS\] Construcción v2 \[To Do\] @Ana Pérez$/m);
  assert.ok(out.endsWith("### NUEVA: Documentar @Luis Gil\n\nDetalle de la *tarea*\n"), out.slice(-120));
  // El resto del fichero no cambia
  assert.equal(out.split("## Criterios de aceptación")[1].split("## Tareas")[0], text.split("## Criterios de aceptación")[1].split("## Tareas")[0]);
  const reparsed = H.mirrorParse(out).filter((p) => p.kind === "task");
  assert.deepEqual(reparsed.map((x) => [x.isNew, x.summary, x.assignee]).slice(-1), [[true, "Documentar", "Luis Gil"]]);
});

test("nueva subtarea en una historia sin sección Tareas y borrado de una nueva", () => {
  const text = "---\nkey: DEMO-9\n---\n\n# DEMO-9 · X\n\n## Descripción\n\nHola\n";
  const parts = H.mirrorParse(text);
  const t = H.mirrorAddTask(parts, "Nueva", "", "");
  assert.equal(H.mirrorText(parts), text + "\n## Tareas\n\n### NUEVA: Nueva\n");
  H.mirrorRemove(parts, t);
  assert.ok(!H.mirrorText(parts).includes("NUEVA"));
});

test("la salida editada la entiende parseFile del servidor (dist)", async (t) => {
  let fmt;
  try { fmt = await import("../dist/mirror/format.js"); } catch { return t.skip("sin dist (npm run build)"); }
  const text = fixtures.find(([n]) => n === "historia.md")[1];
  const parts = H.mirrorParse(text);
  H.mirrorAddTask(parts, "Documentar", "Luis Gil", "Cuerpo");
  const doc = fmt.parseFile(H.mirrorText(parts));
  const last = doc.tasks[doc.tasks.length - 1];
  assert.deepEqual([last.isNew, last.summary, last.assignee, last.description], [true, "Documentar", "Luis Gil", "Cuerpo"]);
  const orig = fmt.parseFile(text);
  assert.deepEqual(doc.sections, orig.sections);
});

test("espejo real (opcional: JIRA_MIRROR_DIR)", (t) => {
  const dir = process.env.JIRA_MIRROR_DIR;
  if (!dir) return t.skip("define JIRA_MIRROR_DIR para recorrer un espejo real");
  const files = [];
  const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (p.endsWith(".md")) files.push(p); } };
  walk(dir);
  let ok = 0, raw = 0;
  for (const f of files) {
    const text = readFileSync(f, "utf8");
    assert.equal(H.mirrorText(H.mirrorParse(text)), text, f);
    const r = checkBlocks(text);
    ok += r.ok; raw += r.raw;
  }
  t.diagnostic(`${files.length} ficheros · ${ok} bloques editables · ${raw} conservados como Markdown (${((ok / (ok + raw || 1)) * 100).toFixed(2)} % editable)`);
});
