// JiraClient con fetch simulado: paginación de proyectos (project/search) y filtro de boards por proyecto.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { JiraClient } from "../dist/jira-client.js";

const realFetch = globalThis.fetch;
let urls = [];

const projects = Array.from({ length: 120 }, (_, i) => ({ id: String(10000 + i), key: `P${i}`, name: `Proyecto ${String(i).padStart(3, "0")}`, extra: "x" }));

before(() => {
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    urls.push(url);
    const json = (body) => new Response(JSON.stringify(body), { status: 200 });
    if (url.pathname === "/rest/api/3/myself") return json({ accountId: "me" });
    if (url.pathname === "/rest/api/3/project/search") {
      const start = Number(url.searchParams.get("startAt"));
      const max = Number(url.searchParams.get("maxResults"));
      const q = (url.searchParams.get("query") || "").toLowerCase();
      const all = projects.filter((p) => !q || p.key.toLowerCase().includes(q) || p.name.toLowerCase().includes(q));
      const values = all.slice(start, start + max);
      return json({ values, startAt: start, total: all.length, isLast: start + max >= all.length });
    }
    if (url.pathname === "/rest/api/3/search/jql") {
      const tok = Number(url.searchParams.get("nextPageToken") || 0);
      const max = Number(url.searchParams.get("maxResults"));
      const total = 250;
      const issues = Array.from({ length: Math.min(max, total - tok) }, (_, i) => ({ key: `X-${tok + i}`, fields: {} }));
      const next = tok + issues.length;
      return json({ issues, ...(next < total ? { nextPageToken: String(next) } : {}) });
    }
    if (url.pathname === "/rest/agile/1.0/board") {
      const p = url.searchParams.get("projectKeyOrId");
      const boards = [{ id: 1, name: "A", type: "scrum", pk: "CORE" }, { id: 2, name: "B", type: "kanban", pk: "OTRO" }];
      return json({ values: boards.filter((b) => !p || b.pk === p), isLast: true });
    }
    if (url.pathname === "/rest/api/3/issue/createmeta/CORE/issuetypes") return json({ issueTypes: [{ id: "10000", name: "Epic" }, { id: "10001", name: "Historia" }] });
    if (url.pathname === "/rest/api/3/issue/createmeta/CORE/issuetypes/10000") {
      const start = Number(url.searchParams.get("startAt"));
      const all = [
        { fieldId: "summary", name: "Resumen", required: true },
        { fieldId: "customfield_200", name: "Área", required: false, allowedValues: [{ id: "1", value: "Ventas" }] },
      ];
      return json({ fields: all.slice(start, start + 1), startAt: start, total: all.length });
    }
    return new Response("not found", { status: 404 });
  };
});

after(() => {
  globalThis.fetch = realFetch;
});

const client = () => new JiraClient({ jiraBaseUrl: "https://jira.example/", sessionToken: "t", storyPointsField: "customfield_10016", acceptanceField: "" });

test("getProjects pagina project/search ordenado por nombre y devuelve solo id/key/name", async () => {
  urls = [];
  const r = await client().getProjects();
  assert.equal(r.length, 120);
  assert.deepEqual(Object.keys(r[0]).sort(), ["id", "key", "name", "projectTypeKey"]);
  const pages = urls.filter((u) => u.pathname === "/rest/api/3/project/search");
  assert.equal(pages.length, 3);
  assert.deepEqual(pages.map((u) => u.searchParams.get("startAt")), ["0", "50", "100"]);
  assert.ok(pages.every((u) => u.searchParams.get("orderBy") === "name"));
});

test("getProjects con búsqueda y límite", async () => {
  urls = [];
  const r = await client().getProjects("proyecto 01");
  assert.deepEqual(r.map((p) => p.key), Array.from({ length: 10 }, (_, i) => `P${10 + i}`));
  assert.equal(urls.find((u) => u.pathname.endsWith("/project/search")).searchParams.get("query"), "proyecto 01");
  assert.equal((await client().getProjects(undefined, 60)).length, 60);
});

test("getBoards filtra por projectKeyOrId", async () => {
  urls = [];
  const r = await client().getBoards(undefined, "OTRO");
  assert.deepEqual(r.map((b) => b.id), [2]);
  assert.equal(urls.find((u) => u.pathname === "/rest/agile/1.0/board").searchParams.get("projectKeyOrId"), "OTRO");
});

test("searchIssues pagina por nextPageToken y notifica onPage con los acumulados", async () => {
  const pages = [];
  const r = await client().searchIssues("project = X", 50000, ["summary"], (n) => pages.push(n));
  assert.equal(r.length, 250);
  assert.equal(pages.at(-1), 250);
  assert.ok(pages.length >= 2 && pages.every((n, i) => i === 0 || n > pages[i - 1]));
  const capped = [];
  assert.equal((await client().searchIssues("project = X", 120, ["summary"], (n) => capped.push(n))).length, 120);
  assert.equal(capped.at(-1), 120);
});

test("getCreateMeta: resuelve el tipo por nombre y pagina los campos", async () => {
  const c = client();
  const meta = await c.getCreateMeta("CORE", "epic");
  assert.equal(meta.issueTypeId, "10000");
  assert.deepEqual(meta.fields.map((f) => f.fieldId), ["summary", "customfield_200"]);
  assert.equal(meta.fields[1].allowedValues[0].value, "Ventas");
  await assert.rejects(c.getCreateMeta("CORE", "Bug"), /no tiene el tipo/);
});
