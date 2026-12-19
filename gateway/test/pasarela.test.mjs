// Prueba de la pasarela MCP con un plugin de prueba en una raíz temporal (no toca la carpeta real ni la red).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { ToolListChangedNotificationSchema } from "@modelcontextprotocol/sdk/types.js";
import { crearPasarela } from "../index.mjs";
import * as cartera from "../../tools/cartera.mjs";
import * as eventos from "../../tools/eventos.mjs";
import * as conexiones from "../../tools/conexiones.mjs";

const require = createRequire(import.meta.url);
const sdk = (p) => pathToFileURL(require.resolve(`@modelcontextprotocol/sdk/${p}`)).href;

function raizTemporal() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "atalaya-test-"));
  const dir = path.join(root, "plugins", "demo");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "atalaya-plugin.json"), JSON.stringify({
    manifestVersion: 1, id: "demo", name: "Demo", version: "1.0.0", description: "Plugin de prueba", author: { name: "test" },
    mcp: { command: "node", args: ["${pluginDir}/server.mjs"] },
    config: [{ key: "SALUDO", type: "string", default: "hola" }], env: { DEMO_SALUDO: "SALUDO" },
    tools: [{ name: "demo_eco", description: "eco" }],
  }));
  fs.writeFileSync(path.join(dir, "server.mjs"), `
import { Server } from ${JSON.stringify(sdk("server/index.js"))};
import { StdioServerTransport } from ${JSON.stringify(sdk("server/stdio.js"))};
import { ListToolsRequestSchema, CallToolRequestSchema } from ${JSON.stringify(sdk("types.js"))};
const s = new Server({ name: "demo", version: "1.0.0" }, { capabilities: { tools: {} }, instructions: "Usa demo_eco para repetir texto." });
s.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: [{ name: "demo_eco", description: "Repite el texto", inputSchema: { type: "object", properties: { texto: { type: "string" } } } }] }));
s.setRequestHandler(CallToolRequestSchema, async (r) => ({ content: [{ type: "text", text: process.env.DEMO_SALUDO + " " + r.params.arguments.texto }] }));
await s.connect(new StdioServerTransport());
`);
  fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({ enabled: true, values: {} }));
  cartera.crearEjemplo(root);
  return root;
}

/**
 * Adaptador de un sistema de gestión inventado («demo»), con el contrato v1: cada herramienta devuelve en JSON lo que
 * ha recibido, para comprobar qué le manda pm-core. Así se prueba que el núcleo no depende de Jira.
 */
function conAdaptador(root) {
  const dir = path.join(root, "plugins", "gestor");
  fs.mkdirSync(dir, { recursive: true });
  const acciones = ["sesion", "buscar", "detalle", "crear", "actualizar", "comentar", "estados", "cambiar_estado", "iteraciones", "metadatos", "contenedores"];
  fs.writeFileSync(path.join(dir, "atalaya-plugin.json"), JSON.stringify({
    manifestVersion: 1, id: "gestor", name: "Gestor demo", version: "1.0.0", description: "Adaptador de prueba", author: { name: "test" },
    mcp: { command: "node", args: ["${pluginDir}/server.mjs"] },
    gestion: { contrato: 1, sistema: "demo", nombre: "Demo", contenedor: "espacio", ambitoPor: ["todo", "epicas", "consulta"] },
    tools: [...acciones.map((a) => ({ name: `gestor_trabajo_${a}`, description: a })), { name: "gestor_propia", description: "propia" }],
  }));
  fs.writeFileSync(path.join(dir, "server.mjs"), `
import { Server } from ${JSON.stringify(sdk("server/index.js"))};
import { StdioServerTransport } from ${JSON.stringify(sdk("server/stdio.js"))};
import { ListToolsRequestSchema, CallToolRequestSchema } from ${JSON.stringify(sdk("types.js"))};
const acciones = ${JSON.stringify(acciones)};
const s = new Server({ name: "gestor", version: "1.0.0" }, { capabilities: { tools: {} } });
s.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: [...acciones.map((a) => ({ name: "gestor_trabajo_" + a, description: a, inputSchema: { type: "object" } })), { name: "gestor_propia", description: "propia", inputSchema: { type: "object" } }] }));
s.setRequestHandler(CallToolRequestSchema, async (r) => {
  const accion = r.params.name.replace("gestor_trabajo_", "");
  const a = r.params.arguments || {};
  const out = accion === "estados" ? { estadoNativo: "Abierta", estado: "por-hacer", transiciones: [{ id: "31", nombre: "Terminar", destino: "Hecha" }] }
    : accion === "sesion" ? { valida: true, url: "https://otro.example", mensaje: "ok" }
    : { accion, recibido: a };
  return { content: [{ type: "text", text: JSON.stringify(out) }] };
});
await s.connect(new StdioServerTransport());
`);
  fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({ enabled: true, values: {} }));
  conexiones.guardar(root, "demo-1", { sistema: "demo", nombre: "Demo del cliente", url: "https://demo.example" });
  cartera.actualizarNodo(root, "alfa-norte", { trabajo: { valores: "ALFA-12" } });
  cartera.actualizarNodo(root, "alfa-sur", { trabajo: { valores: "ALFA-40" } });
  return root;
}

const texto = (r) => r.content.map((c) => c.text).join("\n");

test("la pasarela expone pm-core y los plugins activos, registra eventos y reacciona al desactivar", async () => {
  const root = raizTemporal();
  const pasarela = crearPasarela({ root });
  const [cliT, srvT] = InMemoryTransport.createLinkedPair();
  await pasarela.iniciar(srvT);
  const client = new Client({ name: "test", version: "1.0.0" });
  let cambios = 0;
  client.setNotificationHandler(ToolListChangedNotificationSchema, () => { cambios++; });
  await client.connect(cliT);
  try {
    assert.match(client.getInstructions(), /Plugins activos: Demo/);
    assert.match(client.getInstructions(), /Usa demo_eco/);
    const nombres = (await client.listTools()).tools.map((t) => t.name);
    for (const n of ["pm_cartera", "pm_nodo", "pm_contexto", "pm_actividad", "demo_eco"]) assert.ok(nombres.includes(n), `falta ${n}`);

    assert.equal(texto(await client.callTool({ name: "demo_eco", arguments: { texto: "mundo" } })), "hola mundo");

    const ficha = texto(await client.callTool({ name: "pm_nodo", arguments: { nodo: "Nor" } }));
    assert.match(ficha, /Proyecto NORTE/);
    assert.match(ficha, /"contenedor": "ALFA"/);
    assert.match(ficha, /"incompleto": "Falta la conexión/, "sin conexiones, el ámbito dice qué falta");
    const ambiguo = await client.callTool({ name: "pm_nodo", arguments: { nodo: "r" } });
    assert.equal(ambiguo.isError, true);

    const evs = eventos.leer(root, { fuente: "pasarela" });
    assert.ok(evs.some((e) => e.tool === "demo_eco" && e.ok && e.plugin === "demo"));
    assert.ok(evs.some((e) => e.tool === "pm_nodo" && e.args.nodo === "Nor"));

    fs.writeFileSync(path.join(root, "plugins", "demo", "config.json"), JSON.stringify({ enabled: false, values: {} }));
    await pasarela.reconciliar();
    await new Promise((r) => setTimeout(r, 50));
    assert.ok(cambios >= 1, "debe avisar con tools/list_changed");
    assert.ok(!(await client.listTools()).tools.some((t) => t.name === "demo_eco"));
    const sinPlugin = await client.callTool({ name: "demo_eco", arguments: { texto: "x" } });
    assert.equal(sinPlugin.isError, true);
  } finally {
    await client.close();
    await pasarela.cerrar();
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test("capa común de trabajo: pm_trabajo_* va al adaptador del sistema del nodo, traduce campos y simula antes de escribir", async () => {
  const root = conAdaptador(raizTemporal());
  fs.mkdirSync(path.join(root, "config", "sistemas", "demo-1"), { recursive: true });
  fs.writeFileSync(path.join(root, "config", "sistemas", "demo-1", "ALFA.json"), JSON.stringify({ contenedor: "ALFA", campos: [
    { id: "cf_producto", nombre: "Producto", opciones: [{ id: "7", valor: "ALFA Autos", alias: ["autos"] }, { id: "8", valor: "ALFA Salud" }] },
  ], avisos: ["Aviso de prueba"] }));
  const pasarela = crearPasarela({ root });
  const [cliT, srvT] = InMemoryTransport.createLinkedPair();
  await pasarela.iniciar(srvT);
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(cliT);
  const llamar = async (name, args) => { const r = await client.callTool({ name, arguments: args }); return { r, t: texto(r), j: (() => { try { return JSON.parse(texto(r).slice(texto(r).indexOf("{"))); } catch { return null; } })() }; };
  try {
    const nombres = (await client.listTools()).tools.map((t) => t.name);
    assert.ok(nombres.includes("pm_trabajo_buscar") && nombres.includes("gestor_propia"));
    assert.ok(!nombres.some((n) => n.startsWith("gestor_trabajo_")), "las del contrato no se enseñan a Claude");
    assert.match(client.getInstructions(), /pm_trabajo_\*/);

    const ficha = (await llamar("pm_nodo", { nodo: "Nor" })).t;
    assert.match(ficha, /"sistema": "demo"/);
    assert.match(ficha, /"listo": true/);
    assert.match(ficha, /"catalogoCampos": "config\/sistemas\/demo-1\/ALFA.json"/);

    const b = await llamar("pm_trabajo_buscar", { nodo: "Nor", estado: "abiertos" });
    assert.match(b.t, /Trabajo de NORTE: Épicas ALFA-12 de ALFA \(Demo del cliente\)/);
    assert.deepEqual(b.j.recibido, { ambito: { contenedor: "ALFA", por: "epicas", valores: ["ALFA-12"] }, estado: "abiertos" });
    const grupo = await llamar("pm_trabajo_buscar", { nodo: "alfa" });
    const ps = Object.fromEntries(grupo.j.proyectos.map((p) => [p.proyecto, p]));
    assert.deepEqual(ps.NORTE.recibido.ambito, { contenedor: "ALFA", por: "epicas", valores: ["ALFA-12"] });
    assert.deepEqual(ps.SUR.recibido.ambito.valores, ["ALFA-40"]);
    assert.match(ps.ESTE.sinConsultar, /épicas/);
    const med = await llamar("pm_trabajo_buscar", { nodo: "independiente" });
    assert.equal(med.r.isError, true);
    assert.match(med.t, /no tiene completo su ámbito de trabajo: Falta asignar el espacio/);

    const sim = await llamar("pm_trabajo_crear", { nodo: "Nor", tipo: "historia", titulo: "Alta de pólizas", campos: { producto: "autos", "otro_nativo": "x" } });
    assert.match(sim.t, /SIMULACIÓN/);
    assert.match(sim.t, /Producto = ALFA Autos \(7\)/);
    assert.match(sim.t, /Sin catálogo, se envían tal cual: otro_nativo/);
    assert.match(sim.t, /Aviso de prueba/);
    assert.deepEqual(sim.j.recibido, { contenedor: "ALFA", tipo: "historia", titulo: "Alta de pólizas", campos: { cf_producto: { id: "7" }, otro_nativo: "x" }, dryRun: true });
    const antes = eventos.leer(root, { fuente: "pasarela" }).filter((e) => e.tool === "gestor_trabajo_crear").length;
    const mal = await llamar("pm_trabajo_crear", { nodo: "Nor", tipo: "historia", titulo: "X", campos: { Producto: "ALFA" } });
    assert.equal(mal.r.isError, true);
    assert.match(mal.t, /No se ha enviado nada.*ambiguo/);
    assert.equal(eventos.leer(root, { fuente: "pasarela" }).filter((e) => e.tool === "gestor_trabajo_crear").length, antes, "con un campo mal no se llama al sistema");
    const real = await llamar("pm_trabajo_crear", { nodo: "Nor", tipo: "historia", titulo: "Alta", confirmado: true });
    assert.equal(real.j.recibido.dryRun, false);

    const com = await llamar("pm_trabajo_comentar", { clave: "ALFA-1", texto: "Hola" });
    assert.match(com.t, /SIMULACIÓN/);
    assert.ok(!eventos.leer(root, { fuente: "pasarela" }).some((e) => e.tool === "gestor_trabajo_comentar"), "simular un comentario no llama al sistema");
    assert.equal((await llamar("pm_trabajo_comentar", { clave: "ALFA-1", texto: "Hola", confirmado: true })).j.recibido.texto, "Hola");
    assert.match((await llamar("pm_trabajo_cambiar_estado", { clave: "ALFA-1", transicion: "hecha" })).t, /SIMULACIÓN[\s\S]*"desde": "Abierta"/);
    const noVale = await llamar("pm_trabajo_cambiar_estado", { clave: "ALFA-1", transicion: "Cerrar" });
    assert.equal(noVale.r.isError, true);
    assert.match(noVale.t, /Terminar → Hecha/);
    assert.equal((await llamar("pm_trabajo_detalle", { clave: "ALFA-1" })).j.recibido.comentarios, true, "una sola conexión: no hace falta nodo");

    const con = await llamar("pm_conexiones", { comprobar: true });
    assert.match(con.t, /"plugin": "gestor"/);
    assert.match(con.t, /El plugin apunta a https:\/\/otro.example y la conexión a https:\/\/demo.example/);

    fs.writeFileSync(path.join(root, "plugins", "gestor", "config.json"), JSON.stringify({ enabled: false, values: {} }));
    await pasarela.reconciliar();
    const off = await llamar("pm_trabajo_buscar", { nodo: "Nor" });
    assert.equal(off.r.isError, true);
    assert.match(off.t, /Gestor demo \(Demo\) está desactivado/);
  } finally {
    await client.close();
    await pasarela.cerrar();
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test("los plugins solo arrancan al usarlos: las herramientas salen de la caché y un proceso caído se relanza", async () => {
  const root = raizTemporal();
  const abrir = async () => {
    const pasarela = crearPasarela({ root });
    const [cliT, srvT] = InMemoryTransport.createLinkedPair();
    await pasarela.iniciar(srvT);
    const client = new Client({ name: "test", version: "1.0.0" });
    await client.connect(cliT);
    return { pasarela, client, cerrar: async () => { await client.close(); await pasarela.cerrar(); } };
  };
  const eco = async (c) => texto(await c.callTool({ name: "demo_eco", arguments: { texto: "ya" } }));
  try {
    await (await abrir()).cerrar(); // primera vez: arranca y guarda sus herramientas
    const dos = await abrir();
    try {
      assert.deepEqual(dos.pasarela.enMarcha(), [], "con caché no arranca nada");
      assert.match(dos.client.getInstructions(), /Usa demo_eco/);
      assert.ok((await dos.client.listTools()).tools.some((t) => t.name === "demo_eco"));
      assert.deepEqual(await Promise.all([eco(dos.client), eco(dos.client)]), ["hola ya", "hola ya"]);
      assert.deepEqual(dos.pasarela.enMarcha(), ["demo"]);
      fs.writeFileSync(path.join(root, "plugins", "demo", "config.json"), JSON.stringify({ enabled: true, values: { SALUDO: "adios" } }));
      await dos.pasarela.reconciliar();
      assert.equal(await eco(dos.client), "adios ya", "al reconfigurar se relee");
    } finally { await dos.cerrar(); }
  } finally {
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test("espejo incremental: entre completas pide solo lo cambiado y lo une a la foto", async () => {
  const root = conAdaptador(raizTemporal());
  const espejo = await import("../../tools/espejo.mjs");
  const el = (clave, estado = "por-hacer") => ({ clave, titulo: clave, estado, estadoNativo: estado, responsable: null });
  const pedidos = [];
  let respuesta = { elementos: [el("XY-1"), el("XY-2")] };
  const llamar = async (_r, _p, h, args) => { if (h.endsWith("sesion")) return { valida: true }; pedidos.push(args.desdeMinutos ?? null); return respuesta; };
  const id = "alfa-norte";
  let t = Date.parse("2026-03-02T08:00:00Z");
  const sincronizar = (o) => espejo.sincronizar(root, id, { llamar, ahora: () => new Date(t), ...o });
  const claves = () => espejo.leer(root, cartera.cargar(root).nodos.get(id)).elementos.map((x) => x.clave);
  await sincronizar();
  t += 30 * 60000;
  respuesta = { elementos: [el("XY-2", "hecho"), el("XY-3")], incremental: true };
  let e = await sincronizar();
  assert.deepEqual(pedidos, [null, 40], "30 minutos más el margen");
  assert.deepEqual([e.total, claves()], [3, ["XY-2", "XY-3", "XY-1"]]);
  assert.deepEqual(e.novedades.map((n) => n.clave), ["XY-2", "XY-3"]);
  t += 30 * 60000;
  respuesta = { elementos: [el("XY-1")] };
  e = await sincronizar({ completa: true });
  assert.deepEqual([pedidos.at(-1), claves()], [null, ["XY-1"]], "a mano es completa");
  t += 25 * 3600e3;
  await sincronizar();
  assert.equal(pedidos.at(-1), null, "pasado un día, completa");
});

test("índice y memoria: solo lo que existe; las notas se guardan por proyecto y se van con él a la papelera", async () => {
  const root = raizTemporal();
  const { crearPmCore } = await import("../pm-core.mjs");
  const pm = crearPmCore({ root });
  const indice = () => fs.readFileSync(path.join(root, "cartera", "INDICE.md"), "utf8");
  assert.match(indice(), /NORTE/);
  const ok = await pm.llamar("pm_memoria_guardar", { nodo: "nor", titulo: "Fecha de entrega", texto: "Se entrega en marzo" });
  assert.ok(!ok.isError, texto(ok));
  await pm.llamar("pm_memoria_guardar", { nodo: "nor", titulo: "Fecha de entrega", texto: "Confirmado por el cliente" });
  const m = texto(await pm.llamar("pm_memoria_leer", { nodo: "programa alfa", buscar: "marzo" }));
  assert.match(m, /NORTE[\s\S]*marzo[\s\S]*Confirmado/);
  assert.match(texto(await pm.llamar("pm_nodo", { nodo: "nor" })), /Fecha de entrega/);
  assert.equal((await pm.llamar("pm_memoria_guardar", { nodo: "nor", titulo: "", texto: "x" })).isError, true);
  cartera.eliminarNodo(root, "alfa-norte");
  assert.doesNotMatch(indice(), /NORTE/);
  assert.match(texto(await pm.llamar("pm_memoria_leer", { nodo: "programa alfa" })), /No hay notas/);
});

test("cambios documentales: CLI, petición, propuesta, aprobación en la API y herramientas para Claude", async () => {
  const root = raizTemporal();
  const cambios = await import("../../tools/cambios.mjs");
  const doc = await import("../../tools/cambios-doc.mjs");
  const { crearServidor } = await import("../../app/server/index.mjs");
  const { crearPmCore } = await import("../pm-core.mjs");
  const md = ".atalaya/jira/ALFA/ALFA-1.md";
  fs.mkdirSync(path.join(root, ".atalaya", "jira", "ALFA"), { recursive: true });
  fs.writeFileSync(path.join(root, md), "texto viejo\n");
  const port = 4800 + Math.floor(Math.random() * 100) + 20;
  const app = crearServidor({ root, port });
  await new Promise((r) => app.servidor.listen(port, "127.0.0.1", r));
  const http = async (method, ruta, body) => { const r = await fetch(`http://127.0.0.1:${port}${ruta}`, { method, headers: { "content-type": "application/json", "x-atalaya": "1" }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, j: await r.json() }; };
  try {
    const c = await http("POST", "/api/doc-changes", { issues: ["alfa-1"], prompt: "acorta la descripción" });
    assert.equal(c.status, 200, JSON.stringify(c.j));
    assert.match(c.j.prompt, /jira_propose/);
    doc.writeProposal(c.j.change, { key: "ALFA-1", file: md, proposed: "texto nuevo\n", summary: "más corto" }, root);
    assert.deepEqual((await http("GET", "/api/doc-changes/pending")).j, { "ALFA-1": c.j.change });
    const pm = crearPmCore({ root });
    assert.match(texto(await pm.llamar("pm_cambios", { id: c.j.change })), /acorta la descripción/);
    await pm.llamar("pm_cambio_estado", { id: c.j.change, estado: "review" });
    const v = (await http("GET", `/api/doc-changes/${c.j.change}`)).j;
    assert.deepEqual([v.state, v.proposals[0].current, v.proposals[0].proposed], ["review", "texto viejo\n", "texto nuevo\n"]);
    const ok = await http("POST", `/api/doc-changes/${c.j.change}/proposals/ALFA-1/approve`, {});
    assert.equal(ok.status, 200, JSON.stringify(ok.j));
    assert.equal(fs.readFileSync(path.join(root, md), "utf8"), "texto nuevo\n", "aprobar escribe en el espejo local");
    assert.equal(cambios.readChange(c.j.change, root).state, "delivered");
    assert.equal((await http("GET", "/api/doc-changes/CHG-nope")).status, 404);
    assert.equal(cambios.newChange({ id: "CHG-1", title: "x" }, root).state, "draft");
    fs.mkdirSync(path.join(root, "sources", "onedrive"), { recursive: true });
    fs.writeFileSync(path.join(root, "sources", "onedrive", "acta.md"), "Acta del comité");
    assert.match(texto(await pm.llamar("pm_documentos", {})), /sources\/onedrive\/acta.md/);
    assert.equal(texto(await pm.llamar("pm_documentos", { ruta: "sources/onedrive/acta.md" })), "Acta del comité");
    assert.equal((await pm.llamar("pm_documentos", { ruta: "../.env" })).isError, true);
  } finally {
    app.ui.stopAll();
    app.servidor.closeAllConnections?.();
    app.servidor.close();
  }
});

test("espejo por proyecto: apagado por defecto, foto, novedades, sin sesión no consulta y Claude lo lee", async () => {
  const root = conAdaptador(raizTemporal());
  const espejo = await import("../../tools/espejo.mjs");
  const { crearPmCore } = await import("../pm-core.mjs");
  assert.equal(espejo.ajustes(root).activo, false);
  assert.deepEqual(espejo.pendientes(root), [], "apagado no sincroniza nada");
  let valida = true;
  let elementos = [{ clave: "ALFA-1", titulo: "Alta", estado: "por-hacer", estadoNativo: "Por hacer", responsable: null, descripcion: "**hola**" }];
  const llamadas = [];
  const llamar = async (_r, _p, herramienta, args) => { llamadas.push([herramienta, args]); return herramienta.endsWith("sesion") ? { valida } : { elementos, truncado: false }; };
  const id = "alfa-norte";
  let e = await espejo.sincronizar(root, id, { llamar });
  assert.deepEqual([e.error, e.total, e.novedades], [null, 1, []]);
  assert.deepEqual(llamadas.at(-1)[1].ambito, { contenedor: "ALFA", por: "epicas", valores: ["ALFA-12"] });
  assert.equal(llamadas.at(-1)[1].completo, true);
  elementos = [{ ...elementos[0], estado: "en-curso", estadoNativo: "En curso" }, { clave: "ALFA-2", titulo: "Baja", estado: "por-hacer", estadoNativo: "Por hacer", responsable: null }];
  e = await espejo.sincronizar(root, id, { llamar });
  assert.deepEqual(e.novedades.map((n) => [n.clave, n.que]), [["ALFA-1", "Por hacer → En curso"], ["ALFA-2", "nuevo en el ámbito"]]);
  valida = false;
  llamadas.length = 0;
  e = await espejo.sincronizar(root, id, { llamar });
  assert.match(e.error, /No hay sesión/);
  assert.equal(llamadas.length, 1, "sin sesión no se busca nada");
  const t = texto(await crearPmCore({ root }).llamar("pm_espejo", { nodo: "programa alfa" }));
  assert.match(t, /"en-curso": 1/);
  assert.match(t, /sinFoto/);
  espejo.guardarAjustes(root, { activo: true, minutos: 15 });
  assert.deepEqual(espejo.pendientes(root, Date.now() + 16 * 60000), [], "la cartera de ejemplo no se sincroniza sola");
  const real = cartera.crearNodo(root, { tipo: "proyecto", nombre: "Real", trabajo: { contenedor: "ALFA", por: "todo" } });
  assert.deepEqual(espejo.pendientes(root), [real.id]);
  valida = true;
  await espejo.sincronizar(root, real.id, { llamar });
  assert.deepEqual(espejo.pendientes(root), [], "recién sincronizado");
  assert.deepEqual(espejo.pendientes(root, Date.now() + 16 * 60000), [real.id]);
});
