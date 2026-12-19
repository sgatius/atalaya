// Épica borrador dentro de otra épica existente (CHG-20261122-plugin-jira-epica-padre).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { renderDraft } from "../dist/mirror/format.js";
import { Mirror, formatPlan, readableJiraError } from "../dist/mirror/sync.js";
import { MockJira } from "./mock-jira.mjs";

function newMirror(jira = new MockJira()) {
  const root = mkdtempSync(path.join(tmpdir(), "jira-epic-parent-"));
  const mirror = new Mirror(jira, { root, storyPointsField: "customfield_10016", acceptanceField: "", functionalFieldNames: [] });
  return { jira, mirror, root, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}
const draft = (over = {}) => renderDraft({ type: "Epic", summary: "Épica hija", body: "## Descripción\n\nTexto.", labels: [], links: [], fields: {}, ...over });
const REL = "CORE/NUEVA-epica-hija.md";

test("setDraftParent: valida formato, existencia y tipo Épica; escribe parent y la vista previa muestra «hija de»", async () => {
  const { jira, mirror, root, cleanup } = newMirror();
  try {
    await mirror.pull({ project: "CORE" });
    await writeFile(path.join(root, REL), draft());
    await assert.rejects(mirror.setDraftParent(REL, "no vale"), /no válida/);
    await assert.rejects(mirror.setDraftParent(REL, "CORE-999"), /no existe/);
    await assert.rejects(mirror.setDraftParent(REL, "CORE-123"), /no es una Épica/);
    const r = await mirror.setDraftParent(REL, "core-100");
    assert.equal(r.parent, "CORE-100");
    assert.equal(jira.writes().length, 0, "no escribe en Jira");
    const text = await readFile(path.join(root, REL), "utf8");
    assert.match(text, /^---\nkey: NUEVA\ntype: Epic\nparent: CORE-100\n/);
    await assert.rejects(mirror.setDraftParent(REL, "CORE-100"), /ya tiene padre/);
    const plan = await mirror.preview({ project: "CORE" });
    const op = plan.ops.find((o) => o.kind === "createIssue");
    assert.equal(op.parent, "CORE-100");
    assert.match(formatPlan(plan), /Crear Epic hija de CORE-100: «Épica hija»/);
    const res = await mirror.apply(plan.planId);
    assert.deepEqual(res.errors, []);
    assert.equal(res.created[0].parent, "CORE-100");
    assert.deepEqual(jira.calls.find((c) => c[0] === "create")[1].parent, { key: "CORE-100" });
  } finally {
    cleanup();
  }
});

test("setDraftParent: solo borradores de tipo Épica; rutas fuera del espejo rechazadas", async () => {
  const { mirror, root, cleanup } = newMirror();
  try {
    await mirror.pull({ project: "CORE" });
    await writeFile(path.join(root, "CORE/NUEVA-h.md"), draft({ type: "Historia" }));
    await assert.rejects(mirror.setDraftParent("CORE/NUEVA-h.md", "CORE-100"), /tipo Épica/);
    await assert.rejects(mirror.setDraftParent("../fuera.md", "CORE-100"), /fuera del espejo/);
  } finally {
    cleanup();
  }
});

test("apply: si Jira rechaza el padre, la épica no se crea y el error de Jira es legible (sin enlace de reserva)", async () => {
  const jira = new MockJira();
  const create = jira.createIssue.bind(jira);
  jira.createIssue = async (fields) => {
    if (fields.parent) {
      jira.calls.push(["create-rejected", fields.parent.key]);
      throw new Error(`Jira API error: 400 Bad Request - /rest/api/3/issue\n{"errorMessages":[],"errors":{"parent":"El padre no es válido para este tipo de issue."}}`);
    }
    return create(fields);
  };
  const { mirror, root, cleanup } = newMirror(jira);
  try {
    await mirror.pull({ project: "CORE" });
    await writeFile(path.join(root, REL), draft());
    await mirror.setDraftParent(REL, "CORE-100");
    const plan = await mirror.preview({ project: "CORE" });
    const res = await mirror.apply(plan.planId);
    assert.equal(res.created.length, 0);
    assert.equal(res.errors.length, 1);
    assert.equal(res.errors[0].error, "Jira no ha creado «Épica hija» como hija de CORE-100: El padre no es válido para este tipo de issue.");
    assert.ok(!jira.calls.some((c) => c[0] === "link"), "sin enlace de reserva");
    assert.match(await readFile(path.join(root, REL), "utf8"), /^key: NUEVA$/m, "el borrador sigue ahí (reintentable)");
    assert.equal(readableJiraError("Jira API error: 500 X - /url"), "Jira API error: 500 X");
  } finally {
    cleanup();
  }
});
