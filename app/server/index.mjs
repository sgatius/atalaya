// Servidor de la app Atalaya (SPEC §7): sirve la web (app/web/dist) y la API local /api/*.
// Solo escucha en 127.0.0.1. Las peticiones que cambian algo exigen la cabecera X-Atalaya y un Origin propio (las
// pantallas de plugin van en otro puerto = otro origen y no pueden llamar aquí). No usa ningún motor de IA: los datos
// le llegan del sincronizador, del PM y del registro de eventos que escriben la pasarela MCP y los hooks (SPEC §4).
import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { ROOT, pmDir } from "../../tools/root.mjs";
import * as plugins from "../../tools/plugins.mjs";
import * as cartera from "../../tools/cartera.mjs";
import * as conexiones from "../../tools/conexiones.mjs";
import * as gestion from "../../tools/gestion.mjs";
import * as espejo from "../../tools/espejo.mjs";
import { crearMemo } from "../../tools/memo.mjs";
import * as actas from "../../tools/actas.mjs";
import * as transcripcion from "../../tools/transcripcion.mjs";
import { abrirUrl } from "../../tools/abrir-url.mjs";
import { cerrarAdaptador } from "../../tools/llamar-adaptador.mjs";
import * as eventos from "../../tools/eventos.mjs";
import * as claudeDesktop from "../../tools/claude-desktop.mjs";
import { guardarAjustes, leerAjustes } from "../../tools/app-auto.mjs";
import { PluginUiManager } from "./plugin-ui.mjs";
import * as actualizaciones from "../../tools/actualizaciones.mjs";
import { HttpError } from "./errores.mjs";
import { rutasCartera } from "./rutas/cartera.mjs";
import { rutasConexiones } from "./rutas/conexiones.mjs";
import { rutasNodos } from "./rutas/nodos.mjs";
import { rutasPlugins } from "./rutas/plugins.mjs";
import { rutasCambios } from "./rutas/cambios.mjs";
import { rutasSeguimiento } from "./rutas/seguimiento.mjs";

export const PUERTO = 4810;
const HOST = "127.0.0.1";
const AQUI = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.resolve(AQUI, "..", "web", "dist");
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).version;
const MAX_BODY = 1024 * 1024;
const TIPOS = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".json": "application/json", ".woff2": "font/woff2" };

// La web solo carga lo suyo (las pantallas de plugins van en un iframe local) y nadie puede enmarcarla
const CABECERAS = {
  "content-security-policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; frame-src http://127.0.0.1:* http://localhost:*; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
};
const decodificar = (t) => { try { return decodeURIComponent(t); } catch { throw new HttpError(400, "Dirección no válida"); } };

export const extensionFile = (root = ROOT) => path.join(root, "dist", "atalaya.mcpb");

/** Entradas de menú de los plugins activos que la piden (manifest `ui.menu`). */
function menuDePlugins(root) {
  try { return plugins.activePlugins(root).filter((p) => p.menu).map((p) => ({ id: p.id, texto: p.menu })); } catch { return []; }
}

/** Lista de «Primeros pasos» (tutorial guiado de la pantalla de inicio). */
export function primerosPasos(root = ROOT) {
  const evs = eventos.leer(root, { limite: 2000 });
  const arbol = cartera.cargar(root);
  // Arranques de la pasarela por Claude Desktop (extensión o configuración). Los de la pestaña Code cuentan en su paso.
  const inicioPasarela = evs.find((e) => e.fuente === "pasarela" && e.tipo === "inicio" && e.lanzador !== "code");
  let config = { encontrado: false, registrado: false };
  try { config = claudeDesktop.estado({ root }); } catch {}
  const VIA = { config: "configuración de Claude Desktop", extension: "extensión", directo: "pasarela" };
  const detalleConexion = inicioPasarela
    ? `Claude usó Atalaya por última vez el ${new Date(inicioPasarela.ts).toLocaleString("es-ES")}${inicioPasarela.lanzador ? ` (vía ${VIA[inicioPasarela.lanzador] ?? inicioPasarela.lanzador})` : ""}`
    : config.registrado && config.estaCarpeta ? "Registrado: cierra Claude Desktop del todo (también desde el área de notificación) y vuelve a abrirlo"
    : config.registrado ? `Registrado en otra carpeta (${config.raiz}): pulsa «Conectar» para usar esta`
    : config.encontrado ? "Pulsa «Conectar» y reinicia Claude Desktop" : "No se encuentra Claude Desktop: instálalo o usa la extensión";
  return [
    { id: "extension", titulo: "Conectar Atalaya con Claude Desktop", hecho: !!inicioPasarela, detalle: detalleConexion, registrado: !!(config.registrado && config.estaCarpeta), claudeEncontrado: !!config.encontrado },
    (() => {
      const ejemplos = [...arbol.nodos.values()].filter((n) => n.ejemplo).length;
      const propios = arbol.nodos.size - ejemplos;
      const detalle = !arbol.nodos.size ? "Prueba con la de ejemplo o crea tus grupos y proyectos"
        : ejemplos && !propios ? `Solo tienes la cartera de ejemplo (${ejemplos} nodos): practica con ella y vacíala cuando crees la tuya`
        : ejemplos ? `${propios} tuyos y ${ejemplos} de ejemplo` : `${propios} grupos y proyectos`;
      return { id: "cartera", titulo: "Crear tu cartera (grupos y proyectos)", hecho: propios > 0, detalle, ejemplos, propios };
    })(),
    (() => {
      // Sistema de gestión (Jira, Azure DevOps, GitLab…): una conexión y el plugin de su sistema activo
      const lista = conexiones.lista(root);
      const estados = lista.map((c) => ({ c, e: gestion.estadoSistema(root, c.sistema) }));
      const listas = estados.filter((x) => x.e.listo);
      const usado = evs.find((e) => e.fuente === "pasarela" && e.tipo === "tool" && e.ok && /^pm_trabajo_/.test(e.tool || ""));
      const detalle = !lista.length ? "Plugins → Conexiones: añade el sistema de tu equipo (p. ej. Jira con su URL)"
        : !listas.length ? estados[0].e.aviso
        : `${listas.map((x) => `${x.c.nombre} (${x.e.nombre})`).join(", ")} listo${usado ? `; Claude lo consultó el ${new Date(usado.ts).toLocaleString("es-ES")}` : ". Si pide iniciar sesión, pide a Claude «comprueba mis conexiones»"}`;
      return { id: "sistema", titulo: "Conectar tu sistema de gestión (Jira, Azure DevOps…)", hecho: listas.length > 0, detalle, conexiones: lista.length };
    })(),
    (() => {
      const proyectos = [...arbol.nodos.values()].filter((n) => n.tipo === "proyecto" && !n.ejemplo);
      const sin = proyectos.filter((n) => cartera.ambitoTrabajo(arbol, n.id)?.incompleto);
      const detalle = !proyectos.length ? "Cuando tengas proyectos, dile a cada uno qué parte del sistema es suya (sus épicas, etiquetas…)"
        : sin.length ? `${proyectos.length - sin.length} de ${proyectos.length} proyectos con ámbito; faltan: ${sin.slice(0, 4).map((n) => n.nombre).join(", ")}${sin.length > 4 ? "…" : ""}`
        : `Los ${proyectos.length} proyectos tienen su ámbito de trabajo`;
      return { id: "ambito", titulo: "Decir qué trabajo es de cada proyecto", hecho: proyectos.length > 0 && !sin.length, detalle };
    })(),
    { id: "chat", titulo: "Primera pregunta a Claude sobre tu cartera", hecho: evs.some((e) => e.fuente === "pasarela" && e.tipo === "tool"), detalle: `En Claude Desktop: «¿Qué proyectos llevo en Atalaya?»${arbol.nodos.size ? ` o «¿Cómo va ${[...arbol.nodos.values()].at(-1).nombre}?»` : ""}` },
    { id: "code", titulo: "Trabajar en la pestaña Code sobre la carpeta de Atalaya", hecho: evs.some((e) => e.fuente === "code"), detalle: `Claude Desktop → Code → abrir la carpeta ${root}` },
  ];
}

function abrirConElSistema(destino) {
  const [cmd, args] = process.platform === "win32" ? ["explorer.exe", [destino]] : process.platform === "darwin" ? ["open", [destino]] : ["xdg-open", [destino]];
  // Sin windowsHide: el Explorador lo respeta y abriría su ventana oculta
  const c = spawn(cmd, args, { detached: true, stdio: "ignore" });
  c.on("error", () => {});
  c.unref();
}

/** Abre la carpeta de un fichero con el fichero seleccionado (Explorador de Windows / Finder). */
function mostrarEnCarpeta(fichero) {
  const [cmd, args, extra] = process.platform === "win32" ? ["explorer.exe", [`/select,"${fichero}"`], { windowsVerbatimArguments: true }]
    : process.platform === "darwin" ? ["open", ["-R", fichero], {}] : ["xdg-open", [path.dirname(fichero)], {}];
  const c = spawn(cmd, args, { detached: true, stdio: "ignore", ...extra });
  c.on("error", () => {});
  c.unref();
}

function crearRutas(root, ui) {
  const rutas = [];
  const memo = crearMemo(root);
  const ruta = (metodo, patron, fn) => {
    const claves = [];
    const re = new RegExp(`^${patron.replace(/:([a-zA-Z]+)/g, (_, k) => { claves.push(k); return "([^/]+)"; })}$`);
    rutas.push({ metodo, re, claves, fn });
  };

  ruta("GET", "/api/estado", () => ({ app: "atalaya", version: VERSION, raiz: root, extension: fs.existsSync(extensionFile(root)), primerosPasos: primerosPasos(root), menu: menuDePlugins(root) }));

  // ---------- actividad ----------
  ruta("GET", "/api/eventos", ({ q }) => ({ eventos: eventos.leer(root, { limite: Math.min(1000, Number(q.get("limite")) || 200), sesion: q.get("sesion") || undefined, fuente: q.get("fuente") || undefined }) }));
  ruta("GET", "/api/sesiones", () => ({ sesiones: eventos.sesiones(root) }));

  // ---------- extensión de Claude Desktop y ayuda ----------
  // Conexión con Claude Desktop: por su fichero de configuración (recomendada) o como extensión (.mcpb) a mano.
  ruta("GET", "/api/claude", () => ({ ...claudeDesktop.estado({ root }), extension: fs.existsSync(extensionFile(root)) ? extensionFile(root) : null }));
  ruta("POST", "/api/claude/registrar", () => claudeDesktop.registrar({ root }));
  ruta("POST", "/api/claude/quitar", () => claudeDesktop.quitar());
  ruta("GET", "/api/ajustes", () => leerAjustes(root));
  ruta("PUT", "/api/ajustes", ({ body }) => guardarAjustes(root, body));
  // ¿Hay una versión nueva publicada? Consulta como mucho cada 6 horas; con ?ya=1, ahora
  ruta("GET", "/api/actualizacion", ({ q }) => actualizaciones.comprobar(root, { forzar: q.get("ya") === "1" }));
  ruta("POST", "/api/extension/mostrar", () => {
    // Windows no asocia .mcpb a Claude Desktop (versión de la tienda): se muestra el fichero seleccionado en el
    // Explorador y la app explica cómo instalarlo desde Ajustes → Extensiones.
    const f = extensionFile(root);
    if (!fs.existsSync(f)) throw new HttpError(404, "No está generada la extensión (dist/atalaya.mcpb): vuelve a ejecutar el instalador o `npm run ext:pack`");
    mostrarEnCarpeta(f);
    return { fichero: f };
  });
  ruta("POST", "/api/carpeta/abrir", () => { abrirConElSistema(root); return { abierto: root }; });
  const ctx = { ruta, root, ui, memo };
  rutasCartera(ctx);
  rutasConexiones(ctx);
  rutasNodos(ctx);
  rutasPlugins(ctx);
  rutasCambios(ctx);
  rutasSeguimiento(ctx);
  return rutas;
}

function leerCuerpo(req, max = MAX_BODY) {
  return new Promise((resolve, reject) => {
    // Se juntan los bytes antes de decodificar: un acento puede venir partido entre dos trozos
    const trozos = [];
    let total = 0;
    req.on("data", (d) => { trozos.push(d); total += d.length; if (total > max) { reject(new HttpError(413, "Petición demasiado grande")); req.destroy(); } });
    req.on("end", () => { const s = Buffer.concat(trozos).toString("utf8"); if (!s) return resolve({}); try { resolve(JSON.parse(s)); } catch { reject(new HttpError(400, "JSON no válido")); } });
    req.on("error", reject);
  });
}

function servirEstatico(res, p) {
  if (!fs.existsSync(WEB)) {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    return res.end(`<!doctype html><meta charset="utf-8"><title>Atalaya</title><body style="font-family:sans-serif;padding:2rem"><h1>Atalaya</h1><p>La web no está compilada. Ejecuta <code>npm run web:install</code> y <code>npm run web:build</code>, o vuelve a lanzar el instalador.</p></body>`);
  }
  let f = path.resolve(WEB, `.${decodificar(p)}`);
  if (!f.startsWith(WEB + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(WEB, "index.html");
  const ext = path.extname(f);
  res.writeHead(200, { ...CABECERAS, "content-type": TIPOS[ext] || "application/octet-stream", "cache-control": ext === ".html" ? "no-cache" : "public, max-age=31536000, immutable" });
  fs.createReadStream(f).pipe(res);
}

/** SSE: avisa de eventos nuevos del registro (sondeo del fichero del día, robusto en Windows). */
function crearStream(root) {
  const clientes = new Set();
  let fichero = null;
  let tam = 0;
  const tick = () => {
    if (!clientes.size) return;
    const f = eventos.ficheroDe(root);
    let t = 0;
    try { t = fs.statSync(f).size; } catch {}
    if (f !== fichero) { fichero = f; tam = Math.min(tam, t); if (tam > t) tam = 0; }
    if (t <= tam) return;
    let nuevo = "";
    try {
      const fd = fs.openSync(f, "r");
      const buf = Buffer.alloc(t - tam);
      fs.readSync(fd, buf, 0, buf.length, tam);
      fs.closeSync(fd);
      nuevo = buf.toString("utf8");
    } catch { return; }
    tam = t;
    for (const l of nuevo.split(/\r?\n/).filter(Boolean)) {
      let ev;
      try { ev = JSON.parse(l); } catch { continue; }
      for (const res of clientes) res.write(`data: ${JSON.stringify(ev)}\n\n`);
    }
  };
  const timer = setInterval(tick, 1000);
  timer.unref();
  return {
    conectar(req, res) {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
      res.write(": atalaya\n\n");
      if (!clientes.size) { fichero = eventos.ficheroDe(root); try { tam = fs.statSync(fichero).size; } catch { tam = 0; } }
      clientes.add(res);
      const ping = setInterval(() => res.write(": ping\n\n"), 25000);
      req.on("close", () => { clearInterval(ping); clientes.delete(res); });
    },
  };
}

export function crearServidor({ root = ROOT, port = PUERTO } = {}) {
  const self = `http://${HOST}:${port}`;
  // dashboardUrl: la pantalla de Jira crea y decide los «Cambio con IA» a través de esta API
  const ui = new PluginUiManager(root, { dashboardUrl: self });
  const rutas = crearRutas(root, ui);
  const stream = crearStream(root);
  const hostsValidos = new Set([`${HOST}:${port}`, `localhost:${port}`]);
  const origenesValidos = new Set([self, `http://localhost:${port}`]);

  const servidor = http.createServer(async (req, res) => {
    const url = new URL(req.url, self);
    const enviar = (status, v) => {
      const cuerpo = JSON.stringify(v);
      const cabeceras = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
      // Las lecturas llevan huella: si no ha cambiado nada, el navegador reutiliza lo que ya tiene
      if (status === 200 && req.method === "GET") {
        Object.assign(cabeceras, { "cache-control": "private, no-cache", etag: `"${crypto.createHash("sha1").update(cuerpo).digest("base64url")}"` });
        if (req.headers["if-none-match"] === cabeceras.etag) { res.writeHead(304, cabeceras); return res.end(); }
      }
      res.writeHead(status, cabeceras);
      res.end(cuerpo);
    };
    try {
      if (!hostsValidos.has(String(req.headers.host || ""))) throw new HttpError(403, "Host no permitido");
      if (!url.pathname.startsWith("/api/")) return servirEstatico(res, url.pathname);
      // Otra web abierta en el navegador no puede ni provocar consultas (algunas llegan al sistema de gestión)
      if (req.headers["sec-fetch-site"] === "cross-site") throw new HttpError(403, "Origen no permitido");
      if (url.pathname === "/api/stream") return stream.conectar(req, res);
      if (req.method !== "GET") {
        const origen = req.headers.origin;
        if ((origen && !origenesValidos.has(origen)) || req.headers["x-atalaya"] !== "1") throw new HttpError(403, "Origen no permitido");
      }
      const r = rutas.find((x) => x.metodo === req.method && x.re.test(url.pathname));
      if (!r) throw new HttpError(404, `No existe ${req.method} ${url.pathname}`);
      const m = url.pathname.match(r.re);
      const p = Object.fromEntries(r.claves.map((k, i) => [k, decodificar(m[i + 1])]));
      const body = ["POST", "PUT", "PATCH"].includes(req.method) ? await leerCuerpo(req, url.pathname === "/api/transcripcion" || /\/actas$/.test(url.pathname) ? 20 * 1024 * 1024 : undefined) : {};
      enviar(200, await r.fn({ p, q: url.searchParams, body }));
    } catch (e) {
      const status = e.status || 500;
      if (status >= 500) process.stderr.write(`[app] ${req.method} ${url.pathname}: ${e.stack || e.message}\n`);
      enviar(status, { error: e.message, ...(e.details ? { details: e.details } : {}) });
    }
  });
  servidor.on("close", () => { ui.stopAll(); cerrarAdaptador(root); });
  return { servidor, ui, url: self };
}

/** Arranca la app. Si ya hay una Atalaya en ese puerto, solo abre el navegador (doble clic en el acceso, dos veces). */
export async function arrancarApp({ root = ROOT, port = PUERTO, abrir = process.argv.includes("--abrir") } = {}) {
  const url = `http://${HOST}:${port}`;
  try {
    const r = await fetch(`${url}/api/estado`, { signal: AbortSignal.timeout(1500) });
    if (r.ok && (await r.json()).app === "atalaya") {
      console.log(`Atalaya ya está en marcha en ${url}`);
      if (abrir) abrirUrl(url);
      return null;
    }
  } catch {}
  const app = crearServidor({ root, port });
  try {
    await new Promise((resolve, reject) => { app.servidor.once("error", reject); app.servidor.listen(port, HOST, resolve); });
  } catch (e) {
    if (e.code !== "EADDRINUSE") throw e;
    // Otra Atalaya ganó la carrera (p. ej. dos pasarelas arrancando a la vez): no es un error.
    try {
      const r = await fetch(`${url}/api/estado`, { signal: AbortSignal.timeout(2000) });
      if (r.ok && (await r.json()).app === "atalaya") {
        console.log(`Atalaya ya está en marcha en ${url}`);
        if (abrir) abrirUrl(url);
        return null;
      }
    } catch {}
    throw new Error(`El puerto ${port} lo está usando otro programa. Arranca Atalaya en otro con: node bin/pm app --port 4820`);
  }
  espejo.programar(root);
  fs.mkdirSync(pmDir(root), { recursive: true });
  fs.writeFileSync(path.join(pmDir(root), "app.json"), JSON.stringify({ url, pid: process.pid, at: new Date().toISOString() }, null, 2) + "\n");
  console.log(`Atalaya ${VERSION} en ${url} — carpeta ${root}`);
  console.log("Para parar Atalaya, cierra esta ventana (o Ctrl+C).");
  if (abrir) abrirUrl(url);
  const parar = () => { app.ui.stopAll(); process.exit(0); };
  process.on("SIGINT", parar);
  process.on("SIGTERM", parar);
  return app;
}
