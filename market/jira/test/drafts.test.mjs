// Borradores de issues nuevas en el Espejo (key: NUEVA), createmeta y multi-tablero (CHG-20261111-jira-epicas-desarrollo).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseFile, renderDraft, draftMeta, isDraft, parseInlineMap, parseLink, formatLink } from "../dist/mirror/format.js";
import { Mirror, formatPlan } from "../dist/mirror/sync.js";
import { MockJira } from "./mock-jira.mjs";

function newMirror(jira = new MockJira()) {
  const root = mkdtempSync(path.join(tmpdir(), "jira-drafts-"));
  const mirror = new Mirror(jira, { root, storyPointsField: "customfield_10016", acceptanceField: "", functionalFieldNames: [] });
  return { jira, mirror, root, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

const draft = (over = {}) =>
  renderDraft({
    type: "Epic",
    summary: "Desarrollo de pagos",
    board: "7",
    rule: "epicas",
    links: [{ type: "Relates", key: "CORE-123" }],
    labels: ["atalaya-generated"],
    fields: { "Área": "Ventas" },
    source: "CHG-X",
    body: "## Descripción\n\nTexto **rico**.\n\n## Criterios de aceptación\n\n- uno\n\n## Preguntas abiertas\n\n- ¿alcance?",
    ...over,
  });

test("borrador: render → parse conserva front-matter ampliado (listas, mapas, enlaces con espacios)", () => {
  const text = draft({ links: [{ type: "Relates", key: "CORE-1" }, { type: "is blocked by", key: "CORE-2" }], fields: { "Área": "Ventas", "Campo, raro": "a: b" } });
  assert.match(text, /^---\nkey: NUEVA\ntype: Epic\n/);
  assert.match(text, /links: \[Relates:CORE-1, "is blocked by":CORE-2\]/);
  const doc = parseFile(text);
  assert.ok(isDraft(doc));
  assert.equal(doc.summary, "Desarrollo de pagos");
  const m = draftMeta(doc);
  assert.deepEqual(m.links, [{ type: "Relates", key: "CORE-1" }, { type: "is blocked by", key: "CORE-2" }]);
  assert.deepEqual(m.fields, { "Área": "Ventas", "Campo, raro": "a: b" });
  assert.deepEqual(m.labels, ["atalaya-generated"]);
  assert.equal(m.board, "7");
  assert.deepEqual(parseInlineMap("{a: 1, \"b c\": \"x, y\"}"), { a: "1", "b c": "x, y" });
  assert.equal(parseLink("nope"), null);
  assert.equal(formatLink({ type: "Relates", key: "A-1" }), "Relates:A-1");
  // no regresión: subtarea «### NUEVA:» no es borrador
  assert.equal(isDraft(parseFile("---\nkey: CORE-1\n---\n# CORE-1 · x\n\n## Tareas\n\n### NUEVA: t\n")), false);
});

test("preview: el borrador sale como createIssue con campos resueltos; opción no permitida → aviso y se omite", async () => {
  const { mirror, root, cleanup } = newMirror();
  try {
    await mirror.pull({ project: "CORE" });
    await writeFile(path.join(root, "CORE", "NUEVA-desarrollo-de-pagos.md"), draft());
    await writeFile(path.join(root, "CORE", "NUEVA-mala.md"), draft({ summary: "Mala", fields: { "Área": "Inexistente" } }));
    await writeFile(path.join(root, "CORE", "NUEVA-campo.md"), draft({ summary: "Campo", fields: { "No existe": "x" } }));
    await writeFile(path.join(root, "CORE", "NUEVA-sub.md"), draft({ summary: "Sub", type: "Subtarea" }));
    assert.deepEqual((await mirror.dirtyFiles("CORE")).filter((f) => f.includes("NUEVA")).length, 4);
    const plan = await mirror.preview({ project: "CORE" });
    const ops = plan.ops.filter((o) => o.kind === "createIssue");
    assert.equal(ops.length, 1);
    const op = ops[0];
    assert.equal(op.type, "Epic");
    assert.deepEqual(op.payload.customfield_300, { value: "Ventas" });
    assert.deepEqual(op.payload.labels, ["atalaya-generated"]);
    assert.ok(op.payload.description, "descripción en ADF");
    assert.match(JSON.stringify(op.payload.description), /Preguntas abiertas/);
    assert.ok(plan.warnings.some((w) => /NUEVA-mala.*no permitido/.test(w)));
    assert.ok(plan.warnings.some((w) => /NUEVA-campo.*no existe/.test(w)));
    assert.ok(plan.warnings.some((w) => /NUEVA-sub.*subtarea/.test(w)));
    assert.match(formatPlan(plan), /\+ Crear Epic: «Desarrollo de pagos»/);
  } finally {
    cleanup();
  }
});

test("apply: crea en Jira, enlaza, reescribe la clave, renombra a la ruta canónica y registra; historia hija de borrador épica", async () => {
  const { jira, mirror, root, cleanup } = newMirror();
  try {
    await mirror.pull({ project: "CORE" });
    await writeFile(path.join(root, "CORE", "NUEVA-desarrollo-de-pagos.md"), draft());
    // Historia cuyo padre es el borrador de épica del mismo plan
    await mkdir(path.join(root, "CORE", "x"), { recursive: true });
    await writeFile(path.join(root, "CORE", "x", "NUEVA-api.md"), draft({ type: "Historia", summary: "API de cobro", parent: "NUEVA-desarrollo-de-pagos", fields: {}, links: [] }));
    const plan = await mirror.preview({ project: "CORE" });
    assert.deepEqual(plan.ops.filter((o) => o.kind === "createIssue").map((o) => o.type), ["Epic", "Historia"]);
    assert.equal(jira.writes().length, 0, "la previsualización no escribe en Jira");
    const r = await mirror.apply(plan.planId);
    assert.deepEqual(r.errors, []);
    assert.equal(r.created.length, 2, JSON.stringify(r));
    const [epic, story] = r.created;
    assert.equal(story.parent, epic.key);
    assert.ok(jira.calls.some((c) => c[0] === "link" && c[1] === "Relates" && c[2] === epic.key && c[3] === "CORE-123"));
    const create = jira.calls.find((c) => c[0] === "create" && c[1].summary === "Desarrollo de pagos");
    assert.equal(create[1].issuetype.name, "Epic");
    assert.ok(!existsSync(path.join(root, "CORE", "NUEVA-desarrollo-de-pagos.md")), "el borrador se renombra");
    const state = JSON.parse(await readFile(path.join(root, "CORE", ".sync.json"), "utf8"));
    const e = state.issues[epic.key];
    assert.ok(e && existsSync(path.join(root, e.file)));
    assert.match(await readFile(path.join(root, e.file), "utf8"), new RegExp(`^key: ${epic.key}$`, "m"));
    assert.deepEqual(e.boards, [7], "hereda el tablero destino");
    assert.deepEqual(await mirror.draftFiles("CORE"), []);
  } finally {
    cleanup();
  }
});

test("apply: el borrador editado a mano se sube editado; si cambia tras previsualizar se omite", async () => {
  const { jira, mirror, root, cleanup } = newMirror();
  try {
    await mirror.pull({ project: "CORE" });
    const f = path.join(root, "CORE", "NUEVA-x.md");
    await writeFile(f, draft({ summary: "Editado a mano" }));
    let plan = await mirror.preview({ paths: ["CORE/NUEVA-x.md"] });
    await writeFile(f, draft({ summary: "Otra vez" }));
    let r = await mirror.apply(plan.planId);
    assert.equal(r.created.length, 0);
    assert.match(r.skipped[0].reason, /cambió/);
    plan = await mirror.preview({ paths: ["CORE/NUEVA-x.md"] });
    r = await mirror.apply(plan.planId);
    assert.equal(jira.calls.find((c) => c[0] === "create")[1].summary, "Otra vez");
  } finally {
    cleanup();
  }
});

test("árbol: los borradores salen marcados (draft) con tablero heredado del padre o del front-matter", async () => {
  const { jira, mirror, root, cleanup } = newMirror();
  try {
    jira.boardOnly = { 7: ["CORE-123"] };
    await mirror.pull({ project: "CORE", board: 7, boardName: "CORE board" });
    const epicDir = (await mirror.locate("CORE-100")).file.replace(/\.md$/, "");
    await writeFile(path.join(root, epicDir, "NUEVA-h.md"), draft({ type: "Historia", summary: "Hija", parent: "CORE-100", board: "" }));
    await writeFile(path.join(root, "CORE", "NUEVA-e.md"), draft({ summary: "Suelta", board: "9" }));
    const flat = [];
    const walk = (ns) => ns.forEach((n) => { flat.push(n); walk(n.children || []); });
    walk(await mirror.tree("CORE"));
    const h = flat.find((n) => n.name === "NUEVA-h");
    const e = flat.find((n) => n.name === "NUEVA-e");
    assert.equal(h.draft, true);
    assert.equal(h.title, "Hija");
    assert.deepEqual(h.boards, [7]);
    assert.deepEqual(e.boards, [9]);
  } finally {
    cleanup();
  }
});

test("multi-tablero: registro de tableros bajados en .sync.json y mirroredBoards de todos los proyectos", async () => {
  const { jira, mirror, root, cleanup } = newMirror();
  try {
    jira.boardOnly = { 7: ["CORE-123"], 9: ["CORE-456"] };
    await mirror.pull({ project: "CORE", board: 7, boardName: "CORE board" });
    await mirror.pull({ project: "CORE", board: 9 });
    await mirror.pull({ project: "CORE", board: 7 }); // rebajar conserva el nombre
    const state = JSON.parse(await readFile(path.join(root, "CORE", ".sync.json"), "utf8"));
    assert.deepEqual(state.boards.map((b) => [b.id, b.name, b.project]), [[7, "CORE board", "CORE"], [9, undefined, "CORE"]]);
    // .sync.json antiguo sin registro: se reconstruye desde las entradas
    await mkdir(path.join(root, "OLD"), { recursive: true });
    await writeFile(path.join(root, "OLD", ".sync.json"), JSON.stringify({ version: 1, project: "OLD", issues: { "OLD-1": { file: "OLD/x.md", remoteUpdated: "", base: {}, boards: [3] } } }));
    const boards = await mirror.mirroredBoards();
    assert.deepEqual(boards.map((b) => `${b.project}:${b.id}`), ["CORE:7", "CORE:9", "OLD:3"]);
  } finally {
    cleanup();
  }
});
