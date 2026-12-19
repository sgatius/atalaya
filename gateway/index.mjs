#!/usr/bin/env node
// Pasarela MCP de Atalaya (SPEC §7.1).
// Un único servidor MCP por stdio que Claude carga una sola vez:
//   - nivel 1: como extensión de Claude Desktop (.mcpb, ver extension/), que pasa ATALAYA_ROOT;
//   - nivel 2: desde .mcp.json en la pestaña Code abierta sobre la carpeta de Atalaya.
// Expone las herramientas de pm-core y las de los plugins ACTIVOS en la app (plugins/<id>), cada uno lanzado como
// proceso MCP hijo con solo sus claves (childEnv, como `atalaya plugin run`) la primera vez que se usa. Vigila la carpeta de plugins: al activar,
// desactivar o reconfigurar un plugin, arranca/para su proceso y avisa con tools/list_changed (sin reinicios).
// Cada llamada queda en el registro de eventos (.pm/eventos), que alimenta la vista Actividad de la app.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema, ToolListChangedNotificationSchema } from "@modelcontextprotocol/sdk/types.js";
import { ROOT } from "../tools/root.mjs";
import * as plugins from "../tools/plugins.mjs";
import * as eventos from "../tools/eventos.mjs";
import { crearPmCore } from "./pm-core.mjs";
import { prefijoDe, validarGestion } from "../tools/gestion.mjs";
import { asegurarApp, leerAjustes, pararAppPropia } from "../tools/app-auto.mjs";

const APP_MS = Number(process.env.ATALAYA_APP_MS) || 15000;

const VERSION = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;
const POLL_MS = Number(process.env.ATALAYA_POLL_MS) || 3000;
const CALL_TIMEOUT_MS = 10 * 60 * 1000;
const log = (...a) => process.stderr.write(`[atalaya] ${a.join(" ")}\n`);
const fallo = (t) => ({ isError: true, content: [{ type: "text", text: t }] });

const INSTRUCCIONES_BASE = `Atalaya: herramientas de gestión de proyectos para project managers.
- La cartera del PM es un árbol de grupos (programas o clientes) y proyectos. NO conoces sus nombres de antemano: antes de nombrar o enumerar proyectos (también al saludar o presentarte) llama a pm_cartera y usa solo lo que devuelva. Lo que está en la papelera no existe. No inventes nombres ni ofrezcas funciones para las que no tienes herramienta (hoy no hay semáforos automáticos).
- Cada grupo y proyecto tiene memoria: léela con pm_memoria_leer antes de hablar de él y, cuando salga un acuerdo, pendiente o dato a recordar, guárdalo con pm_memoria_guardar y dilo en una línea.
- Los riesgos, incidencias, supuestos, dependencias y decisiones van al registro RAID (pm_raid, pm_raid_guardar), no a la memoria.
- El trabajo de cada nodo está en un sistema de gestión (Jira, Azure DevOps, GitLab…), según su conexión (pm_conexiones). Usa las herramientas comunes pm_trabajo_* con el nodo: ya saben qué sistema, contenedor y ámbito (épicas, etiquetas, área…) le tocan. Las herramientas propias de cada sistema (p. ej. jira_*) quedan para lo que las comunes no cubren.
- Antes de hablar de un proyecto o grupo, resuélvelo con pm_nodo (acepta nombre o alias). Si el PM dice «este proyecto», usa pm_contexto.
- Para saber cómo va un proyecto mira primero su foto local con pm_espejo (di de cuándo es); consulta el sistema en vivo solo si hace falta algo más reciente o un detalle que no esté.
- Para «¿cómo va …?» usa pm_metricas (cifras ya calculadas); no cuentes elementos a mano.
- Si el PM te pasa notas de una reunión, guárdalas con pm_acta_guardar y propón acciones, decisiones y riesgos.
- Para un informe o un seguimiento parte de pm_informe y, si el PM quiere conservarlo, guárdalo con pm_informe_guardar.
- En un grupo, agrega los datos de sus hijos y explica de qué hijo sale cada problema.
- Campos personalizados (Producto, Equipo, Aplicación, País…): pásalos por su nombre en «campos» de pm_trabajo_crear o pm_trabajo_actualizar, que los traducen con el catálogo; consulta opciones con pm_campos. Si un valor no está o es ambiguo, pregunta al PM: nunca inventes un id.
- Las pm_trabajo_* que escriben SIMULAN si no llevan confirmado: true. Enseña la simulación al PM y confirma con él antes de repetirla con confirmado: true. Nunca modifiques el sistema de gestión, SharePoint ni ficheros del PM sin su confirmación explícita en esta conversación.
- Responde en español.`;

export function crearPasarela({ root = ROOT, registrar = (ev) => eventos.registrar(ev, root) } = {}) {
  // pm-core llama a las herramientas del contrato de gestión de los plugins (jira_trabajo_*…) a través de la pasarela
  const pm = crearPmCore({ root, llamarHerramienta: (nombre, args) => llamar(nombre, args) });
  const hijos = new Map(); // id → { id, firma, client (null si no está arrancado), tools, instrucciones, nombre, prefijoGestion }
  const fallidos = new Map(); // id → firma con la que falló (no se reintenta hasta que cambie)
  let herramientas = new Map(); // nombre → { owner, def, oculta }
  let servidor = null;
  let reconciliando = null;
  let temporizador = null;
  let temporizadorApp = null;

  const mtime = (f) => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } };
  const firmaDe = (p) => {
    const dir = plugins.pluginDir(p.id, root);
    return [p.version, mtime(path.join(dir, "config.json")), mtime(path.join(dir, plugins.MANIFEST)), mtime(path.join(dir, "dist", "index.js")), mtime(path.join(root, ".env"))].join("|");
  };

  function recalcular() {
    const nuevo = new Map();
    for (const def of pm.herramientas) nuevo.set(def.name, { owner: "pm-core", def });
    for (const [id, h] of [...hijos].sort(([a], [b]) => a.localeCompare(b))) {
      for (const def of h.tools) {
        if (nuevo.has(def.name)) { log(`herramienta duplicada ${def.name} en ${id}: se usa la de ${nuevo.get(def.name).owner}`); continue; }
        // Las del contrato de gestión (<prefijo><acción>) no se enseñan a Claude: las usa pm-core desde pm_trabajo_*
        nuevo.set(def.name, { owner: id, def, oculta: !!h.prefijoGestion && def.name.startsWith(h.prefijoGestion) });
      }
    }
    const visibles = (m) => [...m].filter(([, x]) => !x.oculta).map(([n]) => n).sort().join(",");
    const antes = visibles(herramientas);
    herramientas = nuevo;
    if (servidor && antes !== visibles(nuevo)) servidor.sendToolListChanged().catch(() => {});
  }

  // Cada plugin es un proceso de Node (~60 MB). Sus herramientas e instrucciones se guardan en disco con la firma del
  // plugin, así que solo se arranca cuando se llama a una de sus herramientas (o la primera vez que se ve esa firma).
  const cacheDe = (id) => path.join(root, ".pm", "herramientas", `${id}.json`);
  function guardarCache(h) {
    try {
      const f = cacheDe(h.id);
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(`${f}.${process.pid}`, JSON.stringify({ firma: h.firma, tools: h.tools, instrucciones: h.instrucciones }));
      fs.renameSync(`${f}.${process.pid}`, f);
    } catch (e) { log(`no se pueden guardar las herramientas de ${h.id}: ${e.message}`); }
  }

  async function conectar(h) {
    const { env, manifest } = plugins.childEnv(root, h.id);
    const { cmd, args, cwd } = plugins.commandOf(root, h.id, manifest);
    const transport = new StdioClientTransport({ command: cmd, args, cwd, env, stderr: "pipe" });
    transport.stderr?.on("data", (d) => log(`${h.id}: ${String(d).trim().slice(0, 500)}`));
    const client = new Client({ name: "atalaya-pasarela", version: VERSION });
    await client.connect(transport);
    h.instrucciones = client.getInstructions?.() || "";
    h.tools = (await client.listTools()).tools || [];
    client.setNotificationHandler(ToolListChangedNotificationSchema, async () => {
      try { h.tools = (await client.listTools()).tools || []; guardarCache(h); recalcular(); } catch {}
    });
    // Si el proceso se cae, sus herramientas se mantienen: la siguiente llamada lo vuelve a arrancar
    client.onclose = () => { if (h.client === client) { h.client = null; log(`el plugin ${h.id} se ha cerrado`); } };
    if (hijos.has(h.id) && hijos.get(h.id) !== h) { await client.close().catch(() => {}); throw new Error(`El plugin ${h.id} ha cambiado mientras arrancaba`); }
    h.client = client;
    guardarCache(h);
    log(`arrancado ${h.id} (${h.tools.length} herramientas)`);
    return client;
  }

  /** El proceso del plugin, arrancándolo si hace falta (una sola vez aunque lleguen varias llamadas a la vez). */
  function clienteDe(h) {
    if (h.client) return h.client;
    h.arrancando ||= conectar(h).then((c) => { recalcular(); return c; }).finally(() => { h.arrancando = null; });
    return h.arrancando;
  }

  async function registrarPlugin(p) {
    const manifest = plugins.childEnv(root, p.id).manifest;
    const prefijoGestion = manifest.gestion && !validarGestion(manifest).length ? prefijoDe(manifest) : null;
    const h = { id: p.id, firma: firmaDe(p), client: null, arrancando: null, tools: [], nombre: p.name, instrucciones: "", prefijoGestion };
    let cache = null;
    try { cache = JSON.parse(fs.readFileSync(cacheDe(p.id), "utf8")); } catch {}
    if (cache?.firma === h.firma && Array.isArray(cache.tools)) Object.assign(h, { tools: cache.tools, instrucciones: cache.instrucciones || "" });
    else await conectar(h);
    return h;
  }

  function reconciliar() {
    if (reconciliando) return reconciliando;
    reconciliando = (async () => {
      let activos = [];
      try { activos = plugins.activePlugins(root); } catch (e) { log(`no se pueden leer los plugins: ${e.message}`); return; }
      const deseados = new Map(activos.map((p) => [p.id, p]));
      let cambio = false;
      for (const [id, h] of [...hijos]) {
        const p = deseados.get(id);
        if (!p || firmaDe(p) !== h.firma) {
          hijos.delete(id);
          await h.client?.close().catch(() => {});
          cambio = true;
          log(`parado ${id}`);
        }
      }
      for (const [id, p] of deseados) {
        if (hijos.has(id) || fallidos.get(id) === firmaDe(p)) continue;
        try {
          hijos.set(id, await registrarPlugin(p));
          fallidos.delete(id);
          cambio = true;
        } catch (e) {
          fallidos.set(id, firmaDe(p));
          log(`no arranca ${id}: ${e.message}`);
          registrar({ fuente: "pasarela", tipo: "error", plugin: id, error: e.message });
        }
      }
      if (cambio) recalcular();
    })().finally(() => { reconciliando = null; });
    return reconciliando;
  }

  async function llamar(nombre, args = {}) {
    const t0 = Date.now();
    const h = herramientas.get(nombre);
    let res;
    let error;
    try {
      if (!h) res = fallo(`La herramienta ${nombre} no está disponible (¿se ha desactivado su plugin en Atalaya?)`);
      else if (h.owner === "pm-core") res = await pm.llamar(nombre, args);
      else {
        const hijo = hijos.get(h.owner);
        res = hijo
          ? await (await clienteDe(hijo)).callTool({ name: nombre, arguments: args }, undefined, { timeout: CALL_TIMEOUT_MS, resetTimeoutOnProgress: true })
          : fallo(`El plugin ${h.owner} no está en marcha`);
      }
    } catch (e) {
      error = e.message;
      res = fallo(e.message);
    }
    registrar({
      fuente: "pasarela", tipo: "tool", tool: nombre, plugin: h?.owner || null, args: eventos.resumir(args),
      ok: !res.isError, ms: Date.now() - t0, resultado: eventos.textoResultado(res, 300), ...(error ? { error } : {}),
    });
    return res;
  }

  function instrucciones() {
    const partes = [INSTRUCCIONES_BASE];
    if (hijos.size) {
      partes.push(`\nPlugins activos: ${[...hijos].map(([id, h]) => `${h.nombre || id} (${h.tools.length} herramientas)`).join(", ")}.`);
      for (const [id, h] of hijos) if (h.instrucciones) partes.push(`\n## ${h.nombre || id}\n${String(h.instrucciones).slice(0, 2000)}`);
    }
    return partes.join("\n");
  }

  function crearServidor() {
    const s = new Server({ name: "atalaya", version: VERSION }, { capabilities: { tools: { listChanged: true } }, instructions: instrucciones() });
    s.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: [...herramientas.values()].filter((x) => !x.oculta).map((x) => x.def) }));
    s.setRequestHandler(CallToolRequestSchema, async (req) => llamar(req.params.name, req.params.arguments || {}));
    return s;
  }

  async function iniciar(transport = new StdioServerTransport()) {
    recalcular();
    // Los plugins activos se arrancan antes de conectar para que las instrucciones los incluyan; si alguno tarda, se
    // conecta igual y llegará después con tools/list_changed.
    let espera;
    await Promise.race([reconciliar(), new Promise((r) => { espera = setTimeout(r, 15000); })]);
    clearTimeout(espera);
    servidor = crearServidor();
    servidor.onclose = () => cerrar();
    await servidor.connect(transport);
    temporizador = setInterval(() => reconciliar().catch(() => {}), POLL_MS);
    // lanzador: extension (.mcpb), config (claude_desktop_config.json), code (.mcp.json de la pestaña Code) o directo
    const lanzador = process.env.ATALAYA_LANZADOR || "directo";
    const nVisibles = [...herramientas.values()].filter((x) => !x.oculta).length;
    registrar({ fuente: "pasarela", tipo: "inicio", lanzador, version: VERSION, plugins: [...hijos.keys()], herramientas: nVisibles });
    log(`lista: ${nVisibles} herramientas; plugins: ${[...hijos.keys()].join(", ") || "ninguno"}; raíz ${root}`);
    // La web arranca sola cuando Claude carga Atalaya (no al lanzar la pasarela a mano ni en las pruebas) y se vigila
    // mientras esta pasarela viva.
    if (lanzador !== "directo" && process.env.ATALAYA_SIN_APP !== "1") {
      const vigilar = () => { if (leerAjustes(root).arrancarAppConClaude) asegurarApp(root).then((r) => { if (r.estado !== "viva") log(`web: ${r.estado} (${r.url})`); }).catch(() => {}); };
      vigilar();
      temporizadorApp = setInterval(vigilar, APP_MS);
    }
  }

  // Idempotente: al cerrarse la conexión con Claude se llama sola, y quien la cerró puede llamarla otra vez; las dos
  // esperan a que los procesos de los plugins hayan terminado.
  let cerrando = null;
  function cerrar() {
    cerrando ||= (async () => {
      clearInterval(temporizador);
      clearInterval(temporizadorApp);
      pararAppPropia();
      await Promise.all([...hijos.values()].map(async (h) => { await h.arrancando?.catch(() => {}); await h.client?.close().catch(() => {}); }));
      hijos.clear();
    })();
    return cerrando;
  }

  return { iniciar, cerrar, reconciliar, llamar, herramientas: () => [...herramientas].filter(([, x]) => !x.oculta).map(([n]) => n), plugins: () => [...hijos.keys()], enMarcha: () => [...hijos.values()].filter((h) => h.client).map((h) => h.id) };
}

// Ejecución directa (node gateway/index.mjs) o vía extension/server/launcher.mjs
const directo = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (directo || process.env.ATALAYA_GATEWAY_AUTOSTART === "1") {
  const p = crearPasarela();
  const salir = async () => { await p.cerrar(); process.exit(0); };
  process.on("SIGINT", salir);
  process.on("SIGTERM", salir);
  process.stdin.on("close", salir);
  p.iniciar().catch((e) => { log(`error al iniciar: ${e.stack || e.message}`); process.exit(1); });
}
