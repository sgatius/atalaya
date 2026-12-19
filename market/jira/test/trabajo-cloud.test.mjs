// Contrato de gestión (jira_trabajo_*) sobre el JiraClient de verdad, contra un Jira Cloud falso en memoria con
// respuestas que imitan las reales (test/fixtures/jira-cloud.mjs). Sin red: nunca se llama a un Jira real.
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { JiraClient } from "../dist/jira-client.js";
import { trabajo, mensajeError } from "../dist/trabajo.js";
import { JiraCloudFalso, BASE } from "./fixtures/jira-cloud.mjs";

const fetchReal = globalThis.fetch;
let falso;
beforeEach(() => {
  falso = new JiraCloudFalso();
  globalThis.fetch = (u, o) => falso.fetch(u, o);
});
after(() => { globalThis.fetch = fetchReal; });

const nuevo = () => trabajo(new JiraClient({ jiraBaseUrl: BASE, sessionToken: "t", storyPointsField: "customfield_10016", acceptanceField: "" }));
const busquedas = () => falso.peticiones.filter((r) => r.ruta === "/rest/api/3/search/jql");
const rechazo = (re) => (e) => { assert.match(mensajeError(e), re); return true; };

test("sitio en español: tipos por su nombre original, createmeta paginado y opciones deshabilitadas fuera", async () => {
  const md = await nuevo().metadatos({ contenedor: "seg" });
  assert.deepEqual(md.tipos.map((t) => [t.nombre, t.comun]), [
    ["Épica", "epica"], ["Historia", "historia"], ["Tarea", "tarea"], ["Error", "defecto"],
    ["Historia de Soporte", "historia"], ["Subtarea", "subtarea"], ["Diseño", "subtarea"],
  ]);
  const producto = md.campos.find((c) => c.id === "customfield_10500");
  assert.deepEqual(producto.opciones.map((o) => o.valor), ["Autos", "Hogar"], "«Vida» está deshabilitada");
  assert.deepEqual([producto.enTipos["Épica"], producto.enTipos.Historia, producto.enTipos.Error, producto.escritura], ["obligatorio", "obligatorio", "opcional", "opcion-id"]);
  assert.equal(md.campos.find((c) => c.id === "customfield_10503").enTipos["Historia de Soporte"], "obligatorio");
  assert.deepEqual(md.prioridades.map((x) => x.valor), ["Muy alta", "Alta", "Media", "Baja"]);
  const paginas = falso.peticiones.filter((r) => r.ruta === "/rest/api/3/issue/createmeta/SEG/issuetypes/10001").map((r) => r.query.startAt);
  assert.deepEqual(paginas, ["0", "4", "8", "12", "16"], "createmeta se pide página a página hasta el total");
});

test("buscar con desdeMinutos: solo lo cambiado en ese tiempo, y lo dice", async () => {
  const t = nuevo();
  const reciente = falso.issues.find((i) => i.key === "SEG-12");
  const antes = reciente.fields.updated;
  reciente.fields.updated = new Date().toISOString();
  try {
    const r = await t.buscar({ ambito: { contenedor: "SEG", por: "epicas", valores: ["SEG-1"] }, completo: true, desdeMinutos: 15 });
    assert.deepEqual([r.incremental, r.elementos.map((e) => e.clave)], [true, ["SEG-12"]]);
    assert.match(r.consultaNativa, /AND updated >= "-15m" ORDER BY updated DESC$/);
  } finally {
    reciente.fields.updated = antes;
  }
});

test("buscar: modelo común con estados traducidos, fechas ISO, sprint activo, padre y paginación por token", async () => {
  const t = nuevo();
  const r = await t.buscar({ ambito: { contenedor: "SEG", por: "epicas", valores: ["SEG-1"] } });
  assert.deepEqual(r.elementos.map((e) => [e.clave, e.tipo, e.estado]), [
    ["SEG-1", "epica", "por-hacer"], ["SEG-12", "historia", "en-curso"], ["SEG-13", "subtarea", "hecho"], ["SEG-14", "historia", "cancelado"],
  ]);
  const h = r.elementos[1];
  assert.deepEqual(
    [h.estadoNativo, h.creado, h.actualizado, h.iteracion, h.estimacion, h.padre, h.responsable, h.prioridad, h.etiquetas, h.url],
    ["En curso", "2026-11-03T10:15:30.123+01:00", "2026-12-01T16:40:02.517+01:00", { id: "38", nombre: "SEG Sprint 38" }, 5,
      { clave: "SEG-1", titulo: "Renovación online de pólizas", tipo: "epica" }, { id: "712020:a1", nombre: "Ana Pérez" }, "Alta", ["web", "pagos"], `${BASE}/browse/SEG-12`],
  );
  assert.equal(r.elementos[2].resuelto, "2026-11-20T12:00:00.000+01:00", "resolutiondate se pide y se normaliza");
  assert.ok(busquedas().length >= 2, "Jira Cloud pagina con nextPageToken");
  assert.equal(busquedas()[1].query.nextPageToken, "2");
  assert.match(busquedas()[0].query.fields, /resolutiondate/);
  assert.match(busquedas()[0].query.fields, /customfield_10020/, "el campo Sprint se descubre en /field");
  assert.equal(r.truncado, false);

  const abiertos = await t.buscar({ ambito: { contenedor: "SEG", por: "epicas", valores: ["SEG-1"] }, estado: "abiertos" });
  assert.deepEqual(abiertos.elementos.map((e) => e.clave), ["SEG-1", "SEG-12"]);
  const cancelados = await t.buscar({ ambito: { contenedor: "SEG", por: "epicas", valores: ["SEG-1"] }, estado: "cancelado" });
  assert.deepEqual(cancelados.elementos.map((e) => e.clave), ["SEG-14"], "hecho y cancelado comparten categoría: se separan por el nombre");
  const defectos = await t.buscar({ ambito: { contenedor: "SEG", por: "todo" }, tipo: "defecto" });
  assert.deepEqual(defectos.elementos.map((e) => [e.clave, e.tipoNativo]), [["SEG-20", "Error"]]);
  assert.match(defectos.consultaNativa, /issuetype in \(10004\)/);
  const sin = await t.buscar({ ambito: { contenedor: "SEG", por: "todo", excluir: [{ por: "epicas", valores: ["SEG-1"] }] } });
  assert.deepEqual(sin.elementos.map((e) => e.clave), ["SEG-20", "SEG-21"]);
  const tablero = await t.buscar({ ambito: { contenedor: "SEG", por: "tablero", valores: ["Tablero SEG"] } });
  assert.match(tablero.consultaNativa, /filter = 10040/);
  assert.equal((await t.buscar({ ambito: { contenedor: "SEG", por: "todo" }, max: 2 })).truncado, true);
});

test("errores de Jira legibles: JQL mal escrita, proyecto que no existe", async () => {
  const t = nuevo();
  await assert.rejects(t.buscar({ ambito: { por: "consulta", consulta: "proyecto = SEG" } }), rechazo(/^Jira ha rechazado la petición \(400\): Field 'proyecto' does not exist/));
  await assert.rejects(t.metadatos({ contenedor: "NOEXISTE" }), rechazo(/\(404\): No existe el proyecto o no tienes permiso para verlo/));
});

test("detalle: Markdown, todos los comentarios aunque Jira incruste solo uno, e hijos", async () => {
  const d = await nuevo().detalle({ clave: "SEG-12" });
  assert.match(d.elemento.descripcion, /## Criterios de aceptación/);
  assert.match(d.elemento.descripcion, /- Visa y Mastercard/);
  assert.equal(d.comentarios.length, 3);
  assert.deepEqual(d.comentarios[0], { autor: "Ana Pérez", fecha: "2026-11-04T09:00:00.000+01:00", texto: "Comentario 1" });
  assert.deepEqual(d.hijos.map((x) => [x.clave, x.estado]), [["SEG-13", "hecho"]]);
});

test("crear: tipo de libro, obligatorios, padre de una subtarea, opción deshabilitada, responsable y prioridad", async () => {
  const t = nuevo();
  const sim = await t.crear({
    contenedor: "SEG", tipo: "historia", titulo: "Pago con Bizum", padre: "SEG-1", prioridad: "alta", responsable: "Ana",
    campos: { customfield_10500: { id: "10600" }, customfield_10501: [{ id: "10700" }, { id: "10701" }], customfield_10502: { id: "10800", child: { id: "10810" } } },
    dryRun: true,
  });
  assert.equal(sim.tipoNativo, "Historia", "entre Historia e Historia de Soporte, la de libro");
  assert.deepEqual([sim.envio.priority, sim.envio.assignee, sim.envio.parent], [{ id: "2" }, { accountId: "712020:a1" }, { key: "SEG-1" }]);
  assert.equal(sim.nombres.customfield_10501, "Canales");
  assert.deepEqual(falso.escrituras(), [], "simular no escribe");

  await assert.rejects(t.crear({ contenedor: "SEG", tipo: "historia", titulo: "X", dryRun: true }), /Faltan campos obligatorios al crear Historia en SEG: Producto \(customfield_10500\)/);
  await assert.rejects(t.crear({ contenedor: "SEG", tipo: "historia", titulo: "X", campos: { customfield_10500: { id: "10602" } }, dryRun: true }), /Producto \(customfield_10500\): «Vida» \(10602\) está deshabilitada en Jira/);
  await assert.rejects(t.crear({ contenedor: "SEG", tipo: "subtarea", titulo: "X", dryRun: true }), /Falta el padre: una subtarea tiene que colgar de otro/);
  await assert.rejects(t.crear({ contenedor: "SEG", tipo: "Historia de Soporte", titulo: "X", dryRun: true }), /Referencia \(customfield_10503\)/);
  await assert.rejects(t.crear({ contenedor: "SEG", tipo: "epica", titulo: "X", campos: { customfield_10500: { id: "10600" }, customfield_10503: "R-1" }, dryRun: true }), /customfield_10503 no se puede enviar al crear Épica en SEG/);
  await assert.rejects(t.crear({ contenedor: "SEG", tipo: "historia", titulo: "X", responsable: "ez", campos: { customfield_10500: { id: "10600" } }, dryRun: true }), /encaja con varias personas: Ana Pérez, Luis Gómez/);
  assert.equal((await t.crear({ contenedor: "SEG", tipo: "defecto", titulo: "X", dryRun: true })).tipoNativo, "Error", "«Error» es el Bug traducido");
  assert.deepEqual(falso.escrituras(), [], "con errores tampoco se escribe");

  await assert.rejects(
    t.crear({ contenedor: "SEG", tipo: "historia", titulo: "x".repeat(300), campos: { customfield_10500: { id: "10600" } } }),
    /Jira ha rechazado la petición \(400\): Resumen \(summary\): El resumen debe tener menos de 255 caracteres/,
  );
  const r = await t.crear({ contenedor: "SEG", tipo: "historia", titulo: "Pago con Bizum", descripcion: "**Importante**", campos: { customfield_10500: { id: "10601" } } });
  assert.match(r.clave, /^SEG-\d+$/);
  const post = falso.escrituras().filter((w) => w.ruta === "/rest/api/3/issue").at(-1).cuerpo.fields;
  assert.deepEqual([post.issuetype, post.project, post.customfield_10500, post.description.type], [{ id: "10001" }, { key: "SEG" }, { id: "10601" }, "doc"]);
});

test("actualizar: solo lo que deja la pantalla de edición, opción deshabilitada, y simulación antes", async () => {
  const t = nuevo();
  await assert.rejects(t.actualizar({ clave: "SEG-12", campos: { customfield_10503: "R-1" }, dryRun: true }), /customfield_10503 no se puede enviar al editar SEG-12/);
  await assert.rejects(t.actualizar({ clave: "SEG-12", campos: { customfield_10500: { id: "10602" } }, dryRun: true }), /está deshabilitada/);
  const sim = await t.actualizar({ clave: "SEG-12", prioridad: "muy", etiquetas: ["web"], dryRun: true });
  assert.deepEqual(sim.envio, { labels: ["web"], priority: { id: "1" } });
  assert.deepEqual(falso.escrituras(), []);
  const r = await t.actualizar({ clave: "SEG-12", titulo: "Pago con tarjeta (v2)", campos: { customfield_10500: { id: "10601" } } });
  assert.deepEqual(r.cambiados, ["Producto", "Resumen"]);
  assert.deepEqual(falso.escrituras().at(-1).cuerpo, { fields: { customfield_10500: { id: "10601" }, summary: "Pago con tarjeta (v2)" } });
});

test("estados: transiciones con su estado común y lo que piden; una que pide Resolución no se intenta", async () => {
  const t = nuevo();
  const e = await t.estados({ clave: "SEG-12" });
  assert.deepEqual([e.estadoNativo, e.estado], ["En curso", "en-curso"]);
  assert.deepEqual(e.transiciones.map((x) => [x.nombre, x.destino, x.estadoDestino, x.requiere ?? null]), [
    ["Enviar a revisión", "En revisión", "en-curso", null],
    ["Finalizar", "Finalizada", "hecho", ["Resolución"]],
    ["Descartar", "Descartada", "cancelado", null],
  ]);
  await assert.rejects(t.cambiar_estado({ clave: "SEG-12", transicion: "finalizada" }), /«Finalizar» de SEG-12 pide Resolución.*No se ha cambiado nada/);
  assert.deepEqual(falso.escrituras(), []);
  const r = await t.cambiar_estado({ clave: "SEG-12", transicion: "Enviar a revisión" });
  assert.deepEqual([r.estadoNativo, r.estado], ["En revisión", "en-curso"]);
  assert.deepEqual(falso.escrituras().map((w) => [w.metodo, w.ruta, w.cuerpo.transition.id]), [["POST", "/rest/api/3/issue/SEG-12/transitions", "21"]]);
});

test("comentar e iteraciones: fechas ISO, sprints paginados, cerrados recientes y el kanban sin sprints", async () => {
  const t = nuevo();
  const c = await t.comentar({ clave: "SEG-12", texto: "Revisado **hoy**" });
  assert.deepEqual([c.id, c.fecha], ["10099", "2026-12-06T10:00:00.000+01:00"]);
  assert.equal(falso.escrituras().at(-1).cuerpo.body.type, "doc", "el Markdown va como ADF");
  const it = await t.iteraciones({ contenedor: "SEG" });
  assert.deepEqual(it.tableros.map((b) => b.nombre), ["Tablero SEG"], "sin tablero: solo los scrum");
  assert.deepEqual(it.iteraciones.map((s) => [s.nombre, s.estado]), [
    ["SEG Sprint 38", "activa"], ["SEG Sprint 39", "futura"],
    ["SEG Sprint 37", "cerrada"], ["SEG Sprint 36", "cerrada"], ["SEG Sprint 35", "cerrada"], ["SEG Sprint 34", "cerrada"], ["SEG Sprint 33", "cerrada"],
  ]);
  assert.ok(falso.peticiones.filter((r) => r.ruta === "/rest/agile/1.0/board/7/sprint" && r.query.state === "closed").length >= 3, "los sprints cerrados se paginan");
  assert.deepEqual((await t.iteraciones({ contenedor: "SEG", tablero: "Soporte SEG" })).iteraciones, [], "un kanban no tiene sprints");
});

test("sesión: válida y con la URL del sitio", async () => {
  assert.deepEqual(await nuevo().sesion(), { valida: true, url: BASE, mensaje: "Sesión de Jira válida" });
});

test("contenedores: la lista de proyectos que ve el usuario", async () => {
  const original = falso.fetch.bind(falso);
  globalThis.fetch = (u, o) => (new URL(String(u)).pathname === "/rest/api/3/project/search"
    ? Promise.resolve(new Response(JSON.stringify({ values: [{ id: "1", key: "SEG", name: "Seguros" }], isLast: true })))
    : original(u, o));
  assert.deepEqual(await nuevo().contenedores(), { contenedores: [{ clave: "SEG", nombre: "Seguros" }] });
});

test("valores para acotar: épicas, etiquetas, áreas, hitos y tableros, con y sin espacio", async () => {
  const original = falso.fetch.bind(falso);
  const json = (b) => Promise.resolve(new Response(JSON.stringify(b)));
  const jqls = [];
  globalThis.fetch = (u, o) => {
    const url = new URL(String(u));
    if (url.pathname === "/rest/api/3/label") return json({ values: ["pagos", "web"], isLast: true });
    if (url.pathname === "/rest/api/3/project/SEG/components") return json([{ name: "Pagos" }, { name: "Pólizas" }]);
    if (url.pathname === "/rest/api/3/component") return json({ values: [{ name: "Pagos" }, { name: "Pagos" }] });
    if (url.pathname === "/rest/api/3/project/SEG/versions") return json([{ name: "R0", released: true }, { name: "R1" }, { name: "Vieja", archived: true }]);
    if (url.pathname === "/rest/api/3/search/jql") {
      const jql = url.searchParams.get("jql");
      jqls.push(jql);
      if (/issuetype = Epic/.test(jql)) return json({ issues: [{ key: "SEG-1", fields: { summary: "Renovación" } }] });
      return json({ issues: [{ key: "SEG-12", fields: { labels: ["web", "pagos"] } }, { key: "SEG-20", fields: { labels: ["pagos"] } }] });
    }
    return original(u, o);
  };
  const t = nuevo();
  assert.deepEqual((await t.valores({ por: "epicas", contenedor: "SEG", texto: "reno" })).valores, [{ valor: "SEG-1", nombre: "Renovación", contenedor: "SEG" }]);
  assert.equal(jqls.at(-1), 'project = SEG AND issuetype = Epic AND summary ~ "reno*" ORDER BY updated DESC');
  await t.valores({ por: "epicas" });
  assert.equal(jqls.at(-1), "issuetype = Epic ORDER BY updated DESC", "sin espacio: todas");
  const nombres = async (a) => (await t.valores(a)).valores.map((v) => v.valor);
  assert.deepEqual(await nombres({ por: "etiquetas", contenedor: "SEG" }), ["pagos", "web"]);
  assert.deepEqual(await nombres({ por: "etiquetas", texto: "WE" }), ["web"]);
  assert.deepEqual(await nombres({ por: "area", contenedor: "SEG", texto: "poli" }), ["Pólizas"]);
  assert.deepEqual(await nombres({ por: "area" }), ["Pagos"]);
  assert.deepEqual(await nombres({ por: "hito", contenedor: "SEG" }), ["R1", "R0"]);
  assert.match((await t.valores({ por: "hito" })).aviso, /espacio/);
  assert.deepEqual(await nombres({ por: "tablero", contenedor: "SEG" }), ["Tablero SEG", "Soporte SEG"]);
});

test("story points: se detectan por el nombre del campo aunque no sea el configurado", async () => {
  const original = falso.fetch.bind(falso);
  falso.issues.find((i) => i.key === "SEG-12").fields.customfield_10016 = null;
  falso.issues.find((i) => i.key === "SEG-12").fields.customfield_10028 = 8;
  globalThis.fetch = (u, o) => (new URL(String(u)).pathname === "/rest/api/3/field"
    ? Promise.resolve(new Response(JSON.stringify([{ id: "customfield_10028", name: "Story Points", schema: { type: "number" } }, { id: "customfield_9", name: "Story Points", schema: { type: "string" } }])))
    : original(u, o));
  const r = await nuevo().buscar({ ambito: { contenedor: "SEG", por: "epicas", valores: ["SEG-1"] } });
  assert.equal(r.elementos.find((e) => e.clave === "SEG-12").estimacion, 8);
  assert.match(busquedas()[0].query.fields, /customfield_10016,customfield_10028/);
});

test("sesión: caducada y sin conexión no son lo mismo", async () => {
  const original = falso.fetch.bind(falso);
  globalThis.fetch = (u, o) => (new URL(String(u)).pathname === "/rest/api/3/myself" ? Promise.resolve(new Response("", { status: 401 })) : original(u, o));
  const caducada = await nuevo().sesion();
  assert.deepEqual([caducada.valida, caducada.sinConexion], [false, undefined]);
  globalThis.fetch = () => Promise.reject(new TypeError("fetch failed"));
  const sin = await nuevo().sesion();
  assert.deepEqual([sin.valida, sin.sinConexion], [false, true]);
  assert.match(sin.mensaje, /No se puede conectar/);
});
