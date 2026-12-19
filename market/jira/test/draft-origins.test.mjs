// Origen de los borradores NUEVA en el Espejo: filtro «Origen» y chip (CHG-20261122-plugin-jira-origen-borradores).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { renderDraft } from "../dist/mirror/format.js";
import { Mirror, draftOrigins } from "../dist/mirror/sync.js";
import { MockJira } from "./mock-jira.mjs";

const draft = (over = {}) =>
  renderDraft({ type: "Historia", summary: "S", board: "", rule: "r", links: [], labels: [], fields: {}, source: "", body: "## Descripción\n\nx", ...over });

const flat = (tree) => {
  const out = [];
  const walk = (ns) => ns.forEach((n) => { out.push(n); walk(n.children || []); });
  walk(tree);
  return out;
};

test("draftOrigins: padre + enlaces sin duplicados; NUEVA no cuenta; cambio de generación solo si no hay propios", () => {
  assert.deepEqual(draftOrigins("CORE-1", ["core-2", "CORE-1"]), ["CORE-1", "CORE-2"]);
  assert.deepEqual(draftOrigins("NUEVA-x", [], ["CORE-9"]), ["CORE-9"]);
  assert.deepEqual(draftOrigins("", ["CORE-3"], ["CORE-9"]), ["CORE-3"]);
  assert.deepEqual(draftOrigins("", []), []);
});

test("tree: borradores con parent, solo enlazados (raíz), por cambio de generación y heredados de un borrador padre", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "jira-origins-"));
  try {
    const mirrorRoot = path.join(root, ".atalaya", "jira");
    await mkdir(path.join(root, "changes", "CHG-GEN"), { recursive: true });
    await writeFile(path.join(root, "changes", "CHG-GEN", "change.json"), JSON.stringify({ id: "CHG-GEN", issues: ["CORE-123"] }));
    const mirror = new Mirror(new MockJira(), { root: mirrorRoot, storyPointsField: "customfield_10016", acceptanceField: "", atalayaRoot: root });
    await mirror.pull({ project: "CORE" });
    const P = path.join(mirrorRoot, "CORE");
    await writeFile(path.join(P, "NUEVA-hija.md"), draft({ parent: "CORE-100", source: "CHG-GEN" }));
    await writeFile(path.join(P, "NUEVA-enlazada.md"), draft({ links: [{ type: "Relates", key: "CORE-123" }], source: "CHG-GEN" }));
    await writeFile(path.join(P, "NUEVA-gen.md"), draft({ type: "Epic", source: "CHG-GEN" }));
    await writeFile(path.join(P, "NUEVA-nieta.md"), draft({ parent: "NUEVA-gen" }));
    await writeFile(path.join(P, "NUEVA-huerfana.md"), draft({ source: "CHG-NOEXISTE" }));
    const nodes = flat(await mirror.tree("CORE"));
    const by = (n) => nodes.find((x) => x.name === n);
    assert.deepEqual(by("NUEVA-hija").origins, ["CORE-100"]);
    assert.equal(by("NUEVA-hija").parent, "CORE-100");
    assert.equal(by("NUEVA-hija").source, "CHG-GEN");
    assert.deepEqual(by("NUEVA-enlazada").links, ["CORE-123"]);
    assert.deepEqual(by("NUEVA-enlazada").origins, ["CORE-123"]);
    assert.deepEqual(by("NUEVA-gen").origins, ["CORE-123"], "issues del change.json del cambio de generación");
    assert.deepEqual(by("NUEVA-nieta").origins, ["CORE-123"], "hereda del borrador padre");
    assert.deepEqual(by("NUEVA-huerfana").origins, []);
    // Sin atalayaRoot no se lee change.json
    const m2 = new Mirror(new MockJira(), { root: mirrorRoot, storyPointsField: "customfield_10016", acceptanceField: "" });
    assert.deepEqual(flat(await m2.tree("CORE")).find((x) => x.name === "NUEVA-gen").origins, []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("UI: draftOriginsOf, matchOrigin y originText (helpers puros de web/app.js)", () => {
  const src = readFileSync(new URL("../web/app.js", import.meta.url), "utf8");
  const block = /\/\/ <ai-helpers>([\s\S]*?)\/\/ <\/ai-helpers>/.exec(src)[1];
  const H = new Function(`${block}; return { draftOriginsOf, matchOrigin, originText, filterTree };`)();
  const tree = [
    { type: "dir", name: "CORE-1 E", key: "CORE-1", children: [
      { type: "file", key: "CORE-1", title: "Épica uno", epic: true },
      { type: "file", name: "NUEVA-a", draft: true, origins: ["CORE-1"] },
    ] },
    { type: "file", name: "NUEVA-b", draft: true, origins: ["CORE-7", "CORE-1"] },
    { type: "file", key: "CORE-7", title: "Otra", origins: ["X-1"] },
  ];
  assert.deepEqual(H.draftOriginsOf(tree), [{ key: "CORE-1", title: "Épica uno" }, { key: "CORE-7", title: "Otra" }]);
  const only7 = H.filterTree(tree, (n) => H.matchOrigin(n, "CORE-7"));
  assert.deepEqual(only7.map((n) => n.name), ["NUEVA-b"]);
  assert.equal(H.filterTree(tree, (n) => H.matchOrigin(n, "CORE-1")).length, 2);
  assert.equal(H.matchOrigin({ key: "CORE-7" }, ""), true);
  assert.equal(H.originText(tree[1], "core-7"), true);
  assert.equal(H.originText(tree[2], "x-1"), false, "solo borradores");
});
