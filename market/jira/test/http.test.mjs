import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import http from "node:http";
import { startUi } from "../dist/http.js";
import { Mirror } from "../dist/mirror/sync.js";
import { MockJira } from "./mock-jira.mjs";

let server, base, root, jira;

before(async () => {
  root = mkdtempSync(path.join(tmpdir(), "jira-ui-"));
  jira = new MockJira();
  const mirror = new Mirror(jira, { root, storyPointsField: "customfield_10016", acceptanceField: "", functionalFieldNames: [] });
  await mirror.ensureRoot();
  const r = await startUi({ jira, mirror, baseUrl: "https://jira.example" }, 0);
  server = r.server;
  base = r.url;
});

after(() => {
  server?.close();
  rmSync(root, { recursive: true, force: true });
});

async function call(method, url, body, headers = {}) {
  const res = await fetch(base + url, {
    method,
    headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const ct = res.headers.get("content-type") || "";
  return { status: res.status, body: ct.includes("json") ? await res.json() : await res.text(), headers: res.headers };
}

test("personas asignables del proyecto con caché, filtros de persona en backlog y pull por tablero", async () => {
  const a = await call("GET", "/api/people?project=core");
  assert.equal(a.status, 200);
  assert.deepEqual(a.body.users.map((u) => u.accountId), ["acc-ana", "acc-luis"]);
  assert.equal((await call("GET", "/api/people?project=CORE")).body.cached, true);
  assert.equal(jira.calls.filter((c) => c[1] === "assignable CORE").length, 1, "una sola llamada a Jira por proyecto");
  assert.equal((await call("GET", "/api/people")).status, 400);
  const b = await call("GET", "/api/backlog?project=CORE&assignee=acc-ana&reporter=me");
  assert.match(b.body.jql, /assignee = "acc-ana" AND reporter = currentUser\(\)/);
  assert.equal((await call("GET", '/api/backlog?project=CORE&assignee=x"%20OR%201=1')).status, 400);
  assert.equal((await call("POST", "/api/pull", { project: "CORE", board: "x" })).status, 400);
});

test("sirve la web con CSP y sin recursos externos", async () => {
  const r = await call("GET", "/");
  assert.equal(r.status, 200);
  assert.match(r.body, /<script src="\/app.js">/);
  assert.doesNotMatch(r.body, /https?:\/\//, "sin CDN");
  assert.match(r.headers.get("content-security-policy"), /script-src 'self'/);
  assert.equal((await call("GET", "/app.js")).status, 200);
  assert.equal((await call("GET", "/app.css")).status, 200);
});

test("rechaza Origin ajeno y Host no local", async () => {
  const r = await call("POST", "/api/pull", { project: "CORE" }, { Origin: "http://evil.example" });
  assert.equal(r.status, 403);
  const status = await new Promise((resolve) => {
    const u = new URL(base);
    http.get({ host: u.hostname, port: u.port, path: "/api/config", headers: { Host: "evil.example" } }, (res) => resolve(res.statusCode));
  });
  assert.equal(status, 403);
  const trav = await call("GET", "/..%2f..%2fpackage.json");
  assert.equal(trav.status, 403);
  const trav2 = await call("GET", "/%2e%2e/atalaya-plugin.json");
  assert.notEqual(typeof trav2.body === "string" && trav2.body.includes('"manifestVersion"'), true);
});

test("sesión y estado local de la pantalla (sin proyectos configurados)", async () => {
  assert.deepEqual((await call("GET", "/api/session")).body.valid, true);
  const c = await call("GET", "/api/config");
  assert.equal(c.body.project, null, "sin proyecto hasta que el usuario elige");
  assert.equal(c.body.projects, undefined, "los proyectos ya no vienen de la configuración");
  const put = await call("PUT", "/api/config", { project: "otro", board: 8, favorites: ["CORE", "core", "mal formato!"] });
  assert.equal(put.body.project, "OTRO");
  assert.equal(put.body.board, 8);
  assert.deepEqual(put.body.favorites, ["CORE"]);
  const core = await call("PUT", "/api/config", { project: "CORE", board: 7 });
  assert.deepEqual(core.body.boards, { OTRO: 8, CORE: 7 }, "último board recordado por proyecto");
  const back = await call("PUT", "/api/config", { project: "OTRO" });
  assert.equal(back.body.board, 8);
  assert.deepEqual(back.body.favorites, ["CORE"], "los favoritos se conservan");
});

test("proyectos y boards desde Jira", async () => {
  const all = await call("GET", "/api/projects");
  assert.equal(all.status, 200);
  assert.deepEqual(all.body.projects.map((p) => p.key), ["OTRO", "CORE", "PORT"], "ordenados por nombre");
  const q = await call("GET", "/api/projects?q=port");
  assert.deepEqual(q.body.projects.map((p) => p.key), ["PORT"]);
  const b = await call("GET", "/api/boards?project=otro");
  assert.deepEqual(b.body.boards.map((x) => x.id), [8, 9]);
  assert.equal(jira.boardQueries.at(-1), "OTRO", "filtra por projectKeyOrId");
  const none = await call("GET", "/api/boards?project=PORT");
  assert.deepEqual(none.body.boards, []);
});

test("bajada asíncrona con progreso y árbol vacío", async () => {
  const empty = await call("GET", "/api/tree?project=OTRO");
  assert.equal(empty.body.empty, true);
  assert.equal((await call("POST", "/api/pull", {})).status, 400);
  const start = await call("POST", "/api/pull", { project: "CORE", async: true });
  assert.equal(start.status, 200);
  assert.match(start.body.jobId, /^[0-9a-f-]{36}$/);
  let job;
  for (let i = 0; i < 50; i++) {
    job = (await call("GET", `/api/pull/${start.body.jobId}`)).body;
    if (job.state !== "running") break;
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.equal(job.state, "done");
  assert.equal(job.result.project, "CORE");
  assert.equal(job.progress.phase, "write");
  assert.equal(job.progress.done, job.progress.total, JSON.stringify(job));
  const tree = await call("GET", "/api/tree?project=CORE");
  assert.equal(tree.body.empty, false);
  assert.equal(tree.body.pulling, null);
  assert.equal((await call("GET", "/api/pull/00000000-0000-0000-0000-000000000000")).status, 404);
});

test("espejo: pull → tree → file → editar → preview → apply → diff", async () => {
  const pull = await call("POST", "/api/pull", { project: "CORE" });
  assert.equal(pull.status, 200);
  assert.ok(pull.body.total >= 4);
  const tree = await call("GET", "/api/tree?project=CORE");
  assert.equal(tree.status, 200);
  const epicDir = tree.body.tree.find((n) => n.type === "dir" && n.key === "CORE-100");
  const storyNode = epicDir.children.find((n) => n.key === "CORE-123");
  const f = await call("GET", `/api/file?path=${encodeURIComponent(storyNode.path)}`);
  assert.equal(f.body.dirty, false);
  assert.ok(f.body.sections.some((s) => s.name === "Tareas"));
  const edited = f.body.text.replace("priority: Medium", "priority: High");
  const put = await call("PUT", `/api/file?path=${encodeURIComponent(storyNode.path)}`, { text: edited });
  assert.equal(put.body.dirty, true);
  const bad = await call("GET", "/api/file?path=../../etc/passwd.md");
  assert.equal(bad.status, 400);

  const preview = await call("POST", "/api/push/preview", { paths: [storyNode.path] });
  assert.equal(preview.status, 200);
  assert.equal(preview.body.ops[0].changes[0].field, "priority");
  assert.equal(preview.body.ops[0].payload, undefined, "el payload no viaja al navegador");
  assert.equal(jira.writes().length, 0);
  const noPlan = await call("POST", "/api/push/apply", { planId: "nope" });
  assert.equal(noPlan.status, 409);
  assert.equal(noPlan.body.code, "PLAN_EXPIRED");
  const apply = await call("POST", "/api/push/apply", { planId: preview.body.planId });
  assert.equal(apply.body.applied[0].key, "CORE-123");
  assert.deepEqual(jira.writes()[0], ["update", "CORE-123", { priority: { name: "High" } }]);

  const diff = await call("GET", "/api/diff?key=CORE-123");
  assert.equal(diff.status, 200);
  assert.equal(diff.body.local, diff.body.remote);
  const resolve = await call("POST", "/api/resolve", { key: "CORE-123", choice: "remote" });
  assert.equal(resolve.status, 200);
});

test("backlog, tablero, detalle y escrituras de issue", async () => {
  const b = await call("GET", "/api/backlog?project=CORE&status=open&text=pago");
  assert.equal(b.status, 200);
  assert.match(b.body.jql, /project = CORE AND statusCategory != Done AND text ~ "pago"/);
  const board = await call("GET", "/api/board/7/sprint");
  assert.equal(board.body.sprint.name, "Sprint 42");
  assert.equal(board.body.columns[0].status, "En curso");
  const d = await call("GET", "/api/issue/CORE-123");
  assert.equal(d.body.key, "CORE-123");
  assert.equal(d.body.subtasks.length, 2);
  assert.match(d.body.description, /Criterios de aceptación/);
  assert.equal((await call("GET", "/api/issue/CORE-123/transitions")).body.transitions.length, 2);
  assert.equal((await call("POST", "/api/issue/CORE-123/transition", { transition: "11" })).body.status, "En curso");
  assert.equal((await call("POST", "/api/issue/CORE-123/assign", { accountId: "acc-luis" })).status, 200);
  assert.equal((await call("POST", "/api/issue/CORE-123/comment", { body: "hola" })).status, 200);
  const created = await call("POST", "/api/issue", { project: "CORE", type: "Historia", summary: "Nueva", parent: "CORE-100" });
  assert.match(created.body.key, /^CORE-\d+$/);
  assert.equal((await call("GET", "/api/users?q=ana")).body.users[0].accountId, "acc-ana");
  assert.equal((await call("GET", "/api/issue/nope")).status, 400);
  assert.equal((await call("GET", "/api/issue/CORE-999")).body.code, "JIRA_ERROR");
});

test("tablero kanban, scrum sin sprint y board que no admite sprints", async () => {
  const k = await call("GET", "/api/board/8/sprint");
  assert.equal(k.status, 200);
  assert.equal(k.body.boardType, "kanban");
  assert.deepEqual(k.body.columns.map((c) => c.status), ["Backlog", "Haciendo", "Hecho"]);
  assert.ok(k.body.columns[1].issues.some((i) => i.key === "CORE-123"));
  const fallback = await call("GET", "/api/board/10/sprint");
  assert.equal(fallback.status, 200);
  assert.equal(fallback.body.boardType, "kanban");
  const empty = await call("GET", "/api/board/9/sprint");
  assert.equal(empty.body.sprint, null);
  assert.match(empty.body.message, /ningún sprint activo/);
  const missing = await call("GET", "/api/board/99/sprint");
  assert.equal(missing.status, 404);
  assert.doesNotMatch(missing.body.error, /rest\/agile|errorMessages/);
});

test("backlog: clave, texto libre y JQL", async () => {
  const key = await call("GET", "/api/backlog?project=CORE&jql=core-123");
  assert.equal(key.body.jql, "key = CORE-123");
  assert.equal(key.body.issues[0].key, "CORE-123");
  const key2 = await call("GET", "/api/backlog?project=CORE&text=CORE-456");
  assert.equal(key2.body.jql, "key = CORE-456");
  const free = await call("GET", "/api/backlog?project=CORE&jql=pago con \"tarjeta\"");
  assert.match(free.body.jql, /^project = CORE AND text ~ "pago con  tarjeta" /);
  const jql = await call("GET", "/api/backlog?project=CORE&jql=" + encodeURIComponent("project = CORE AND labels = web"));
  assert.equal(jql.body.jql, "project = CORE AND labels = web");
  const forced = await call("GET", "/api/backlog?project=CORE&mode=jql&jql=bad query");
  assert.equal(forced.status, 400);
  assert.equal(forced.body.code, "JIRA_QUERY");
  assert.match(forced.body.error, /La consulta JQL no es válida.*Error in the JQL Query/);
  assert.doesNotMatch(forced.body.error, /rest\/api/);
});

test("GET /api/issue/:key de épica incluye children sin subtareas; no épica no lo trae", async () => {
  const epic = await call("GET", "/api/issue/CORE-100");
  assert.equal(epic.status, 200);
  const keys = epic.body.children.map((c) => c.key);
  assert.ok(keys.includes("CORE-123") && keys.includes("CORE-130"));
  assert.ok(!keys.includes("CORE-124") && !keys.includes("CORE-125"));
  const c = epic.body.children.find((x) => x.key === "CORE-123");
  assert.deepEqual(Object.keys(c).sort(), ["isSubtask", "key", "status", "statusCategory", "summary", "type"]);
  assert.equal(c.statusCategory, "indeterminate");
  assert.ok(epic.body.children.every((x) => !x.isSubtask));
  assert.ok(jira.calls.some(([k, q]) => k === "search" && /^parent = CORE-100 ORDER BY rank/.test(q)));
  const story = await call("GET", "/api/issue/CORE-123");
  assert.equal(story.body.children, undefined);
});

test("GET /api/issue/:key de épica no se rompe si falla la búsqueda de hijos; childrenTruncated al límite", async () => {
  const orig = jira.searchIssues;
  try {
    jira.searchIssues = async () => { throw new Error("Jira API error: 500"); };
    const r = await call("GET", "/api/issue/CORE-100");
    assert.equal(r.status, 200);
    assert.equal(r.body.children, undefined);
    jira.searchIssues = async () => Array.from({ length: 1000 }, (_, i) => ({ key: `CORE-${3000 + i}`, fields: { summary: "h", status: { name: "x" }, issuetype: { name: "Historia" } } }));
    const t = await call("GET", "/api/issue/CORE-100");
    assert.equal(t.body.children.length, 1000);
    assert.equal(t.body.childrenTruncated, true);
  } finally {
    jira.searchIssues = orig;
  }
});
