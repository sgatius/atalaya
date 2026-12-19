// Reglas de generación globales (config/jira/rules/<id>.md). Solo reglas genéricas de prueba.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync, existsSync, readdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseRule, parseYaml, readRule, listRules, saveRule, deleteRule, rulesFor, renderRule, sourceType, publishRule, discardDraft, cloneRule, slugRuleId, teamVersion, versionOf } from "../dist/rules.js";
import { DEMO_EPICS, DEMO_STORIES, writeDemoRules } from "./fixtures/demo-rule.mjs";

test("parseYaml: mapas, listas de mapas, en línea y comentarios", () => {
  assert.deepEqual(parseYaml("a: 1\nb: [x, \"y z\"]\nc:\n  d: {e: f}\nl:\n  - id: r\n    n: 2\n  - s\n"), { a: "1", b: ["x", "y z"], c: { d: { e: "f" } }, l: [{ id: "r", n: "2" }, "s"] });
});

test("regla válida: campos, instrucciones y plantilla con sus propias secciones ##", () => {
  const r = parseRule("epicas", DEMO_EPICS);
  assert.deepEqual([r.from, r.output, r.cardinality, r.generator, r.project, r.board, r.titlePrefix, r.linkType], ["Story", "Epic", "una-por-origen", "ia", "DEST", "12", "[DEV]", "Relates"]);
  assert.deepEqual(r.fields, { "Área": "Ventas" });
  assert.deepEqual(r.labels, ["atalaya-generated", "demo"]);
  assert.equal(r.instructions, "Lee la historia y redacta una épica.");
  assert.match(r.template, /^## Descripción[\s\S]*## Criterios de aceptación/);
  assert.equal(parseRule("historias", DEMO_STORIES).fields["Área"], "Vida");
});

test("sourceType y rulesFor: alias en español, inválidas fuera", () => {
  assert.deepEqual(["Épica", "historia", "HU", "Tarea", "Bug"].map(sourceType), ["Epic", "Story", "Story", "Task", ""]);
  const rules = [{ id: "a", from: "Story", valid: true }, { id: "b", from: "Epic", valid: true }, { id: "c", valid: false }];
  assert.deepEqual(rulesFor(rules, "Historia").map((r) => r.id), ["a"]);
  assert.deepEqual(rulesFor(rules, "Bug"), []);
});

test("regla inválida: from múltiple, cardinalidad, generador, subtareas, sin plantilla, sin front-matter", () => {
  const bad = [
    [DEMO_EPICS.replace("from: Story", "from: [Story, Epic]"), /único tipo/],
    [DEMO_EPICS.replace("from: Story", "from: Bug"), /from/],
    [DEMO_EPICS.replace("una-por-origen", "todas"), /cardinality/],
    [DEMO_EPICS.replace("generator: ia", "generator: magia"), /generator/],
    [DEMO_EPICS.replace("output: Epic", "output: Subtarea"), /subtareas/],
    [DEMO_EPICS.replace(/## Plantilla[\s\S]*$/, ""), /Plantilla/],
    [DEMO_EPICS.replace("name: Épicas desde historias\n", ""), /name/],
    [DEMO_EPICS.replace("board: 12", "board: abc"), /board/],
    ["sin front-matter", /front-matter/],
  ];
  for (const [text, re] of bad) assert.throws(() => parseRule("epicas", text), re);
  assert.throws(() => parseRule("otra", DEMO_EPICS), /no coincide/);
});

test("renderRule ida y vuelta (comillas, campos con espacios, proyecto vacío)", () => {
  const r = parseRule("epicas", DEMO_EPICS);
  const r2 = { ...r, project: "", board: "", fields: { "Project/Work ID": "X-1: fase", Components: "A, B" }, titlePrefix: "[A][B]", description: "con: dos puntos" };
  const back = parseRule("epicas", renderRule(r2));
  for (const k of ["project", "board", "fields", "titlePrefix", "description", "instructions", "template", "labels"]) assert.deepEqual(back[k], r2[k], k);
});

const BASE = { name: "Tareas", from: "Tarea", cardinality: "una-por-origen", output: "Story", generator: "ia", template: "## Descripción\n…", instructions: "Hazlo." };
const withRoot = async (fn) => {
  const root = mkdtempSync(path.join(tmpdir(), "jira-rules-"));
  try { await fn(root); } finally { rmSync(root, { recursive: true, force: true }); }
};
const pubFile = (root, id) => path.join(root, "config/jira/rules", `${id}.md`);
const draftFile = (root, id) => path.join(root, ".atalaya/jira/rules", `${id}.md`);

test("listRules/readRule/saveRule/deleteRule: publicadas sin version valen 1; las nuevas nacen borrador v1", () => withRoot(async (root) => {
  assert.deepEqual(await listRules(root), { rules: [] });
  writeDemoRules(root, { roto: "---\nname: X\n---\n" });
  const ep = await readRule(root, "epicas");
  assert.deepEqual([ep.file, ep.status, ep.version, ep.shared], ["config/jira/rules/epicas.md", "published", 1, true]);
  await assert.rejects(readRule(root, "../x"), /no válido/);
  await assert.rejects(readRule(root, "nada"), /No existe/);
  const l = await listRules(root);
  assert.deepEqual(l.rules.map((r) => [r.id, r.valid]), [["epicas", true], ["historias", true], ["roto", false]]);
  assert.equal(l.rules[0].instructions, undefined);
  assert.match(l.rules[2].error, /from|name/);
  // alta: borrador v1 aunque pidan shared/version/status
  const t = await saveRule(root, { id: "tareas", ...BASE, shared: true, version: 9, status: "published" });
  assert.deepEqual([t.from, t.status, t.version, t.file], ["Task", "draft", 1, ".atalaya/jira/rules/tareas.md"]);
  assert.ok(!existsSync(pubFile(root, "tareas")));
  await assert.rejects(saveRule(root, { id: "tareas", ...BASE }), (e) => e.status === 409);
  await assert.rejects(saveRule(root, { id: "epicas", ...BASE }), (e) => e.status === 409);
  await assert.rejects(saveRule(root, { id: "mala", ...BASE, generator: "x" }), /generator/);
  assert.equal((await saveRule(root, { id: "mala", ...BASE, version: "x" })).version, 1, "version del cuerpo se ignora");
  await deleteRule(root, "mala");
  // editar y renombrar un borrador sin publicar
  await saveRule(root, { id: "tareas", originalId: "tareas", ...BASE, name: "Tareas 2" });
  assert.equal((await readRule(root, "tareas")).name, "Tareas 2");
  await saveRule(root, { id: "tareas-b", originalId: "tareas", ...BASE });
  assert.ok(!existsSync(draftFile(root, "tareas")));
  assert.match(readFileSync(draftFile(root, "tareas-b"), "utf8"), /^---\nid: tareas-b\nname: Tareas\nversion: 1\n/);
  assert.deepEqual(readdirSync(path.join(root, ".atalaya/jira/rules")).filter((f) => f.includes(".tmp-")), []);
  // renombrar una publicada no se permite
  await assert.rejects(saveRule(root, { id: "otra", originalId: "epicas", ...BASE }), /Clonar/);
  assert.deepEqual(await deleteRule(root, "tareas-b"), { id: "tareas-b", deleted: true });
  await assert.rejects(deleteRule(root, "tareas-b"), /No existe/);
}));

test("editar una publicada crea un borrador local que prevalece; publicar sube versión; descartar vuelve a la publicada", () => withRoot(async (root) => {
  writeDemoRules(root);
  const pubBefore = readFileSync(pubFile(root, "epicas"), "utf8");
  const e = await saveRule(root, { ...(await readRule(root, "epicas")), originalId: "epicas", name: "Épicas (prueba)" });
  assert.deepEqual([e.status, e.version, e.publishedVersion, e.file], ["draft", 1, 1, ".atalaya/jira/rules/epicas.md"]);
  assert.equal(readFileSync(pubFile(root, "epicas"), "utf8"), pubBefore, "la publicada sigue intacta");
  assert.equal((await readRule(root, "epicas")).name, "Épicas (prueba)", "en local prevalece el borrador");
  assert.equal((await readRule(root, "epicas", "published")).name, "Épicas desde historias");
  const li = (await listRules(root)).rules.filter((r) => r.id === "epicas");
  assert.equal(li.length, 1); assert.deepEqual([li[0].status, li[0].publishedVersion], ["draft", 1]);
  // publicar: v2, mueve y borra el borrador
  const p = await publishRule(root, "epicas");
  assert.deepEqual([p.status, p.version, p.name, p.publishedVersion], ["published", 2, "Épicas (prueba)", undefined]);
  assert.ok(!existsSync(draftFile(root, "epicas")));
  assert.match(readFileSync(pubFile(root, "epicas"), "utf8"), /\nversion: 2\n/);
  await assert.rejects(publishRule(root, "epicas"), (x) => x.status === 409);
  // nuevo borrador sobre v2 y descartar
  await saveRule(root, { ...(await readRule(root, "epicas")), originalId: "epicas", name: "Otra prueba" });
  assert.equal((await readRule(root, "epicas")).version, 2);
  const d = await discardDraft(root, "epicas");
  assert.deepEqual([d.status, d.version, d.name], ["published", 2, "Épicas (prueba)"]);
  await assert.rejects(discardDraft(root, "epicas"), (x) => x.status === 404);
  // primera publicación de un borrador nuevo: v1; descartar un borrador sin publicada → 409
  await saveRule(root, { id: "nueva", ...BASE });
  await assert.rejects(discardDraft(root, "nueva"), (x) => x.status === 409);
  assert.equal((await publishRule(root, "nueva")).version, 1);
  // borrar con borrador sobre publicada borra las dos
  await saveRule(root, { ...(await readRule(root, "nueva")), originalId: "nueva", name: "N2" });
  await deleteRule(root, "nueva");
  assert.ok(!existsSync(pubFile(root, "nueva")) && !existsSync(draftFile(root, "nueva")));
}));

test("cloneRule: nombre nuevo, id derivado y único, nace borrador v1", () => withRoot(async (root) => {
  writeDemoRules(root);
  writeFileSync(pubFile(root, "epicas"), DEMO_EPICS.replace("name: Épicas desde historias\n", "name: Épicas desde historias\nversion: 4\n"));
  assert.equal((await readRule(root, "epicas")).version, 4);
  const c = await cloneRule(root, "epicas", "Épicas Web");
  assert.deepEqual([c.id, c.name, c.status, c.version, c.from, c.template], ["epicas-web", "Épicas Web", "draft", 1, "Story", (await readRule(root, "epicas")).template]);
  assert.equal((await cloneRule(root, "epicas", "épicas web")).id, "epicas-web-2");
  assert.equal(slugRuleId("  ¡Hola, Mundo!  "), "hola-mundo");
  await assert.rejects(cloneRule(root, "epicas", "  "), /nombre/);
  await assert.rejects(cloneRule(root, "nada", "x"), /No existe/);
}));

test("teamVersion: lee origin/main sin fetch; sin git no rompe; aviso solo si el equipo va por delante", () => withRoot(async (root) => {
  writeDemoRules(root);
  assert.equal(await teamVersion(root, "epicas"), null, "sin repo git → null");
  assert.equal((await readRule(root, "epicas")).teamVersion, undefined);
  const git = (...a) => execFileSync("git", ["-C", root, ...a], { stdio: "pipe" }).toString().trim();
  try { git("init", "-q"); } catch { return; } // sin git en la máquina: nada más que probar
  git("-c", "user.email=t@t", "-c", "user.name=t", "add", "config");
  git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "v1");
  writeFileSync(pubFile(root, "epicas"), DEMO_EPICS.replace("name: Épicas desde historias\n", "name: Épicas desde historias\nversion: 3\n"));
  git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qam", "v3");
  git("update-ref", "refs/remotes/origin/main", git("rev-parse", "HEAD"));
  git("reset", "-q", "--hard", "HEAD~1"); // local en v1, equipo en v3
  assert.equal(await teamVersion(root, "epicas"), 3);
  assert.equal((await readRule(root, "epicas")).teamVersion, 3);
  assert.equal((await listRules(root)).rules.find((r) => r.id === "historias").teamVersion, undefined, "misma versión: sin aviso");
  assert.equal(await teamVersion(root, "nada"), null);
}));

test("versionOf: sin version = 1; entero válido", () => {
  assert.equal(versionOf(DEMO_EPICS), 1);
  assert.equal(versionOf(DEMO_EPICS.replace("from: Story", "version: 7\nfrom: Story")), 7);
  assert.equal(versionOf("nada"), 1);
  assert.throws(() => parseRule("epicas", DEMO_EPICS.replace("from: Story", "version: 0\nfrom: Story")), /version/);
});
