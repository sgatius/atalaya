// Helpers puros de la UI (web/app.js, bloque <ai-helpers>): se extraen del script del navegador y se evalúan aislados.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../web/app.js", import.meta.url), "utf8");
const block = /\/\/ <ai-helpers>([\s\S]*?)\/\/ <\/ai-helpers>/.exec(src)[1];
const H = new Function(`${block}; return { uniqKeys, mdKey, subtreeKeys, expandEpic, pruneTree, peopleOf, matchPerson, filterTree, mergePeople, matchBoard, normType, typesByKey, sourceKind, selectionKind, rulesForKind, groupRules, parseFieldLines, fieldLines, copyId, ruleIdFromName, ruleStateLabel, ruleTeamWarning, parseViewBoard, mirrorViewFor };`)();

test("mergePeople y matchBoard (sin dato de tablero = no pertenece)", () => {
  assert.deepEqual(H.mergePeople([{ id: "b", name: "Bea" }], [{ id: "a", name: "Ana" }, { id: "b", name: "otro" }]), [{ id: "a", name: "Ana" }, { id: "b", name: "Bea" }]);
  assert.equal(H.matchBoard({}, ""), true);
  assert.equal(H.matchBoard({}, "7"), false);
  assert.equal(H.matchBoard({ boards: [7] }, "7"), true);
  assert.equal(H.matchBoard({ boards: [8] }, "7"), false);
});

test("filtros por persona: peopleOf, matchPerson y filterTree", () => {
  const issues = [
    { key: "A-1", assignee: { name: "Ana", accountId: "a" }, reporter: { name: "Luis", accountId: "l" } },
    { key: "A-2", assignee: null, reporter: { name: "Ana", accountId: "a" } },
  ];
  assert.deepEqual(H.peopleOf(issues, "assignee"), [{ id: "a", name: "Ana" }]);
  assert.deepEqual(H.peopleOf(issues, "reporter").map((p) => p.id), ["a", "l"]);
  assert.equal(H.matchPerson(issues[1], "assignee", "none"), true);
  assert.equal(H.matchPerson(issues[0], "assignee", "none"), false);
  assert.equal(H.matchPerson(issues[0], "reporter", "l"), true);
  assert.equal(H.matchPerson(issues[0], "reporter", ""), true);
  const tree = [{ type: "dir", name: "E", children: [
    { type: "file", key: "A-1", assignee: "Ana", assigneeId: "a" },
    { type: "file", key: "A-2" },
  ] }];
  assert.deepEqual(H.peopleOf(tree, "assignee"), [{ id: "a", name: "Ana" }]);
  const only = H.filterTree(tree, (n) => H.matchPerson(n, "assignee", "a"));
  assert.deepEqual(only[0].children.map((n) => n.key), ["A-1"]);
  assert.deepEqual(H.filterTree(tree, () => false), []);
});

const epic = { type: "dir", name: "CORE-1 Épica", key: "CORE-1", path: "P/CORE-1", children: [
  { type: "file", key: "CORE-1", epic: true, path: "P/CORE-1/_epica.md" },
  { type: "file", key: "CORE-2", path: "P/CORE-1/CORE-2.md" },
  { type: "dir", name: "CORE-3 Hist", key: "CORE-3", path: "P/CORE-1/CORE-3", children: [{ type: "file", key: "CORE-4", path: "x" }] },
] };

test("uniqKeys deduplica y descarta no-claves", () => {
  assert.deepEqual(H.uniqKeys(["CORE-2", "CORE-1", "CORE-2", "", null, "nope"]), ["CORE-2", "CORE-1"]);
});
test("expandEpic sola o con hijas (sin duplicar la épica)", () => {
  assert.deepEqual(H.expandEpic(epic, false), ["CORE-1"]);
  assert.deepEqual(H.expandEpic(epic, true), ["CORE-1", "CORE-2", "CORE-3", "CORE-4"]);
});
test("subtreeKeys ignora _sin-epica", () => {
  assert.deepEqual(H.subtreeKeys({ type: "dir", name: "_sin-epica", key: "X-1", children: [{ type: "file", key: "X-2" }] }), ["X-2"]);
});
test("mdKey: front-matter, cabecera # y ###, o null", () => {
  assert.equal(H.mdKey("---\nkey: CORE-9\ntype: Story\n---\n# Otro\n"), "CORE-9");
  assert.equal(H.mdKey("# CORE-7 · Título\n"), "CORE-7");
  assert.equal(H.mdKey("## Desc\n### CORE-8 · tarea [Hecho]\n"), "CORE-8");
  assert.equal(H.mdKey("# Sin clave\ntexto"), null);
  assert.equal(H.mdKey(""), null);
});
test("pruneTree deja solo ramas con clave que cumple", () => {
  const r = H.pruneTree([epic, { type: "file", key: "CORE-5" }], (k) => k === "CORE-4");
  assert.equal(r.length, 1);
  assert.deepEqual(r[0].children.map((c) => c.key), ["CORE-3"]);
  assert.equal(r[0].children[0].children[0].key, "CORE-4");
  assert.deepEqual(H.pruneTree([epic], () => false), []);
});

test("Generar con Atalaya: typesByKey, selectionKind (mixta bloquea), rulesForKind y parseViewBoard", () => {
  const tree = [{ type: "dir", key: "A-1", issueType: "Epic", children: [{ type: "file", key: "A-1", issueType: "Epic", epic: true }, { type: "file", key: "A-2", issueType: "Historia" }] }];
  assert.deepEqual(H.typesByKey(tree, ["A-1", "A-2", "A-9"]), { "A-1": "Epic", "A-2": "Historia" });
  assert.equal(H.selectionKind(["Historia", "Story", "HU"]), "story");
  assert.equal(H.selectionKind(["Épica", "epic"]), "epic");
  assert.equal(H.selectionKind(["Tarea", "Task"]), "task");
  assert.equal(H.selectionKind(["Epic", "Story"]), "mixed");
  assert.equal(H.selectionKind(["Bug", "Story"]), "mixed");
  assert.equal(H.selectionKind(["Bug"]), "unknown");
  assert.equal(H.selectionKind([]), "unknown");
  const rules = [{ id: "e", from: "Story", valid: true }, { id: "h", from: "Epic", valid: true }, { id: "x", valid: false }];
  assert.deepEqual(H.rulesForKind(rules, "story").map((r) => r.id), ["e"]);
  assert.deepEqual(H.rulesForKind(rules, "mixed"), []);
  assert.deepEqual(H.rulesForKind(rules, "task"), []);
  assert.deepEqual(H.parseViewBoard("core:12"), { project: "CORE", board: "12" });
  assert.equal(H.parseViewBoard(""), null);
  assert.equal(H.matchBoard({ draft: true, boards: [12] }, "12"), true);
});

test("mirrorViewFor: «Tablero a bajar» → «Ver tablero» solo si ya está bajado", () => {
  const opts = ["", "PROJ:20209"];
  assert.equal(H.mirrorViewFor("PROJ", "", opts), "");
  assert.equal(H.mirrorViewFor("PROJ", "20209", opts), "PROJ:20209");
  assert.equal(H.mirrorViewFor("PROJ", "999", opts), null);
  assert.equal(H.mirrorViewFor("CORE", "20209", opts), null);
});

test("Configuración: groupRules, campos fijos y copyId", () => {
  const g = H.groupRules([{ id: "t", from: "Task", name: "T" }, { id: "b", from: "Story", name: "B" }, { id: "a", from: "Story", name: "A" }, { id: "x", valid: false }]);
  assert.deepEqual(g.map((x) => [x.from, x.rules.map((r) => r.id)]), [["Story", ["a", "b"]], ["Task", ["t"]], ["", ["x"]]]);
  assert.deepEqual(H.parseFieldLines("Campo uno: valor: con dos puntos\n\nsin separador\n Otro :x"), { "Campo uno": "valor: con dos puntos", Otro: "x" });
  assert.equal(H.fieldLines({ A: "1", B: "2" }), "A: 1\nB: 2");
  assert.equal(H.copyId("reglas", ["reglas"]), "reglas-copia");
  assert.equal(H.copyId("reglas-copia", ["reglas-copia"]), "reglas-copia-2");
});

test("Configuración: estados y versión de reglas (Clonar, Borrador/Publicada, aviso del equipo)", () => {
  assert.equal(H.ruleIdFromName("Épicas Web (copia)", []), "epicas-web-copia");
  assert.equal(H.ruleIdFromName("Épicas web", ["epicas-web", "epicas-web-2"]), "epicas-web-3");
  assert.equal(H.ruleIdFromName("¡!", []), "regla");
  assert.equal(H.ruleStateLabel({ status: "published", version: 3 }), "v3 · Publicada");
  assert.equal(H.ruleStateLabel({ status: "draft" }), "v1 · Borrador");
  assert.equal(H.ruleStateLabel({ status: "draft", version: 3, publishedVersion: 3 }), "v3 · Borrador local (publicada v3)");
  assert.equal(H.ruleTeamWarning({ status: "published", version: 2 }), "");
  assert.match(H.ruleTeamWarning({ status: "published", version: 2, teamVersion: 4 }), /v4 .*tienes v2/);
  assert.match(H.ruleTeamWarning({ status: "draft", version: 1, teamVersion: 2 }), /solo un borrador/);
});
