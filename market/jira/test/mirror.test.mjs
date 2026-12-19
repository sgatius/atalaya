import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { readFile, writeFile, readdir, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { adfToMarkdown, normalizeMarkdown } from "../dist/adf-to-markdown.js";
import { markdownToAdf } from "../dist/markdown-to-adf.js";
import { canonicalFields, hashFields, localFields, parseFile, renderFile, toView, splitAcceptance } from "../dist/mirror/format.js";
import { Mirror, frontMatterMeta } from "../dist/mirror/sync.js";
import { MockJira } from "./mock-jira.mjs";

const MAP = { storyPoints: "customfield_10016", sprint: "customfield_10020", functional: [] };

function newMirror(jira = new MockJira()) {
  const root = mkdtempSync(path.join(tmpdir(), "jira-mirror-"));
  const mirror = new Mirror(jira, { root, storyPointsField: "customfield_10016", acceptanceField: "", functionalFieldNames: [] });
  return { jira, mirror, root, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

async function files(dir, base = dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await files(p, base)));
    else out.push(path.relative(base, p).split(path.sep).join("/"));
  }
  return out.sort();
}

// ── ADF ↔ Markdown ────────────────────────────────────────────────────────────

test("normalizeMarkdown es idempotente (ida y vuelta estable)", () => {
  const samples = [
    "Texto con **negrita**, *cursiva*, `code`, ~~tachado~~ y [enlace](https://x.y/z).",
    "# Título\n\nPárrafo\n\n## Sub\n\n- a\n- b\n  - b1\n- c",
    "1. uno\n2. dos\n\n> cita\n> larga\n\n---\n\n```ts\nconst a = 1;\n```",
    "| A | B |\n|---|---|\n| 1 | 2 |",
    "snake_case y 2 * 3 = 6 y <tag> [corchetes] # no-heading",
    "- [ ] pendiente\n- [x] hecho",
    "línea con\\\nsalto duro",
  ];
  for (const s of samples) {
    const once = normalizeMarkdown(s);
    assert.equal(normalizeMarkdown(once), once, `no estable: ${s}`);
  }
});

test("adfToMarkdown convierte marcas, listas, código y tablas y detecta lo no representable", () => {
  const adf = markdownToAdf("Hola **mundo** y *más*\n\n- a\n- b\n\n```js\nx()\n```\n\n| h |\n|---|\n| c |");
  const r = adfToMarkdown(adf);
  assert.equal(r.lossy, false);
  assert.match(r.markdown, /\*\*mundo\*\*/);
  assert.match(r.markdown, /```js\nx\(\)\n```/);
  assert.match(r.markdown, /\| h \|/);
  const media = adfToMarkdown({ type: "doc", content: [{ type: "mediaSingle", content: [{ type: "media", attrs: { id: "1" } }] }, { type: "panel", content: [{ type: "paragraph", content: [{ type: "text", text: "x" }] }] }] });
  assert.equal(media.lossy, true);
  assert.deepEqual(media.unsupported, ["media", "panel"]);
});

test("splitAcceptance separa la sección de criterios de la descripción", () => {
  const r = splitAcceptance("Intro\n\n## Criterios de aceptación\n\n- a\n- b\n\n## Notas\n\nfin");
  assert.equal(r.acceptance, "- a\n- b");
  assert.equal(r.description, "Intro\n\n## Notas\n\nfin");
});

// ── Render / parse ────────────────────────────────────────────────────────────

test("render → parse produce los mismos campos canónicos (sin falsos cambios)", async () => {
  const jira = new MockJira();
  const [story] = await jira.searchIssues("key in (CORE-123)");
  const tasks = (await jira.searchIssues("parent in (CORE-123)")).map((i) => toView(i, MAP));
  const view = toView(story, MAP);
  const text = renderFile(view, tasks, MAP);
  assert.match(text, /^---\nkey: CORE-123\n/);
  assert.match(text, /## Descripción/);
  assert.match(text, /## Criterios de aceptación\n\n- Dado un pago válido/);
  assert.match(text, /### CORE-124 · Backend del cobro \[Por hacer\] @Luis Gómez/);
  assert.match(text, /#### Contexto/, "los encabezados del contenido se desplazan");
  const doc = parseFile(text);
  assert.equal(doc.key, "CORE-123");
  assert.equal(doc.tasks.length, 2);
  const local = localFields(doc, MAP).fields;
  assert.deepEqual(hashFields(local), hashFields(canonicalFields(view, MAP)));
});

// ── Pull ──────────────────────────────────────────────────────────────────────

test("CA1: bajar un proyecto crea un .md por épica, carpeta por épica con sus historias y sin ficheros de tarea", async () => {
  const { mirror, root, cleanup } = newMirror();
  try {
    const r = await mirror.pull({ project: "CORE" });
    assert.equal(r.written.length, 4);
    const list = (await files(root)).filter((f) => !f.startsWith(".") && !f.endsWith(".sync.json"));
    assert.deepEqual(list, [
      "CORE/CORE-100 Épica de pagos fase 1 2.md",
      "CORE/CORE-100 Épica de pagos fase 1 2/CORE-123 Pagar con tarjeta.md",
      "CORE/CORE-100 Épica de pagos fase 1 2/CORE-130 Historia con imagen.md",
      "CORE/_sin-epica/CORE-456 Historia huérfana.md",
    ]);
    assert.ok(!list.some((f) => /CORE-12[45]/.test(f)), "no hay ficheros de tarea");
    const gi = await readFile(path.join(root, ".gitignore"), "utf8");
    assert.equal(gi.trim(), "*");
    const tree = await mirror.tree("CORE");
    const flat = JSON.stringify(tree);
    assert.ok(!flat.includes('"dirty":true'), "recién bajado no hay cambios pendientes");
    const again = await mirror.pull({ project: "CORE" });
    assert.equal(again.unchanged, 4);
  } finally {
    cleanup();
  }
});

// ── Push ──────────────────────────────────────────────────────────────────────

test("jerarquía: el .md de la épica aparece dentro de su carpeta como primer elemento (sin mover el disco)", async () => {
  const { mirror, root, cleanup } = newMirror();
  try {
    await mirror.pull({ project: "CORE" });
    const tree = await mirror.tree("CORE");
    assert.deepEqual(tree.map((n) => [n.type, n.name]), [["dir", "CORE-100 Épica de pagos fase 1 2"], ["dir", "_sin-epica"]]);
    const epic = tree[0];
    assert.equal(epic.key, "CORE-100");
    assert.equal(epic.children[0].epic, true);
    assert.equal(epic.children[0].path, "CORE/CORE-100 Épica de pagos fase 1 2.md");
    assert.deepEqual(epic.children.slice(1).map((c) => c.key), ["CORE-123", "CORE-130"]);
    assert.ok(epic.title && epic.title === epic.children[0].title, "la carpeta de épica lleva el título real");
    assert.equal(epic.children[1].title, "Pagar con tarjeta");
    // El disco y .sync.json no cambian: la épica sigue junto a su carpeta y se puede leer/editar por su ruta
    assert.ok((await files(root)).includes("CORE/CORE-100 Épica de pagos fase 1 2.md"));
    const f = await mirror.read(epic.children[0].path);
    assert.equal(f.key, "CORE-100");
    // Edición de la épica marca dirty la carpeta
    await mirror.write(f.path, f.text + "\nnota\n");
    const t2 = await mirror.tree("CORE");
    assert.equal(t2[0].dirty, true);
    assert.equal(t2[0].children[0].dirty, true);
  } finally {
    cleanup();
  }
});

test("jerarquía: una épica sin historias se presenta como carpeta virtual con su .md dentro", async () => {
  const { nestEpics } = await import("../dist/mirror/sync.js");
  const out = nestEpics([
    { name: "P-1 Sola", path: "P/P-1 Sola.md", type: "file", key: "P-1" },
    { name: "_sin-epica", path: "P/_sin-epica", type: "dir", children: [{ name: "P-2 X", path: "P/_sin-epica/P-2 X.md", type: "file", key: "P-2" }] },
  ]);
  assert.equal(out.length, 2);
  assert.equal(out[0].type, "dir");
  assert.equal(out[0].virtual, true);
  assert.equal(out[0].children[0].path, "P/P-1 Sola.md");
  assert.equal(out[1].name, "_sin-epica");
});
const STORY = "CORE/CORE-100 Épica de pagos fase 1 2/CORE-123 Pagar con tarjeta.md";

test("CA2: editar la Descripción y subir actualiza solo ese campo tras previsualizar", async () => {
  const { jira, mirror, root, cleanup } = newMirror();
  try {
    await mirror.pull({ project: "CORE" });
    const abs = path.join(root, STORY);
    const text = await readFile(abs, "utf8");
    await writeFile(abs, text.replace("Como **cliente** quiero pagar", "Como **cliente registrado** quiero pagar"));
    assert.deepEqual(await mirror.dirtyFiles("CORE"), [STORY]);

    const plan = await mirror.preview({ project: "CORE" });
    assert.equal(plan.ops.length, 1);
    assert.equal(plan.ops[0].key, "CORE-123");
    assert.deepEqual(plan.ops[0].changes.map((c) => c.field), ["description"]);
    assert.equal(plan.conflicts.length, 0);
    assert.equal(jira.writes().length, 0, "la previsualización no escribe en Jira");

    const r = await mirror.apply(plan.planId);
    assert.equal(r.applied.length, 1);
    const updates = jira.writes();
    assert.equal(updates.length, 1);
    assert.deepEqual(Object.keys(updates[0][2]), ["description"]);
    const sent = adfToMarkdown(updates[0][2].description).markdown;
    assert.match(sent, /cliente registrado/);
    assert.match(sent, /## Criterios de aceptación/, "los criterios vuelven a la descripción");
    assert.deepEqual(await mirror.dirtyFiles("CORE"), [], "tras subir el fichero queda sincronizado");
    await assert.rejects(() => mirror.apply(plan.planId), /caducado/);
  } finally {
    cleanup();
  }
});

test("CA3: una «### NUEVA:» crea la subtarea y reescribe la cabecera con su clave", async () => {
  const { jira, mirror, root, cleanup } = newMirror();
  try {
    await mirror.pull({ project: "CORE" });
    const abs = path.join(root, STORY);
    const text = await readFile(abs, "utf8");
    await writeFile(abs, text.trimEnd() + "\n\n### NUEVA: Pruebas e2e @Ana Pérez\n\nCubrir pago rechazado\n");
    const plan = await mirror.preview({ paths: [STORY] });
    const create = plan.ops.find((o) => o.kind === "create");
    assert.ok(create);
    assert.equal(create.summary, "Pruebas e2e");
    const r = await mirror.apply(plan.planId);
    assert.equal(r.created.length, 1);
    const created = jira.writes().find((c) => c[0] === "create")[1];
    assert.equal(created.parent.key, "CORE-123");
    assert.equal(created.issuetype.name, "Subtarea");
    assert.equal(created.assignee.accountId, "acc-ana");
    const after = await readFile(abs, "utf8");
    assert.match(after, new RegExp(`### ${r.created[0].key} · Pruebas e2e \\[Por hacer\\] @Ana Pérez`));
    assert.doesNotMatch(after, /NUEVA:/);
  } finally {
    cleanup();
  }
});

test("CA4: si cambió en Jira tras la bajada, la subida se bloquea, hay diff y se resuelve", async () => {
  const { jira, mirror, root, cleanup } = newMirror();
  try {
    await mirror.pull({ project: "CORE" });
    const abs = path.join(root, STORY);
    const text = await readFile(abs, "utf8");
    await writeFile(abs, text.replace("Como **cliente** quiero", "Como **usuario** quiero"));
    jira.remoteEdit("CORE-123", { description: markdownToAdf("Otra descripción escrita en Jira") });

    const pull = await mirror.pull({ key: "CORE-123" });
    assert.deepEqual(pull.conflicts, ["CORE-123"], "bajar no pisa los cambios locales y marca conflicto");
    assert.match(await readFile(abs, "utf8"), /Como \*\*usuario\*\*/);

    const plan = await mirror.preview({ paths: [STORY] });
    assert.deepEqual(plan.conflicts, ["CORE-123"]);
    const r = await mirror.apply(plan.planId);
    assert.equal(r.applied.length, 0);
    assert.equal(r.skipped[0].key, "CORE-123");
    assert.equal(jira.writes().length, 0);

    const tree = JSON.stringify(await mirror.tree("CORE"));
    assert.ok(tree.includes('"conflict":true'));
    const d = await mirror.diff("CORE-124");
    assert.equal(d.key, "CORE-123");
    assert.match(d.local, /usuario/);
    assert.match(d.remote, /Otra descripción escrita en Jira/);

    // Mantener local: la siguiente previsualización ya no tiene conflicto
    await mirror.resolve("CORE-123", "local");
    const plan2 = await mirror.preview({ paths: [STORY] });
    assert.equal(plan2.conflicts.length, 0);
    assert.equal(plan2.ops[0].changes[0].field, "description");

    // Tomar Jira: el fichero se sobrescribe
    await mirror.resolve("CORE-123", "remote");
    assert.match(await readFile(abs, "utf8"), /Otra descripción escrita en Jira/);
    assert.deepEqual(await mirror.dirtyFiles("CORE"), []);
  } finally {
    cleanup();
  }
});

test("avisos: sección desconocida, campo de solo lectura, contenido no representable y tarea quitada", async () => {
  const { jira, mirror, root, cleanup } = newMirror();
  try {
    await mirror.pull({ project: "CORE" });
    const abs = path.join(root, STORY);
    let text = await readFile(abs, "utf8");
    text = text.replace("status: En curso", "status: Hecho").replace(/### CORE-125[^\n]*\n?/, "") + "\n## Notas mías\n\nalgo\n";
    await writeFile(abs, text);
    const img = "CORE/CORE-100 Épica de pagos fase 1 2/CORE-130 Historia con imagen.md";
    const imgAbs = path.join(root, img);
    await writeFile(imgAbs, (await readFile(imgAbs, "utf8")).replace("Mira la imagen:", "Mira esta imagen:"));
    const plan = await mirror.preview({ project: "CORE" });
    const w = plan.warnings.join("\n");
    assert.match(w, /Notas mías/);
    assert.match(w, /Estado» es de solo lectura/);
    assert.match(w, /CORE-125/);
    assert.match(w, /CORE-130: «Descripción» tiene contenido que Markdown no representa/);
    assert.ok(!plan.ops.some((o) => o.key === "CORE-130"));
    assert.equal(jira.writes().length, 0);
  } finally {
    cleanup();
  }
});

test("renombrar en Jira mueve el fichero si no hay cambios locales", async () => {
  const { jira, mirror, root, cleanup } = newMirror();
  try {
    await mirror.pull({ project: "CORE" });
    jira.remoteEdit("CORE-456", { summary: "Historia renombrada" });
    await mirror.pull({ key: "CORE-456" });
    await assert.rejects(stat(path.join(root, "CORE/_sin-epica/CORE-456 Historia huérfana.md")));
    await stat(path.join(root, "CORE/_sin-epica/CORE-456 Historia renombrada.md"));
  } finally {
    cleanup();
  }
});

// ── Revisión: no perder contenido local, reconfirmar conflictos, sesión, rutas, escapes ──

test("apply no regenera el fichero si se editó tras la previsualización (la edición se conserva)", async () => {
  const { mirror, root, cleanup } = newMirror();
  try {
    await mirror.pull({ project: "CORE" });
    const abs = path.join(root, STORY);
    await writeFile(abs, (await readFile(abs, "utf8")).replace("priority: Medium", "priority: High"));
    const plan = await mirror.preview({ paths: [STORY] });
    await writeFile(abs, (await readFile(abs, "utf8")).replace("Como **cliente**", "Como **cliente VIP**"));
    const r = await mirror.apply(plan.planId);
    assert.equal(r.applied.length, 1);
    const after = await readFile(abs, "utf8");
    assert.match(after, /cliente VIP/, "la edición posterior al preview sigue en el fichero");
    // La prioridad ya subida no vuelve a salir; la descripción sí está pendiente
    const plan2 = await mirror.preview({ paths: [STORY] });
    assert.deepEqual(plan2.ops.map((o) => o.changes.map((c) => c.field)).flat(), ["description"]);
  } finally {
    cleanup();
  }
});

test("apply no regenera el fichero si el plan tenía contenido que no se sube (sección desconocida, NUEVA sin título)", async () => {
  const { mirror, root, cleanup } = newMirror();
  try {
    await mirror.pull({ project: "CORE" });
    const abs = path.join(root, STORY);
    const text = (await readFile(abs, "utf8"))
      .replace("priority: Medium", "priority: High")
      .replace("## Tareas", "## Notas mías\n\nno perder esto\n\n## Tareas") + "\n### NUEVA:\n\nborrador\n";
    await writeFile(abs, text);
    const plan = await mirror.preview({ paths: [STORY] });
    assert.ok(plan.keepFiles.includes(STORY));
    const r = await mirror.apply(plan.planId);
    assert.equal(r.applied.length, 1);
    const after = await readFile(abs, "utf8");
    assert.match(after, /## Notas mías\n\nno perder esto/);
    assert.match(after, /### NUEVA:\n\nborrador/);
    const state = JSON.parse(await readFile(path.join(root, "CORE/.sync.json"), "utf8"));
    assert.equal(state.issues["CORE-123"].conflict, false);
  } finally {
    cleanup();
  }
});

test("apply recomprueba conflictos: si cambió en Jira tras la previsualización no escribe", async () => {
  const { jira, mirror, root, cleanup } = newMirror();
  try {
    await mirror.pull({ project: "CORE" });
    const abs = path.join(root, STORY);
    await writeFile(abs, (await readFile(abs, "utf8")).replace("priority: Medium", "priority: High"));
    const plan = await mirror.preview({ paths: [STORY] });
    assert.equal(plan.conflicts.length, 0);
    jira.remoteEdit("CORE-123", { summary: "Cambiado por otra persona" });
    const r = await mirror.apply(plan.planId);
    assert.equal(r.applied.length, 0);
    assert.equal(r.skipped[0].key, "CORE-123");
    assert.match(r.skipped[0].reason, /tras la previsualización/);
    assert.equal(jira.writes().length, 0);
    assert.match(await readFile(abs, "utf8"), /priority: High/);
  } finally {
    cleanup();
  }
});

test("sesión caducada a mitad de la subida: resultado parcial y el resto se omite", async () => {
  const { jira, mirror, root, cleanup } = newMirror();
  try {
    await mirror.pull({ project: "CORE" });
    const a = path.join(root, STORY);
    const b = path.join(root, "CORE/_sin-epica/CORE-456 Historia huérfana.md");
    await writeFile(a, (await readFile(a, "utf8")).replace("priority: Medium", "priority: High"));
    await writeFile(b, (await readFile(b, "utf8")).replace("priority: Medium", "priority: Low"));
    const plan = await mirror.preview({ project: "CORE" });
    assert.equal(plan.ops.length, 2);
    jira.expireSessionAfter(1);
    const r = await mirror.apply(plan.planId);
    assert.equal(r.applied.length, 1);
    assert.equal(r.errors.length, 1);
    assert.equal(r.errors[0].code, "SESSION_EXPIRED");
    const pending = await mirror.dirtyFiles("CORE");
    assert.equal(pending.length, 1, "el fichero no subido sigue pendiente");
    const plan2 = await mirror.preview({ project: "CORE" });
    assert.equal(plan2.ops.length, 1, "solo queda lo que no se subió");
  } finally {
    cleanup();
  }
});

test("rutas fuera del espejo se rechazan", async () => {
  const { mirror, cleanup } = newMirror();
  try {
    await mirror.ensureRoot();
    for (const p of ["../x.md", "CORE/../../x.md", "..\\x.md"]) {
      await assert.rejects(() => mirror.read(p), (e) => e.code === "BAD_PATH", p);
      await assert.rejects(() => mirror.write(p, "x"), (e) => e.code === "BAD_PATH", p);
    }
    // Una ruta absoluta se interpreta relativa al espejo (no sale de él)
    assert.ok(mirror.abs("/etc/passwd.md").startsWith(mirror.root + path.sep));
    await assert.rejects(() => mirror.read("/etc/passwd.md"), (e) => e.code === "NOT_FOUND");
    await assert.rejects(() => mirror.tree("../x"), /no válido|fuera del espejo/);
  } finally {
    cleanup();
  }
});

test("markdownToAdf quita las barras de escape y la ida y vuelta las conserva", () => {
  const adf = markdownToAdf("a \\& b \\< c \\* d \\_e\\_ \\[f\\]");
  const text = JSON.stringify(adf);
  assert.doesNotMatch(text, /\\\\/, "sin barras en el ADF");
  const plain = adf.content[0].content.map((n) => n.text).join("");
  assert.equal(plain, "a & b < c * d _e_ [f]");
  const md = adfToMarkdown(adf).markdown;
  assert.equal(adfToMarkdown(markdownToAdf(md)).markdown, md);
});

// ── CHG-20261108-jira-espejo-completo: tope MIRROR_MAX, truncado y progreso de búsqueda ──
test("pull de proyecto: MIRROR_MAX 50000, progreso de búsqueda y truncado sin limpieza", async () => {
  const { MIRROR_MAX } = await import("../dist/mirror/sync.js");
  assert.equal(MIRROR_MAX, 50000);
  const dir = mkdtempSync(path.join(tmpdir(), "jira-trunc-"));
  try {
    const jira = new MockJira();
    const seen = [];
    const orig = jira.searchIssues.bind(jira);
    jira.searchIssues = async (jql, max, fields, onPage) => {
      seen.push(max);
      const out = (await orig(jql)).slice(0, max);
      onPage?.(out.length);
      return out;
    };
    class Small extends Mirror { mirrorMax() { return 3; } }
    const m = new Small(jira, { root: dir, storyPointsField: "customfield_10016", acceptanceField: "", functionalFieldNames: [] });
    const progress = [];
    const r = await m.pull({ project: "CORE" }, (p) => progress.push(p));
    assert.equal(seen[0], 3);
    assert.equal(r.truncated, true);
    assert.equal(r.searched, 3);
    assert.deepEqual(r.removed, []);
    assert.ok(progress.some((p) => p.phase === "search" && p.done === 3));

    const full = new Mirror(jira, { root: dir, storyPointsField: "customfield_10016", acceptanceField: "", functionalFieldNames: [] });
    const r2 = await full.pull({ project: "CORE" });
    assert.equal(seen.at(-1), 50000);
    assert.equal(r2.truncated, undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("frontMatterMeta: estado/tipo/personas del front-matter para ficheros sin meta en .sync.json", () => {
  const t = "---\nkey: X-1\ntype: Story\nstatus: In Review\nassignee: Diego Ortega (5e4e)\nreporter: Ana\n---\n\n# X-1 · T\n";
  assert.deepEqual(frontMatterMeta(t), { type: "Story", status: "In Review", assignee: "Diego Ortega", assigneeId: "5e4e", reporter: "Ana" });
  assert.equal(frontMatterMeta("# sin front-matter"), undefined);
  assert.equal(frontMatterMeta("---\nkey: X-2\nassignee: \n---\n"), undefined);
});
