// Contrato de gestión v1 de Atalaya (jira_trabajo_*): ámbitos → JQL, modelo común y validación antes de escribir.
import { test } from "node:test";
import assert from "node:assert/strict";
import { jqlDeAmbito, jqlDeFiltros, tipoComun, estadoComun, elementoDe, erroresDeCampos, trabajo } from "../dist/trabajo.js";
import { MockJira } from "./mock-jira.mjs";

/** El simulador de siempre con lo que necesita el contrato: tipos del proyecto, parentEpic y createmeta por id. */
class MockTrabajo extends MockJira {
  async getIssueTypes() {
    return [
      { id: "10000", name: "Epic", subtask: false, hierarchyLevel: 1 },
      { id: "10001", name: "Historia", subtask: false, hierarchyLevel: 0 },
      { id: "10003", name: "Historia de Soporte", subtask: false, hierarchyLevel: 0 },
      { id: "10002", name: "Subtarea", subtask: true, hierarchyLevel: -1 },
    ];
  }

  async searchIssues(jql, max, fields) {
    if (!/parentEpic/.test(jql)) return super.searchIssues(jql, max, fields);
    this.calls.push(["search", jql]);
    const list = (s) => s.split(",").map((x) => x.trim());
    const enEpica = (i, eps) => eps.includes(i.key) || eps.includes(i.fields.parent?.key) || eps.includes(this.issues.get(i.fields.parent?.key)?.fields.parent?.key);
    let out = [...this.issues.values()];
    const pr = /project = ([A-Z0-9_]+)/.exec(jql);
    if (pr) out = out.filter((i) => i.fields.project.key === pr[1]);
    for (const m of jql.matchAll(/(NOT )?parentEpic in \(([^)]*)\)/g)) out = out.filter((i) => (m[1] ? !enEpica(i, list(m[2])) : enEpica(i, list(m[2]))));
    return out.map((i) => this.enrich(i));
  }

  async getCreateMeta(project, type) {
    this.calls.push(["search", `createmeta ${project} ${type}`]);
    const t = (await this.getIssueTypes()).find((x) => x.id === type || x.name.toLowerCase() === String(type).toLowerCase());
    if (!t) throw new Error(`El proyecto ${project} no tiene el tipo de issue «${type}»`);
    const soporte = t.id === "10003";
    return {
      issueTypeId: t.id, issueType: t.name, subtask: t.subtask,
      fields: [
        { fieldId: "summary", name: "Resumen", required: true },
        { fieldId: "issuetype", name: "Tipo", required: true },
        { fieldId: "project", name: "Proyecto", required: true },
        { fieldId: "reporter", name: "Informador", required: true, hasDefaultValue: true },
        { fieldId: "description", name: "Descripción", required: false },
        { fieldId: "labels", name: "Etiquetas", required: false },
        { fieldId: "parent", name: "Principal", required: false },
        { fieldId: "priority", name: "Prioridad", required: false, allowedValues: [{ id: "1", name: "1-Must have" }, { id: "2", name: "2-Should have" }] },
        { fieldId: "customfield_300", name: "Área", required: soporte, schema: { type: "option", custom: "com.atlassian.jira.plugin.system.customfieldtypes:select" }, allowedValues: [{ id: "1", value: "Ventas" }, { id: "2", value: "Vida" }] },
      ],
    };
  }

  async getEditMeta(key) {
    const m = await super.getEditMeta(key);
    return { fields: { summary: { name: "Resumen" }, ...m.fields } };
  }

  async getBoardConfiguration(id) {
    return { id, filter: { id: String(5000 + id) } };
  }
}

test("ámbito → JQL: épicas, etiquetas, áreas, hitos, consulta y lo sin clasificar de un grupo", () => {
  assert.equal(jqlDeAmbito({ contenedor: "core", por: "todo" }), "project = CORE");
  assert.equal(jqlDeAmbito({ contenedor: "CORE", por: "epicas", valores: ["core-1", "CORE-2"] }), "project = CORE AND parentEpic in (CORE-1, CORE-2)");
  assert.equal(jqlDeAmbito({ contenedor: "CORE", por: "etiquetas", valores: ["fase 2", 'a"b'] }), 'project = CORE AND labels in ("fase 2", "a\\"b")');
  assert.equal(jqlDeAmbito({ contenedor: "CORE", por: "area", valores: ["Pagos"] }), 'project = CORE AND component in ("Pagos")');
  assert.equal(jqlDeAmbito({ contenedor: "CORE", por: "hito", valores: ["R1"] }), 'project = CORE AND fixVersion in ("R1")');
  assert.equal(jqlDeAmbito({ contenedor: "CORE", por: "tablero", valores: ["7"] }, { 7: "5007" }), "project = CORE AND filter = 5007");
  assert.equal(jqlDeAmbito({ por: "consulta", consulta: "project = X AND labels = a ORDER BY rank" }), "(project = X AND labels = a)");
  assert.equal(
    jqlDeAmbito({ contenedor: "CORE", por: "todo", excluir: [{ por: "epicas", valores: ["CORE-1"] }, { por: "etiquetas", valores: ["web"] }] }),
    'project = CORE AND NOT parentEpic in (CORE-1) AND (labels is EMPTY OR labels not in ("web"))',
  );
  assert.throws(() => jqlDeAmbito({ contenedor: "CORE", por: "epicas", valores: ["no es clave"] }), /no es una clave/);
  assert.throws(() => jqlDeAmbito({ contenedor: "CORE OR 1=1", por: "todo" }), /no válido/);
  assert.throws(() => jqlDeAmbito({ contenedor: "CORE", por: "epicas", valores: [] }), /necesita valores/);
  assert.deepEqual(jqlDeFiltros({ texto: "pago", estado: "abiertos", tipo: "historia", tiposIds: ["10001", "10003"] }), ['text ~ "pago"', "statusCategory != Done", "issuetype in (10001, 10003)"]);
  assert.deepEqual(jqlDeFiltros({ tipo: "subtarea" }), ["issuetype in subTaskIssueTypes()"]);
  assert.deepEqual(jqlDeFiltros({ tipo: "Historia de Soporte" }), ['issuetype = "Historia de Soporte"']);
});

test("tipos y estados comunes desde Jira (inglés, español, jerarquía y cancelados)", () => {
  assert.equal(tipoComun({ name: "Épica", hierarchyLevel: 1 }), "epica");
  assert.equal(tipoComun({ name: "Epic" }), "epica");
  assert.equal(tipoComun({ name: "Historia de Soporte" }), "historia");
  assert.equal(tipoComun({ name: "Bug" }), "defecto");
  assert.equal(tipoComun({ name: "Defecto" }), "defecto");
  assert.equal(tipoComun({ name: "Task" }), "tarea");
  assert.equal(tipoComun({ name: "Gestión de Pruebas", subtask: true }), "subtarea");
  assert.equal(tipoComun({ name: "Spike" }), "otro");
  assert.equal(estadoComun({ name: "Por hacer", statusCategory: { key: "new" } }), "por-hacer");
  assert.equal(estadoComun({ name: "En curso", statusCategory: { key: "indeterminate" } }), "en-curso");
  assert.equal(estadoComun({ name: "Finalizada", statusCategory: { key: "done" } }), "hecho");
  assert.equal(estadoComun({ name: "Cancelado", statusCategory: { key: "done" } }), "cancelado");
  assert.equal(estadoComun({ name: "Won't Do", statusCategory: { key: "done" } }), "cancelado");
});

test("elemento común: responsable, padre, iteración activa y puntos", () => {
  const j = new MockTrabajo();
  const issue = j.enrich(j.issues.get("CORE-123"));
  const e = elementoDe(issue, { url: (k) => `https://jira.example/browse/${k}`, puntos: "customfield_10016", sprint: "customfield_10020" });
  assert.deepEqual(
    [e.clave, e.tipo, e.tipoNativo, e.estado, e.responsable, e.estimacion, e.iteracion, e.padre, e.etiquetas],
    ["CORE-123", "historia", "Historia", "en-curso", { id: "acc-ana", nombre: "Ana Pérez" }, 5, { id: "42", nombre: "Sprint 42" }, { clave: "CORE-100", titulo: "Épica de pagos: fase 1/2", tipo: "epica" }, ["pagos", "web"]],
  );
});

test("buscar: por épicas trae la épica, sus historias y subtareas; el «sin clasificar» lo excluye", async () => {
  const j = new MockTrabajo();
  const t = trabajo(j);
  const r = await t.buscar({ ambito: { contenedor: "CORE", por: "epicas", valores: ["CORE-100"] }, max: 20 });
  assert.match(r.consultaNativa, /^project = CORE AND parentEpic in \(CORE-100\) ORDER BY updated DESC$/);
  assert.deepEqual(r.elementos.map((e) => e.clave).sort(), ["CORE-100", "CORE-123", "CORE-124", "CORE-125", "CORE-130"]);
  const sc = await t.buscar({ ambito: { contenedor: "CORE", por: "todo", excluir: [{ por: "epicas", valores: ["CORE-100"] }] } });
  assert.deepEqual(sc.elementos.map((e) => e.clave), ["CORE-456"]);
  const hist = await t.buscar({ ambito: { contenedor: "CORE", por: "epicas", valores: ["CORE-100"] }, tipo: "historia" });
  assert.match(hist.consultaNativa, /issuetype in \(10001, 10003\)/);
  const tab = await t.buscar({ ambito: { contenedor: "CORE", por: "tablero", valores: ["CORE board"] } });
  assert.match(tab.consultaNativa, /filter = 5007/, "el tablero se resuelve por nombre a su filtro");
});

test("crear: tipo común al nativo «de libro», campos validados con createmeta, obligatorios y dryRun sin escribir", async () => {
  const j = new MockTrabajo();
  const t = trabajo(j);
  const sim = await t.crear({ contenedor: "CORE", tipo: "historia", titulo: "Alta", descripcion: "**Hola**", padre: "CORE-100", prioridad: "should", campos: { customfield_300: { id: "2" } }, dryRun: true });
  assert.equal(sim.simulacion, true);
  assert.equal(sim.tipoNativo, "Historia", "entre Historia e Historia de Soporte elige la de libro");
  assert.deepEqual(sim.envio.priority, { id: "2" });
  assert.equal(sim.envio.description, "**Hola**", "la simulación enseña el Markdown, no el ADF");
  assert.equal(sim.nombres.customfield_300, "Área");
  assert.deepEqual(j.writes(), [], "simular no escribe");
  await assert.rejects(t.crear({ contenedor: "CORE", tipo: "Historia de Soporte", titulo: "X", dryRun: true }), /Faltan campos obligatorios al crear Historia de Soporte en CORE: Área \(customfield_300\)/);
  await assert.rejects(t.crear({ contenedor: "CORE", tipo: "historia", titulo: "X", campos: { customfield_300: { id: "9" } } }), /no es una opción válida.*1 Ventas \| 2 Vida/);
  await assert.rejects(t.crear({ contenedor: "CORE", tipo: "historia", titulo: "X", campos: { customfield_999: "a" } }), /customfield_999 no se puede enviar al crear Historia/);
  await assert.rejects(t.crear({ contenedor: "CORE", tipo: "defecto", titulo: "X" }), /no tiene ningún tipo de defecto/);
  assert.deepEqual(j.writes(), [], "con errores no se llama a Jira");
  const r = await t.crear({ contenedor: "CORE", tipo: "Historia de Soporte", titulo: "Real", campos: { customfield_300: { id: "1" } } });
  assert.match(r.clave, /^CORE-\d+$/);
  const [, enviado] = j.writes().find((w) => w[0] === "create");
  assert.deepEqual([enviado.issuetype, enviado.customfield_300], [{ id: "10003" }, { id: "1" }]);
});

test("actualizar, comentar, estados, cambiar de estado, iteraciones y metadatos", async () => {
  const j = new MockTrabajo();
  const t = trabajo(j);
  const sim = await t.actualizar({ clave: "CORE-123", prioridad: "High", etiquetas: ["a"], dryRun: true });
  assert.deepEqual(sim.envio, { labels: ["a"], priority: { id: "1" } });
  assert.deepEqual(sim.cambiados, ["Etiquetas", "Prioridad"]);
  await assert.rejects(t.actualizar({ clave: "CORE-123", campos: { customfield_300: { id: "1" } } }), /no se puede enviar al editar CORE-123/);
  assert.deepEqual(j.writes(), []);
  assert.deepEqual((await t.actualizar({ clave: "CORE-123", titulo: "Nuevo" })).cambiados, ["Resumen"]);
  assert.equal((await t.comentar({ clave: "CORE-123", texto: "Hola" })).id, "2");
  const e = await t.estados({ clave: "CORE-123" });
  assert.deepEqual([e.estadoNativo, e.estado, e.transiciones.length], ["En curso", "en-curso", 2]);
  assert.equal((await t.cambiar_estado({ clave: "CORE-123", transicion: "Terminar" })).transicion, "Terminar");
  const it = await t.iteraciones({ contenedor: "CORE" });
  assert.deepEqual(it.iteraciones.map((s) => [s.nombre, s.estado]), [["Sprint 42", "activa"], ["Sprint 43", "futura"]]);
  const md = await t.metadatos({ contenedor: "CORE" });
  assert.deepEqual(md.tipos.map((x) => x.comun), ["epica", "historia", "historia", "subtarea"]);
  const area = md.campos.find((c) => c.id === "customfield_300");
  assert.deepEqual([area.escritura, area.enTipos["Historia de Soporte"], area.enTipos.Historia, area.opciones[0]], ["opcion-id", "obligatorio", "opcional", { id: "1", valor: "Ventas" }]);
  assert.deepEqual(md.prioridades.map((p) => p.id), ["1", "2"]);
  const d = await t.detalle({ clave: "CORE-123" });
  assert.match(d.elemento.descripcion, /\*\*cliente\*\*/);
  assert.deepEqual(d.comentarios[0], { autor: "Ana Pérez", fecha: "2026-11-01", texto: "Hola" });
  assert.deepEqual(d.hijos.map((h) => h.clave).sort(), ["CORE-124", "CORE-125"]);
});

test("erroresDeCampos acepta la opción por id, valor o nombre, también en listas", () => {
  const meta = new Map([["customfield_1", { name: "Canal", allowedValues: [{ id: "9", value: "Web" }] }]]);
  assert.deepEqual(erroresDeCampos({ customfield_1: { value: "Web" } }, meta, "x"), []);
  assert.deepEqual(erroresDeCampos({ customfield_1: [{ id: "9" }] }, meta, "x"), []);
  assert.equal(erroresDeCampos({ customfield_1: [{ id: "9" }, { id: "8" }] }, meta, "x").length, 1);
});
