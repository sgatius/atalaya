// JQL del espejo y filtros por persona (2.7.0) + bajada acotada a proyecto/tablero.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { checkProject, mirrorJql, personClause } from "../dist/jql.js";
import { Mirror } from "../dist/mirror/sync.js";
import { MockJira } from "./mock-jira.mjs";

test("mirrorJql: siempre acotado a un proyecto; con tablero sin ORDER BY (lo aplica el board)", () => {
  assert.equal(mirrorJql({ project: "core" }), "project = CORE ORDER BY key ASC");
  assert.equal(mirrorJql({ project: "CORE", board: 7 }), "project = CORE");
  assert.equal(
    mirrorJql({ project: "CORE", reporter: "acc-ana", assignee: "none" }),
    'project = CORE AND reporter = "acc-ana" AND assignee is EMPTY ORDER BY key ASC'
  );
  assert.equal(mirrorJql({ project: "CORE", board: 7, assignee: "me" }), "project = CORE AND assignee = currentUser()");
  assert.throws(() => mirrorJql({ project: "" }), /proyecto/);
  assert.throws(() => checkProject("CORE OR 1=1"), /proyecto/);
});

test("personClause: todos, yo, sin asignar, accountId y rechazo de inyección", () => {
  assert.equal(personClause("assignee", ""), null);
  assert.equal(personClause("assignee", "all"), null);
  assert.equal(personClause("reporter", "me"), "reporter = currentUser()");
  assert.equal(personClause("assignee", "none"), "assignee is EMPTY");
  assert.equal(personClause("assignee", "712020:abc-1"), 'assignee = "712020:abc-1"');
  assert.throws(() => personClause("assignee", 'x" OR project = OTRO'), /no válida/);
});

function newMirror(jira = new MockJira()) {
  const root = mkdtempSync(path.join(tmpdir(), "jira-mirror-board-"));
  const mirror = new Mirror(jira, { root, storyPointsField: "customfield_10016", acceptanceField: "", functionalFieldNames: [] });
  return { jira, mirror, root, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

test("pull sin proyecto ni clave falla (nunca baja todos los proyectos)", async () => {
  const { mirror, cleanup } = newMirror();
  try {
    await assert.rejects(() => mirror.pull({}), /proyecto/);
  } finally {
    cleanup();
  }
});

test("pull por tablero: solo las issues del tablero (+ épica padre y subtareas), JQL con proyecto", async () => {
  const jira = new MockJira();
  jira.boardOnly = { 7: ["CORE-123"] };
  const { mirror, root, cleanup } = newMirror(jira);
  try {
    const r = await mirror.pull({ project: "CORE", board: 7 });
    assert.equal(r.board, 7);
    assert.deepEqual([...r.written].sort(), ["CORE-100", "CORE-123"]);
    assert.ok(jira.calls.some((c) => c[0] === "search" && c[1] === "board 7 project = CORE"));
    assert.ok(!jira.calls.some((c) => c[0] === "search" && /^project = CORE ORDER BY/.test(c[1])), "no debe bajar el proyecto entero");
    const state = JSON.parse(readFileSync(path.join(root, "CORE/.sync.json"), "utf8"));
    assert.ok(state.issues["CORE-124"], "subtarea bajada con su historia");
    assert.equal(state.issues["CORE-456"], undefined);
    assert.deepEqual(state.issues["CORE-123"].meta.assigneeId, "acc-ana");
    // El árbol expone los metadatos para filtrar
    const flat = [];
    const walk = (l) => l.forEach((n) => { flat.push(n); walk(n.children || []); });
    walk(await mirror.tree("CORE"));
    const story = flat.find((n) => n.type === "file" && n.key === "CORE-123");
    assert.equal(story.assignee, "Ana Pérez");
    assert.equal(story.status, "En curso");
    await assert.rejects(() => mirror.pull({ project: "CORE", board: -1 }), /Tablero no válido/);
    // Pertenencia a tablero: se guarda al bajar y se retira si la issue sale del tablero
    assert.deepEqual(story.boards, [7]);
    jira.boardOnly = { 7: ["CORE-456"] };
    await mirror.pull({ project: "CORE", board: 7 });
    const st2 = JSON.parse(readFileSync(path.join(root, "CORE/.sync.json"), "utf8"));
    assert.equal(st2.issues["CORE-123"].boards, undefined);
    assert.deepEqual(st2.issues["CORE-456"].boards, [7]);
    // Una bajada por proyecto conserva la pertenencia
    await mirror.pull({ project: "CORE" });
    const st3 = JSON.parse(readFileSync(path.join(root, "CORE/.sync.json"), "utf8"));
    assert.deepEqual(st3.issues["CORE-456"].boards, [7]);
    assert.equal(st3.issues["CORE-100"].boards, undefined);
  } finally {
    cleanup();
  }
});
