import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import http from "node:http";
import { createHash } from "node:crypto";
import { startUi } from "../dist/http.js";
import { Mirror } from "../dist/mirror/sync.js";
import { propose, pendingIndex, findProposal, mirrorRel, docChangesOf, writeDraft, listDrafts } from "../dist/doc-tools.js";
import { DEMO_STORIES, writeDemoRules } from "./fixtures/demo-rule.mjs";
import { MockJira } from "./mock-jira.mjs";

const sha = (t) => createHash("sha256").update(t, "utf8").digest("hex");

function sandbox() {
  const root = mkdtempSync(path.join(tmpdir(), "jira-doc-"));
  const mroot = path.join(root, ".atalaya", "jira");
  mkdirSync(path.join(mroot, "CORE"), { recursive: true });
  const issues = {};
  for (const k of ["CORE-1", "CORE-2"]) {
    writeFileSync(path.join(mroot, "CORE", `${k}.md`), `# ${k}\n\nantes\n`);
    issues[k] = { file: `CORE/${k}.md`, remoteUpdated: "", base: {} };
  }
  writeFileSync(path.join(mroot, "CORE", ".sync.json"), JSON.stringify({ version: 1, project: "CORE", issues }));
  const mk = (id, extra = {}) => {
    mkdirSync(path.join(root, "changes", id, "proposals"), { recursive: true });
    writeFileSync(path.join(root, "changes", id, "change.json"), JSON.stringify({ id, kind: "doc", state: "in_progress", issues: ["CORE-1"], title: "t", ...extra }));
  };
  mk("CHG-20261108-doc-a");
  mkdirSync(path.join(root, "changes", "CHG-DEV"), { recursive: true });
  writeFileSync(path.join(root, "changes", "CHG-DEV", "change.json"), JSON.stringify({ id: "CHG-DEV", state: "draft", projects: [] }));
  const mirror = new Mirror(new MockJira(), { root: mroot, storyPointsField: "customfield_10016", acceptanceField: "", functionalFieldNames: [] });
  return { root, mroot, mirror, mk };
}

test("jira_propose (propose): propuesta válida, clave ajena, cambio no doc y ruta fuera del espejo", async () => {
  const { root, mirror } = sandbox();
  try {
    const p = await propose(root, mirror, { change: "CHG-20261108-doc-a", key: "core-1", proposed: "# CORE-1\n\ndespués\n", summary: "s" });
    assert.equal(p.key, "CORE-1");
    assert.equal(p.file, ".atalaya/jira/CORE/CORE-1.md");
    assert.equal(p.baseHash, sha("# CORE-1\n\nantes\n"));
    assert.equal(p.status, "pending");
    assert.ok(existsSync(path.join(root, "changes", "CHG-20261108-doc-a", "proposals", "CORE-1.json")));
    assert.equal(readFileSync(path.join(root, ".atalaya", "jira", "CORE", "CORE-1.md"), "utf8"), "# CORE-1\n\nantes\n", "no toca el espejo");
    await assert.rejects(propose(root, mirror, { change: "CHG-20261108-doc-a", key: "CORE-2", proposed: "x", summary: "" }), /no pertenece/);
    await assert.rejects(propose(root, mirror, { change: "CHG-DEV", key: "CORE-1", proposed: "x", summary: "" }), /no es un cambio documental/);
    await assert.rejects(propose(root, mirror, { change: "../x", key: "CORE-1", proposed: "x", summary: "" }), /no válido/);
    for (const f of [".atalaya/jira/../../x.md", "/etc/passwd.md", "changes/x.md", ".atalaya/jira/a.txt"]) assert.throws(() => mirrorRel(f), /espejo/);
    assert.deepEqual(await pendingIndex(root), { "CORE-1": "CHG-20261108-doc-a" });
    assert.equal((await findProposal(root, "CORE-1")).change, "CHG-20261108-doc-a");
    assert.equal((await docChangesOf(root, "CORE-1"))[0].proposal, "pending");
    // cambio cerrado (delivered/cancelled): sin insignias ni propuesta pendiente
    const cj = path.join(root, "changes", "CHG-20261108-doc-a", "change.json");
    for (const st of ["delivered", "cancelled"]) {
      writeFileSync(cj, JSON.stringify({ id: "CHG-20261108-doc-a", kind: "doc", state: st, issues: ["CORE-1"] }));
      assert.deepEqual(await pendingIndex(root), {});
      assert.equal(await findProposal(root, "CORE-1"), null);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("rutas HTTP del contrato con dashboard simulado", async () => {
  const { root, mirror } = sandbox();
  const calls = [];
  const dash = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      calls.push({ method: req.method, url: req.url, body: raw ? JSON.parse(raw) : null });
      res.setHeader("Content-Type", "application/json");
      if (req.url === "/api/doc-changes") return res.end(JSON.stringify({ change: "CHG-20261108-doc-new", sessionID: "ses_9" }));
      if (req.url.endsWith("/approve") && !calls.at(-1).body.force) {
        res.statusCode = 409;
        return res.end(JSON.stringify({ error: "conflicto", conflict: true, key: "CORE-1" }));
      }
      res.end(JSON.stringify({ ok: true, state: "review", conflicts: [] }));
    });
  });
  await new Promise((r) => dash.listen(0, "127.0.0.1", r));
  const dashboardUrl = `http://127.0.0.1:${dash.address().port}`;
  const { server, url } = await startUi({ jira: new MockJira(), mirror, baseUrl: "https://jira.example", atalayaRoot: root, dashboardUrl }, 0);
  const { server: noDash, url: url2 } = await startUi({ jira: new MockJira(), mirror, baseUrl: "https://jira.example", atalayaRoot: root, dashboardUrl: "" }, 0);
  const call = async (base, method, p, body) => {
    const res = await fetch(base + p, { method, headers: body !== undefined ? { "Content-Type": "application/json" } : {}, body: body !== undefined ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json() };
  };
  try {
    let r = await call(url, "POST", "/api/ai-change", { keys: ["CORE-1", "CORE-2"], prompt: "acorta" });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { change: "CHG-20261108-doc-new", sessionID: "ses_9", runsHash: "#/runs/chg:CHG-20261108-doc-new" });
    assert.deepEqual(calls[0].body, { source: "jira", issues: ["CORE-1", "CORE-2"], prompt: "acorta" });
    assert.equal((await call(url, "POST", "/api/ai-change", { keys: [], prompt: "x" })).status, 400);
    assert.equal((await call(url, "POST", "/api/ai-change", { keys: ["CORE-1"], prompt: "" })).status, 400);
    assert.equal((await call(url2, "POST", "/api/ai-change", { keys: ["CORE-1"], prompt: "x" })).status, 503);

    assert.equal((await call(url, "GET", "/api/issue/CORE-1/proposal")).status, 404);
    await propose(root, mirror, { change: "CHG-20261108-doc-a", key: "CORE-1", proposed: "# CORE-1\n\ndespués\n", summary: "s" });
    r = await call(url, "GET", "/api/issue/CORE-1/proposal");
    assert.equal(r.status, 200);
    assert.equal(r.body.change, "CHG-20261108-doc-a");
    assert.equal(r.body.current, "# CORE-1\n\nantes\n");
    assert.equal(r.body.proposal.proposed, "# CORE-1\n\ndespués\n");
    assert.deepEqual((await call(url, "GET", "/api/proposals")).body, { "CORE-1": "CHG-20261108-doc-a" });

    r = await call(url, "GET", "/api/ai-change/CHG-20261108-doc-a");
    assert.deepEqual(r.body.proposals, [{ key: "CORE-1", status: "pending", summary: "s" }]);
    assert.equal(r.body.state, "in_progress");
    assert.equal((await call(url, "GET", "/api/ai-change/..%2F..%2Fetc")).status, 400);
    assert.equal((await call(url, "GET", "/api/ai-change/CHG-DEV")).status, 400);
    assert.equal((await call(url, "GET", "/api/ai-change/CHG-NOPE")).status, 404);

    r = await call(url, "POST", "/api/issue/CORE-1/proposal/approve", { change: "CHG-20261108-doc-a" });
    assert.equal(r.status, 409);
    assert.equal(r.body.conflict, true);
    r = await call(url, "POST", "/api/issue/CORE-1/proposal/approve", { change: "CHG-20261108-doc-a", force: true });
    assert.equal(r.status, 200);
    assert.equal(calls.at(-1).url, "/api/doc-changes/CHG-20261108-doc-a/proposals/CORE-1/approve");
    assert.equal((await call(url, "POST", "/api/issue/CORE-1/proposal/reject", { change: "../../x" })).status, 400);
    r = await call(url, "POST", "/api/ai-change/CHG-20261108-doc-a/reject-all", {});
    assert.equal(r.status, 200);
    assert.equal(calls.at(-1).url, "/api/doc-changes/CHG-20261108-doc-a/reject-all");
  } finally {
    server.close();
    noDash.close();
    dash.close();
    rmSync(root, { recursive: true, force: true });
  }
});

function genSandbox() {
  const s = sandbox();
  writeDemoRules(s.root);
  s.mk("CHG-20261111-doc-gen", { intent: "generate", rule: "epicas", board: "12", issues: ["CORE-1"] });
  return s;
}

test("jira_draft_write (writeDraft): crea el borrador con la regla, slug único, drafts.json y nunca sobrescribe", async () => {
  const { root, mroot, mirror } = genSandbox();
  try {
    const a = await writeDraft(root, mirror, { change: "CHG-20261111-doc-gen", type: "Epic", summary: "Pagos web", body: "## Descripción\n\nx", links: ["CORE-1"] });
    assert.equal(a.file, ".atalaya/jira/DEST/NUEVA-pagos-web.md");
    const text = readFileSync(path.join(mroot, "DEST", "NUEVA-pagos-web.md"), "utf8");
    assert.match(text, /^key: NUEVA$/m);
    assert.match(text, /^board: 12$/m);
    assert.match(text, /^links: \[Relates:CORE-1\]$/m);
    assert.match(text, /^labels: \[atalaya-generated, demo\]$/m);
    assert.match(text, /^fields: \{Área: Ventas\}$/m);
    assert.match(text, /^source: CHG-20261111-doc-gen$/m);
    assert.match(text, /^rule: epicas\nruleVersion: 1$/m);
    assert.equal(a.ruleVersion, 1);
    assert.match(text, /^# NUEVA · \[DEV\] Pagos web$/m);
    const b = await writeDraft(root, mirror, { change: "CHG-20261111-doc-gen", type: "Epic", summary: "Pagos web", body: "otro" });
    assert.equal(b.file, ".atalaya/jira/DEST/NUEVA-pagos-web-2.md");
    assert.equal(readFileSync(path.join(mroot, "DEST", "NUEVA-pagos-web.md"), "utf8"), text, "no sobrescribe");
    // con padre bajado: dentro de la carpeta del padre
    const c = await writeDraft(root, mirror, { change: "CHG-20261111-doc-gen", type: "Story", parent: "CORE-1", summary: "Hija", body: "x" });
    assert.equal(c.file, ".atalaya/jira/CORE/CORE-1/NUEVA-hija.md");
    const d = await writeDraft(root, mirror, { change: "CHG-20261111-doc-gen", type: "Epic", summary: "[capa] Con bloque", body: "x" });
    assert.match(readFileSync(path.join(mroot, d.file.replace(".atalaya/jira/", "")), "utf8"), /^# NUEVA · \[DEV\]\[capa\] Con bloque$/m);
    assert.deepEqual((await listDrafts(root, "CHG-20261111-doc-gen")).map((d) => d.file), [a.file, b.file, c.file, d.file]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("jira_draft_write: cambio sin intent generate, cerrado, subtareas, Tareas, regla ajena y sin proyecto → error", async () => {
  const { root, mirror, mk } = genSandbox();
  try {
    const w = (o) => writeDraft(root, mirror, { change: "CHG-20261111-doc-gen", type: "Epic", summary: "s", body: "x", ...o });
    await assert.rejects(w({ change: "CHG-20261108-doc-a" }), /no es un cambio de generación/);
    await assert.rejects(w({ type: "Subtarea" }), /subtareas/);
    await assert.rejects(w({ body: "## Tareas\n\n### NUEVA: t" }), /Tareas/);
    await assert.rejects(w({ rule: "otra" }), /usa la regla/);
    await assert.rejects(w({ links: ["no vale"] }), /enlace no válido/);
    mk("CHG-20261111-doc-sinp", { intent: "generate", rule: "sinp", issues: ["CORE-1"] });
    writeFileSync(path.join(root, "config/jira/rules/sinp.md"), DEMO_STORIES.replace("id: historias", "id: sinp").replace("project: DEST", "project: "));
    await assert.rejects(writeDraft(root, mirror, { change: "CHG-20261111-doc-sinp", type: "Story", summary: "s", body: "x" }), /proyecto destino/);
    assert.ok((await writeDraft(root, mirror, { change: "CHG-20261111-doc-sinp", type: "Story", parent: "CORE-1", summary: "s", body: "x", labels: ["backend"] })).file.startsWith(".atalaya/jira/CORE/"));
    mk("CHG-20261111-doc-gen", { intent: "generate", rule: "epicas", state: "delivered" });
    await assert.rejects(w({}), /cerrado/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("HTTP generación: /api/rules (CRUD), /api/mirror/boards, ai-change intent generate, vista con borradores y cerrar/cancelar", async () => {
  const { root, mirror } = genSandbox();
  const calls = [];
  const dash = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      calls.push({ url: req.url, body: raw ? JSON.parse(raw) : null });
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(req.url === "/api/doc-changes" ? { change: "CHG-20261111-doc-gen", sessionID: "s" } : { ok: true, state: "delivered" }));
    });
  });
  await new Promise((r) => dash.listen(0, "127.0.0.1", r));
  const { server, url } = await startUi({ jira: new MockJira(), mirror, baseUrl: "https://jira.example", atalayaRoot: root, dashboardUrl: `http://127.0.0.1:${dash.address().port}` }, 0);
  const call = async (method, p, body) => {
    const res = await fetch(url + p, { method, headers: body !== undefined ? { "Content-Type": "application/json" } : {}, body: body !== undefined ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json() };
  };
  try {
    let r = await call("GET", "/api/rules");
    assert.deepEqual(r.body.rules.map((p) => [p.id, p.from, p.valid]), [["epicas", "Story", true], ["historias", "Epic", true]]);
    assert.match((await call("GET", "/api/rules?id=epicas")).body.template, /## Descripción/);
    assert.equal((await call("GET", "/api/rules?id=..%2Fx")).status, 400);
    assert.equal((await call("GET", "/api/rules?id=nada")).status, 404);
    const nueva = { id: "tareas", name: "Desde tareas", from: "Task", cardinality: "una-por-origen", output: "Story", generator: "ia", template: "## Descripción", instructions: "x" };
    r = await call("PUT", "/api/rules", nueva);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.rule.from, "Task");
    assert.equal((await call("PUT", "/api/rules", nueva)).status, 409);
    r = await call("PUT", "/api/rules", { ...nueva, id: "mala", generator: "x" });
    assert.deepEqual([r.status, /generator/.test(r.body.error)], [400, true]);
    // estados y versión (2.17.0): publicar, clonar, descartar
    assert.equal(r.status, 400);
    r = await call("POST", "/api/rules/publish", { id: "tareas" });
    assert.deepEqual([r.status, r.body.rule.status, r.body.rule.version], [200, "published", 1]);
    r = await call("POST", "/api/rules/clone", { id: "tareas", name: "Tareas web" });
    assert.deepEqual([r.status, r.body.rule.id, r.body.rule.status, r.body.rule.version], [200, "tareas-web", "draft", 1]);
    assert.equal((await call("POST", "/api/rules/discard", { id: "tareas-web" })).status, 409);
    assert.equal((await call("PUT", "/api/rules", { ...nueva, originalId: "tareas", name: "Cambiada" })).body.rule.publishedVersion, 1);
    r = await call("POST", "/api/rules/discard", { id: "tareas" });
    assert.deepEqual([r.status, r.body.rule.name], [200, "Desde tareas"]);
    assert.equal((await call("DELETE", "/api/rules?id=tareas-web")).status, 200);
    assert.equal((await call("DELETE", "/api/rules?id=tareas")).status, 200);
    assert.equal((await call("DELETE", "/api/rules?id=tareas")).status, 404);
    assert.equal((await call("GET", "/api/profiles")).status, 404, "perfiles retirados");
    assert.deepEqual((await call("GET", "/api/mirror/boards")).body, { boards: [] });
    mkdirSync(path.join(root, "projects"), { recursive: true });
    writeFileSync(path.join(root, "projects", "registry.json"), JSON.stringify({ projects: [{ id: "p-backend", asset: "p", layer: "backend" }] }));
    assert.deepEqual((await call("GET", "/api/atalaya/projects")).body, { mode: "code", projects: [{ id: "p-backend", asset: "p", layer: "backend" }] });
    writeFileSync(path.join(root, "atalaya.settings.local.json"), JSON.stringify({ mode: "functional" }));
    assert.equal((await call("GET", "/api/atalaya/projects")).body.mode, "functional");

    r = await call("POST", "/api/ai-change", { keys: ["CORE-1"], intent: "generate", rule: "epicas" });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(calls.at(-1).body, { source: "jira", issues: ["CORE-1"], prompt: "", intent: "generate", rule: "epicas", generator: "ia", board: "12" });
    assert.equal((await call("POST", "/api/ai-change", { keys: ["CORE-1"], intent: "generate", rule: "historias" })).status, 400, "analisis-tecnico exige proyectos");
    r = await call("POST", "/api/ai-change", { keys: ["CORE-1"], intent: "generate", rule: "historias", projects: ["p-backend"], board: "33" });
    assert.equal(r.status, 200);
    assert.deepEqual([calls.at(-1).body.generator, calls.at(-1).body.projects, calls.at(-1).body.board], ["analisis-tecnico", ["p-backend"], "33"]);
    assert.equal((await call("POST", "/api/ai-change", { keys: ["CORE-1"], intent: "generate", rule: "nope" })).status, 400);
    assert.equal((await call("POST", "/api/ai-change", { keys: ["CORE-1"], intent: "generate" })).status, 400);

    await writeDraft(root, mirror, { change: "CHG-20261111-doc-gen", type: "Epic", summary: "E", body: "x" });
    r = await call("GET", "/api/ai-change/CHG-20261111-doc-gen");
    assert.equal(r.body.intent, "generate");
    assert.deepEqual(r.body.drafts.map((d) => d.file), [".atalaya/jira/DEST/NUEVA-e.md"]);
    for (const a of ["close", "cancel"]) {
      assert.equal((await call("POST", `/api/ai-change/CHG-20261111-doc-gen/${a}`, {})).status, 200);
      assert.equal(calls.at(-1).url, `/api/doc-changes/CHG-20261111-doc-gen/${a}`);
    }
  } finally {
    server.close();
    dash.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test("jira_draft_write concurrente: drafts.json no pierde entradas y no hay ficheros duplicados", async () => {
  const { root, mirror } = genSandbox();
  try {
    const n = 25;
    const recs = await Promise.all(Array.from({ length: n }, (_, i) =>
      writeDraft(root, mirror, { change: "CHG-20261111-doc-gen", type: "Epic", summary: i % 2 ? "Mismo título" : `Épica ${i}`, body: "x" })));
    const files = recs.map((r) => r.file);
    assert.equal(new Set(files).size, n, "slugs únicos");
    const saved = await listDrafts(root, "CHG-20261111-doc-gen");
    assert.equal(saved.length, n);
    assert.deepEqual(new Set(saved.map((d) => d.file)), new Set(files));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
