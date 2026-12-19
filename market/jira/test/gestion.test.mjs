// Pruebas de la gestión 2.4.0 (pantalla + lógica compartida) con Jira simulado y raíz de Atalaya temporal.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { startUi } from "../dist/http.js";
import { Mirror } from "../dist/mirror/sync.js";
import { buildEditFields, watchJql, defaultChangeId, recentChanges, issueToMarkdown, epicChildren, CHILDREN_MAX } from "../dist/gestion.js";
import { MockJira } from "./mock-jira.mjs";

let server, base, root, atalaya, jira;
const created = [];

// Imita `atalaya change new`: crea changes/<id>/change.json, spec.md y status.md
async function fakeCreate(r, id, title) {
  created.push([id, title]);
  const d = path.join(r, "changes", id);
  mkdirSync(d, { recursive: true });
  writeFileSync(path.join(d, "change.json"), JSON.stringify({ id, title, state: "draft" }));
}

before(async () => {
  root = mkdtempSync(path.join(tmpdir(), "jira-g-"));
  atalaya = mkdtempSync(path.join(tmpdir(), "atalaya-root-"));
  mkdirSync(path.join(atalaya, "changes"));
  jira = new MockJira();
  const mirror = new Mirror(jira, { root, storyPointsField: "customfield_10016", acceptanceField: "", functionalFieldNames: [] });
  await mirror.ensureRoot();
  const r = await startUi({ jira, mirror, baseUrl: "https://jira.example", atalayaRoot: atalaya, storyPointsField: "customfield_10016", createChange: fakeCreate }, 0);
  server = r.server;
  base = r.url;
});

after(() => {
  server?.close();
  rmSync(root, { recursive: true, force: true });
  rmSync(atalaya, { recursive: true, force: true });
});

async function call(method, url, body) {
  const res = await fetch(base + url, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() };
}

test("buildEditFields valida contra editmeta", async () => {
  const meta = await jira.getEditMeta("CORE-123");
  const p = buildEditFields(meta, { priority: "high", labels: ["a", "a", "b"], storyPoints: 3, components: ["Web"] }, "customfield_10016");
  assert.deepEqual(p.fields, { priority: { id: "1" }, labels: ["a", "b"], customfield_10016: 3, components: [{ id: "101" }] });
  assert.throws(() => buildEditFields(meta, { fixVersions: ["1.0"] }, "customfield_10016"), /no es editable/);
  assert.throws(() => buildEditFields(meta, { priority: "Urgente" }, "customfield_10016"), /no es un valor permitido/);
  assert.throws(() => buildEditFields(meta, { labels: ["con espacio"] }, "customfield_10016"), /espacios/);
});

test("editmeta y edición inline por la pantalla", async () => {
  const m = await call("GET", "/api/issue/CORE-123/editmeta");
  assert.equal(m.status, 200);
  assert.deepEqual(m.body.editable.priority.allowed.map((v) => v.name), ["High", "Medium"]);
  assert.equal(m.body.editable.fixVersions, null);
  const put = await call("PUT", "/api/issue/CORE-123/fields", { priority: "High", storyPoints: "8" });
  assert.equal(put.status, 200, JSON.stringify(put.body));
  assert.deepEqual(jira.writes().at(-1), ["update", "CORE-123", { priority: { id: "1" }, customfield_10016: 8 }]);
  assert.equal((await call("PUT", "/api/issue/CORE-123/fields", {})).status, 400);
  assert.equal((await call("PUT", "/api/issue/CORE-123/fields", { fixVersions: ["x"] })).status, 400);
});

test("sprints del board, mover a sprint/backlog y rank", async () => {
  const s = await call("GET", "/api/board/7/sprints");
  assert.deepEqual(s.body.sprints.map((x) => x.id), [42, 43]);
  assert.equal((await call("GET", "/api/board/8/sprints")).body.boardType, "kanban");
  assert.equal((await call("POST", "/api/sprint/move", { keys: ["core-123"], sprintId: 43 })).status, 200);
  assert.deepEqual(jira.writes().at(-1), ["sprint", 43, ["CORE-123"]]);
  await call("POST", "/api/sprint/move", { keys: ["CORE-123"], sprintId: null });
  assert.deepEqual(jira.writes().at(-1), ["backlog", ["CORE-123"]]);
  assert.equal((await call("POST", "/api/sprint/move", { keys: [] })).status, 400);
  const r = await call("POST", "/api/rank", { keys: ["CORE-456"], before: "CORE-123" });
  assert.equal(r.status, 200);
  assert.deepEqual(jira.writes().at(-1), ["rank", ["CORE-456"], { before: "CORE-123", after: undefined }]);
  assert.equal((await call("POST", "/api/rank", { keys: ["CORE-456"] })).status, 400);
  assert.equal((await call("POST", "/api/rank", { keys: ["CORE-456"], before: "CORE-456" })).status, 400);
});

test("filtros favoritos y locales", async () => {
  const f = await call("GET", "/api/filters");
  assert.equal(f.body.favourites[0].name, "Mis abiertas");
  assert.deepEqual(f.body.local, []);
  const put = await call("PUT", "/api/filters", { local: [{ name: " Pagos ", jql: "labels = pagos" }, { name: "", jql: "x" }] });
  assert.deepEqual(put.body.local, [{ name: "Pagos", jql: "labels = pagos" }]);
  // Se conserva junto al resto del estado de la pantalla
  await call("PUT", "/api/config", { project: "CORE" });
  assert.deepEqual((await call("GET", "/api/filters")).body.local, [{ name: "Pagos", jql: "labels = pagos" }]);
});

test("enlaces entre issues y adjuntos", async () => {
  assert.equal((await call("GET", "/api/linktypes")).body.types[0].name, "Blocks");
  assert.equal((await call("POST", "/api/issue/CORE-123/link", { type: "Blocks", target: "CORE-456" })).status, 200);
  assert.deepEqual(jira.writes().at(-1), ["link", "Blocks", "CORE-123", "CORE-456"]);
  await call("POST", "/api/issue/CORE-123/link", { type: "Blocks", target: "CORE-456", direction: "inward" });
  assert.deepEqual(jira.writes().at(-1), ["link", "Blocks", "CORE-456", "CORE-123"]);
  assert.equal((await call("POST", "/api/issue/CORE-123/link", { type: "Blocks", target: "CORE-123" })).status, 400);
  assert.equal((await call("DELETE", "/api/link/55")).status, 200);
  assert.deepEqual(jira.writes().at(-1), ["unlink", "55"]);
  const a = await call("POST", "/api/issue/CORE-123/attachment", { filename: "nota.txt", contentBase64: Buffer.from("hola").toString("base64") });
  assert.equal(a.body.attachments[0].id, "77");
  assert.deepEqual(jira.writes().at(-1), ["attach", "CORE-123", "nota.txt", "hola"]);
  assert.equal((await call("POST", "/api/issue/CORE-123/attachment", { filename: "x" })).status, 400);
});

test("crear cambio de Atalaya desde una issue, vínculos y remote link", async () => {
  const writesBefore = jira.writes().length;
  const r = await call("POST", "/api/issue/CORE-123/atalaya-change", { notes: "Prioridad alta" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.id, defaultChangeId("CORE-123"));
  assert.equal(created.at(-1)[1], "CORE-123 Pagar con tarjeta");
  const dir = path.join(atalaya, "changes", r.body.id);
  const req = readFileSync(path.join(dir, "request.md"), "utf8");
  assert.match(req, /\[CORE-123\]\(https:\/\/jira\.example\/browse\/CORE-123\)/);
  assert.match(req, /Prioridad alta/);
  assert.match(readFileSync(path.join(dir, "jira", "README.md"), "utf8"), /\| \[CORE-123\]/);
  assert.match(readFileSync(path.join(dir, "jira", "CORE-123.md"), "utf8"), /Criterios de aceptación/);
  assert.ok(existsSync(path.join(dir, "jira", "links.json")));
  assert.equal(jira.writes().length, writesBefore, "crear el cambio no escribe en Jira");

  // Segundo cambio para la misma issue: id con sufijo
  const r2 = await call("POST", "/api/issue/CORE-123/atalaya-change", {});
  assert.equal(r2.body.id, `${r.body.id}-2`);
  assert.equal((await call("POST", "/api/issue/CORE-123/atalaya-change", { id: "../x" })).status, 400);

  const linked = await call("GET", "/api/issue/CORE-123/changes");
  assert.deepEqual(linked.body.changes.map((c) => c.id).sort(), [r.body.id, r2.body.id].sort());
  const d = await call("GET", "/api/issue/CORE-123");
  assert.equal(d.body.atalayaChanges.length, 2);
  assert.ok(Array.isArray(d.body.links));

  const rl = await call("POST", "/api/issue/CORE-123/remotelink", { url: "http://localhost:4400/#/changes/x", title: "Atalaya · x", globalId: "atalaya:x" });
  assert.equal(rl.status, 200);
  assert.deepEqual(jira.writes().at(-1), ["remotelink", "CORE-123", { url: "http://localhost:4400/#/changes/x", title: "Atalaya · x", globalId: "atalaya:x" }]);
  assert.equal((await call("POST", "/api/issue/CORE-123/remotelink", { url: "javascript:alert(1)", title: "x" })).status, 400);
});

test("novedades: primera visita, sondeo por updated y vinculadas a cambios", async () => {
  const first = await call("GET", "/api/notifications");
  assert.equal(first.body.firstVisit, true);
  assert.deepEqual(first.body.issues, []);
  const jql = watchJql("2026-11-01T00:00:00Z", ["CORE-123"]);
  assert.match(jql, /assignee = currentUser\(\) OR watcher = currentUser\(\).*key in \(CORE-123\)\) AND updated > "/);
  const r = await recentChanges(jira, atalaya, "2026-10-01T00:00:00Z");
  assert.deepEqual(r.issues.map((i) => i.key), ["CORE-123"]);
  assert.ok(r.issues[0].changes.length >= 1, "indica el cambio de Atalaya vinculado");
  const seen = await call("POST", "/api/notifications/seen");
  assert.match(seen.body.lastSeen, /^\d{4}-/);
});

test("issueToMarkdown de épica añade «## Elementos hijos» (sin subtareas)", async () => {
  const j = new MockJira();
  const epic = await j.getIssue("CORE-100");
  const children = await epicChildren(j, epic);
  assert.deepEqual(children.items.map((c) => c.key).sort(), ["CORE-123", "CORE-130"]);
  assert.equal(children.truncated, false);
  const md = issueToMarkdown(epic, "https://jira.example/browse/CORE-100", children);
  assert.match(md, /## Elementos hijos \(2\)/);
  assert.match(md, /- CORE-123 — Pagar con tarjeta \[Historia · En curso\]/);
  assert.equal(await epicChildren(j, await j.getIssue("CORE-123")), undefined);
});

test("epicChildren no lanza si la búsqueda falla y marca truncated al llegar al límite", async () => {
  const j = new MockJira();
  const epic = await j.getIssue("CORE-100");
  const failing = { searchIssues: async () => { throw new Error("Jira API error: 403"); } };
  assert.equal(await epicChildren(failing, epic), undefined);
  assert.doesNotMatch(issueToMarkdown(epic, "u", undefined), /Elementos hijos/);
  const many = Array.from({ length: CHILDREN_MAX }, (_, i) => ({ key: `CORE-${2000 + i}`, fields: { summary: "h", status: { name: "Por hacer" }, issuetype: { name: "Historia" } } }));
  const big = await epicChildren({ searchIssues: async () => many }, epic);
  assert.equal(big.truncated, true);
  assert.match(issueToMarkdown(epic, "u", big), /lista incompleta \(límite de 1000 hijos alcanzado\)/);
  const none = await epicChildren({ searchIssues: async () => [] }, epic);
  assert.match(issueToMarkdown(epic, "u", none), /## Elementos hijos \(0\)\n\n_Sin elementos hijos._/);
});
