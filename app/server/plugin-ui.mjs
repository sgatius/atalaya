// Pantallas integradas de plugins (contrato plugin-ui): el dashboard arranca bajo demanda el proceso `ui` de cada
// plugin activo en 127.0.0.1:<puerto libre> y la SPA lo muestra en un iframe. Al ser otro puerto es otro origen: la
// pantalla no puede leer datos del dashboard ni llamar a /api/* (el dashboard rechaza orígenes de otro puerto).
// El proceso recibe solo el entorno del plugin (childEnv) + ATALAYA_UI_PORT; los logs se guardan redactados.
import net from "node:net";
import http from "node:http";
import { spawn } from "node:child_process";
import * as plugins from "../../tools/plugins.mjs";
import * as eventos from "../../tools/eventos.mjs";

/** En Atalaya, el cierre inesperado de una pantalla iba al buzón de incidencias; aquí queda en el registro de eventos. */
const feedbackPluginExit = (root, id, motivo, log) => eventos.registrar({ fuente: "app", tipo: "error", plugin: id, error: `La pantalla de ${id} se cerró (${motivo})`, log: log.slice(-5) }, root);

const LOG_LINES = 200;
const UI_HOST = "127.0.0.1";

const err = (code, status, message, extra = {}) => Object.assign(new Error(message), { status, details: { code, ...extra } });

export function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once("error", reject);
    s.listen(0, UI_HOST, () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}

const probe = (port) => new Promise((resolve) => {
  const req = http.get({ host: UI_HOST, port, path: "/", timeout: 1000 }, (res) => { res.resume(); resolve((res.statusCode || 500) < 500); });
  req.on("error", () => resolve(false));
  req.on("timeout", () => { req.destroy(); resolve(false); });
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** SIGTERM y, si no termina en 3 s, SIGKILL. */
function killEntry(p) {
  p.stopping = true;
  if (!p.child || p.exited) return;
  try { p.child.kill("SIGTERM"); } catch {}
  const t = setTimeout(() => { if (!p.exited) { try { p.child.kill("SIGKILL"); } catch {} } }, 3000);
  t.unref?.();
}

export class PluginUiManager {
  /** @param {{ dashboardUrl?: string }} [opts] dashboardUrl se inyecta como ATALAYA_DASHBOARD_URL en la UI del plugin. */
  constructor(root, { dashboardUrl = "" } = {}) {
    this.root = root;
    this.dashboardUrl = dashboardUrl;
    this.procs = new Map(); // id → { child, port, url, log, ready, error, secretValues }
  }

  status(id) {
    const p = this.procs.get(id);
    if (!p) return { running: false };
    return { running: !!p.ready && !p.exited, ...(p.ready ? { url: p.url, port: p.port } : {}), ...(p.error ? { error: p.error } : {}), log: p.log.slice(-50) };
  }

  /** Arranca (si hace falta) el proceso UI del plugin y devuelve { running, url, port }. */
  async ensure(id) {
    const cur = this.procs.get(id);
    if (cur?.starting) return cur.starting;
    if (cur?.ready && !cur.exited) return this.status(id);
    const p = plugins.getPlugin(this.root, id);
    if (!p.screens?.length) throw err("UI_NOT_FOUND", 404, `El plugin ${id} no declara pantallas`);
    if (p.status !== "active") throw err("PLUGIN_INACTIVE", 409, `El plugin ${id} no está activo (${p.status})${p.error ? `: ${p.error}` : ""}`, { pluginStatus: p.status });
    const entry = { log: [], ready: false, exited: false };
    this.procs.set(id, entry);
    entry.starting = this.#start(id, entry).finally(() => { entry.starting = null; });
    return entry.starting;
  }

  async #start(id, entry) {
    const m = plugins.readManifest(this.root, id);
    const { env, secretValues } = plugins.childEnv(this.root, id);
    const port = await freePort();
    const { cmd, args, cwd } = plugins.uiCommandOf(this.root, id, m, port);
    Object.assign(entry, { port, url: `http://${UI_HOST}:${port}`, secretValues });
    const push = (chunk) => {
      for (const line of plugins.redact(String(chunk), secretValues).split(/\r?\n/)) if (line.trim()) entry.log.push(line);
      if (entry.log.length > LOG_LINES) entry.log.splice(0, entry.log.length - LOG_LINES);
    };
    if (entry.stopping) throw err("UI_START_FAILED", 502, `Arranque de ${id} cancelado`);
    let child;
    try {
      child = spawn(cmd, args, { cwd, env: { ...env, ATALAYA_UI_PORT: String(port), ATALAYA_UI_HOST: UI_HOST, ...(this.dashboardUrl ? { ATALAYA_DASHBOARD_URL: this.dashboardUrl } : {}) }, stdio: ["ignore", "pipe", "pipe"] });
    } catch (e) {
      entry.error = e.message;
      throw err("UI_START_FAILED", 502, `No se pudo arrancar la pantalla de ${id}: ${e.message}`, { log: entry.log });
    }
    entry.child = child;
    child.stdout.on("data", push);
    child.stderr.on("data", push);
    child.on("error", (e) => { entry.error = e.message; push(e.message); });
    child.on("exit", (code, signal) => {
      entry.exited = true;
      if (!entry.stopping) { entry.error = entry.error || `El proceso terminó (${signal || `código ${code}`})`; push(entry.error); }
      if (!entry.stopping) feedbackPluginExit(this.root, id, signal || code, entry.log.slice(-50));
    });
    const timeout = Number(m.ui.startTimeoutMs) > 0 ? Number(m.ui.startTimeoutMs) : 15000;
    const until = Date.now() + timeout;
    while (Date.now() < until && !entry.exited && !entry.stopping) {
      if (await probe(port)) { entry.ready = true; entry.error = undefined; return this.status(id); }
      await sleep(200);
    }
    const reason = entry.stopping ? "arranque cancelado" : entry.exited ? entry.error : `no respondió en ${timeout} ms`;
    killEntry(entry); // solo su propio proceso: puede haber otro arranque posterior para el mismo id
    entry.error = reason;
    throw err("UI_START_FAILED", 502, `No se pudo arrancar la pantalla de ${id}: ${reason}`, { log: entry.log.slice(-50) });
  }

  stop(id) {
    const p = this.procs.get(id);
    if (!p) return false;
    killEntry(p);
    this.procs.delete(id);
    return true;
  }

  async restart(id) {
    this.stop(id);
    return this.ensure(id);
  }

  stopAll() {
    for (const id of [...this.procs.keys()]) this.stop(id);
  }
}
