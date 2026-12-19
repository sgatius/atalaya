// Market de plugins (market/<id>, versionado dentro de Atalaya) e instalación/actualización/desinstalación con
// staging atómico en plugins/<id>. Sin catálogo remoto ni token: la versión disponible es la de market/ en el commit
// actual. Validación en tools/plugin-validate.mjs. Atalaya (fase 0): sin origen comunidad/equipo ni commits del market.
import { rellenarUrl } from "./gestion.mjs";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { ROOT, expandHome } from "./root.mjs";
import * as secrets from "./secrets.mjs";
import * as plugins from "./plugins.mjs";
import { syncPermissions } from "./claude-sync.mjs";
import * as pa from "./plugin-agents.mjs";
import { marketDir, marketIds, validatePlugin } from "./plugin-validate.mjs";
import { releasePluginDir, renameRetry, rmRetry } from "./plugin-unlock.mjs";

const { PluginError } = plugins;
const catErr = (code, message, extra) => new PluginError(code, code === "ALREADY_INSTALLED" ? 409 : 500, message, extra);
export const clearCache = () => {}; // compat: el market se lee siempre del disco
const COPY_SKIP = new Set(["node_modules", ".git", "config.json", ".build-error", ".DS_Store"]);
const skipName = (n) => COPY_SKIP.has(n) || /^\.env($|\.)/.test(n) && n !== ".env.example";

const MD_MAX = 200 * 1024;
const capText = (s) => (s == null ? null : Buffer.byteLength(s) > MD_MAX ? Buffer.from(s).subarray(0, MD_MAX).toString("utf8") + "\n\n…(README truncado a 200 KB)" : s);
const readText = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return null; } };

/** Avisos de configuración antigua (plugins.catalog en atalaya.settings.json: se ignora). */
export function marketWarnings() {
  return [];
}

const installedVersions = (root) => new Map(plugins.installedIds(root).map((id) => { try { return [id, plugins.readManifest(root, id).version]; } catch { return [id, "?"]; } }));

/** Entrada del market para market/<id> (válida o con `error`). */
function entryOf(root, id, ctx, installed) {
  const v = validatePlugin(root, id);
  let raw = {};
  try { raw = JSON.parse(fs.readFileSync(path.join(marketDir(root), id, plugins.MANIFEST), "utf8")) || {}; } catch {}
  const m = v.manifest || raw;
  return {
    id, name: typeof m.name === "string" ? m.name : id, description: typeof m.description === "string" ? m.description : "", author: m.author?.name ? m.author : null,
    tags: Array.isArray(m.tags) ? m.tags.filter((t) => typeof t === "string") : [], latest: v.version || "?",
    tools: Array.isArray(m.tools) ? m.tools.length : 0,
    screens: v.manifest ? plugins.screensOf(v.manifest) : [],
    origin: "core", uncommitted: false,
    ...(installed.has(id) ? { installed: installed.get(id) } : {}),
    ...(v.errors.length ? { error: v.errors.join("; ") } : {}),
    ...(v.warnings.length ? { warnings: v.warnings } : {}),
  };
}

/** `{ source: "market", plugins: MarketEntry[], warnings }`: todo lo que hay en market/ (inválidos con `error`). */
export function getCatalog(root = ROOT) {
  const installed = installedVersions(root);
  return { source: "market", plugins: marketIds(root).map((id) => entryOf(root, id, null, installed)), warnings: marketWarnings(root) };
}

/** Ficha de un plugin del market. */
export function getCatalogDetail(root = ROOT, id) {
  if (!plugins.ID_RE.test(String(id || "")) || !marketIds(root).includes(id)) throw new PluginError("NOT_FOUND", 404, `El plugin ${id} no está en el market`);
  const dir = path.join(marketDir(root), id);
  const e = entryOf(root, id, null, installedVersions(root));
  let m = {};
  try { m = JSON.parse(fs.readFileSync(path.join(dir, plugins.MANIFEST), "utf8")) || {}; } catch {}
  const safeConfig = (Array.isArray(m.config) ? m.config : []).map((c) => {
    const o = { key: c.key, label: c.label || c.key, type: c.type || "string", required: !!c.required, secret: !!c.secret };
    if (!c.secret && c.default !== undefined) o.default = c.default; // nunca valores asociados a secretos
    if (c.options) o.options = c.options;
    if (c.help) o.help = c.help;
    return o;
  });
  const d = (() => { try { return pa.describe(m, dir); } catch { return { agents: [], skills: [] }; } })();
  return {
    ...e, version: e.latest, runtime: m.runtime || null, atalaya: m.atalaya || null,
    toolList: (Array.isArray(m.tools) ? m.tools : []).map((t) => ({ name: t?.name, description: t?.description || "" })),
    config: safeConfig, requirements: Array.isArray(m.requirements) ? m.requirements : [],
    readme: capText(readText(path.join(dir, "README.md"))),
    hasPrompt: fs.existsSync(path.join(dir, "PROMPT.md")),
    manual: plugins.readManual(dir, m),
    agents: d.agents || [], skills: d.skills || [],
    ...((m.agents || []).length && d.artifactsDir ? { artifactsDir: d.artifactsDir } : {}),
  };
}

/** Market para calcular `updateAvailable` (solo entradas válidas), sin lanzar. */
export function catalogForUpdates(root = ROOT) {
  try {
    return { plugins: marketIds(root).map((id) => validatePlugin(root, id)).filter((v) => !v.errors.length).map((v) => ({ id: v.id, latest: v.version })) };
  } catch { return null; }
}

// ---------- staging / build ----------
const stagingRoot = (root) => path.join(plugins.pluginsDir(root), ".staging");
function newStaging(root, id) {
  const d = path.join(stagingRoot(root), `${id}-${process.pid}-${Date.now()}`);
  fs.mkdirSync(d, { recursive: true });
  return d;
}
const rm = (d) => { try { fs.rmSync(d, { recursive: true, force: true }); } catch {} };

/**
 * Rechaza paquetes con enlaces simbólicos (o cualquier entrada que no sea fichero/carpeta) y verifica que todo lo
 * que contiene resuelve dentro de `dir`. Ignora lo que copyTree no copia (node_modules, .git, .env…).
 */
export function assertSafeTree(dir) {
  const base = fs.realpathSync(dir);
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (skipName(e.name)) continue;
      const abs = path.join(d, e.name);
      const rel = path.relative(base, abs);
      const st = fs.lstatSync(abs);
      if (st.isSymbolicLink()) throw new PluginError("UNSAFE_PACKAGE", 400, `El paquete contiene un enlace simbólico (no permitido): ${rel}`);
      if (!st.isFile() && !st.isDirectory()) throw new PluginError("UNSAFE_PACKAGE", 400, `Entrada no permitida en el paquete: ${rel}`);
      const real = fs.realpathSync(abs);
      if (real !== base && !real.startsWith(base + path.sep)) throw new PluginError("UNSAFE_PACKAGE", 400, `Ruta fuera del paquete: ${rel}`);
      if (st.isDirectory()) walk(abs);
    }
  };
  walk(base);
}

function copyTree(src, dst) {
  assertSafeTree(src);
  fs.cpSync(src, dst, { recursive: true, verbatimSymlinks: true, filter: (s) => path.resolve(s) === path.resolve(src) || (!skipName(path.basename(s)) && !fs.lstatSync(s).isSymbolicLink()) });
  assertSafeTree(dst);
}

/** Entorno de los pasos `build`: lista blanca (la de `run`) + lo que necesita npm (registro, proxy, CA). */
export function buildEnv(base = process.env) {
  const env = {};
  for (const [k, v] of Object.entries(base)) {
    if (v === undefined) continue;
    if (plugins.BASE_ENV.includes(k) || /^npm_config_(registry|proxy|https_proxy|noproxy|cafile|strict_ssl|cache|userconfig|@[^_]+:registry)$/i.test(k)
      || /^(HTTP_PROXY|HTTPS_PROXY|NO_PROXY|NODE_EXTRA_CA_CERTS)$/i.test(k)) env[k] = v;
  }
  return { ...env, npm_config_audit: "false", npm_config_fund: "false" };
}

function runBuild(dir, steps, log = () => {}) {
  return new Promise((resolve) => {
    const lines = [];
    const push = (d) => { for (const l of String(d).split(/\r?\n/)) if (l.trim()) { lines.push(l); log(l); } if (lines.length > 400) lines.splice(0, lines.length - 400); };
    const next = (i) => {
      if (i >= steps.length) return resolve({ ok: true, log: lines });
      push(`$ ${steps[i]}`);
      const c = spawn(steps[i], { cwd: dir, shell: true, env: buildEnv(), stdio: ["ignore", "pipe", "pipe"] });
      c.stdout.on("data", push); c.stderr.on("data", push);
      c.on("error", (e) => { push(e.message); resolve({ ok: false, log: lines }); });
      c.on("close", (code) => (code === 0 ? next(i + 1) : (push(`(código ${code})`), resolve({ ok: false, log: lines }))));
    };
    next(0);
  });
}

/** Prepara un plugin en staging (copia de market/<id> o de una ruta + validación + build). Devuelve { dir, manifest }. */
async function prepare(root, { id, path: srcPath }, opts = {}) {
  let dir;
  let m;
  try {
    let src;
    if (srcPath) {
      src = path.resolve(root, expandHome(srcPath));
      if (!fs.existsSync(path.join(src, plugins.MANIFEST))) throw new PluginError("MANIFEST_INVALID", 400, `No existe ${plugins.MANIFEST} en ${src}`);
      const pre = plugins.readManifestAt(src);
      if (id && pre.id !== id) throw new PluginError("ID_MISMATCH", 400, `La ruta contiene el plugin ${pre.id}, no ${id}`);
    } else {
      if (!plugins.ID_RE.test(String(id || ""))) throw new PluginError("VALIDATION", 400, "id de plugin no válido", { fields: { id: "no válido" } });
      if (!marketIds(root).includes(id)) throw new PluginError("NOT_FOUND", 404, `El plugin ${id} no está en el market`);
      src = path.join(marketDir(root), id);
      const v = validatePlugin(root, id);
      if (v.errors.length) throw new PluginError("MANIFEST_INVALID", 400, `market/${id} no es válido: ${v.errors.join("; ")}`);
    }
    m = plugins.readManifestAt(src);
    dir = newStaging(root, m.id);
    copyTree(src, dir);
    m = plugins.readManifestAt(dir);
    if (m.build?.length) {
      rm(path.join(dir, "dist")); // compilado siempre desde el código fuente
      const b = await runBuild(dir, m.build, opts.log);
      if (!b.ok) throw catErr("BUILD_FAILED", `Falló el build de ${m.id}`, { log: b.log.slice(-40).join("\n") });
    }
    return { dir, manifest: m };
  } catch (e) {
    if (dir) rm(dir);
    throw e;
  }
}

export async function install(root = ROOT, req = {}, opts = {}) {
  if (!req.path && req.id && fs.existsSync(plugins.pluginDir(req.id, root))) throw catErr("ALREADY_INSTALLED", `${req.id} ya está instalado: usa actualizar`);
  const { dir, manifest } = await prepare(root, req, opts);
  const target = plugins.pluginDir(manifest.id, root);
  if (fs.existsSync(target)) { rm(dir); throw catErr("ALREADY_INSTALLED", `${manifest.id} ya está instalado: usa actualizar`); }
  try { plugins.assertNoNameConflicts(root, manifest); } catch (e) { rm(dir); throw e; }
  renameRetry(dir, target);
  // Activo por defecto al instalar: si falta configuración obligatoria queda «Falta configuración» (no se registra el
  // MCP hasta completarla); el usuario puede desactivarlo o desinstalarlo.
  plugins.writeConfig(root, manifest.id, { enabled: true, values: {} });
  rellenarUrl(root, manifest.id);
  const now = plugins.getPlugin(root, manifest.id);
  if (now.status === "active") { try { syncPermissions(root); } catch {} plugins.setRestartRequired(root, true); }
  return { ...now, restartRequired: plugins.restartRequired(root) };
}

export async function update(root = ROOT, id, req = {}, opts = {}) {
  const target = plugins.pluginDir(id, root);
  if (!fs.existsSync(target)) throw new PluginError("NOT_FOUND", 404, `No existe el plugin ${id}`);
  const before = plugins.getPlugin(root, id);
  const { dir, manifest } = await prepare(root, { id, path: req.path }, opts);
  try { plugins.assertNoNameConflicts(root, manifest); } catch (e) { rm(dir); throw e; }
  const cfgFile = path.join(target, "config.json");
  if (fs.existsSync(cfgFile)) fs.copyFileSync(cfgFile, path.join(dir, "config.json"));
  const old = path.join(stagingRoot(root), `${id}.old-${Date.now()}`);
  // Windows: el MCP/servidor de pantallas del plugin bloquea la carpeta (EBUSY). Se paran sus procesos y se reintenta.
  const stopped = releasePluginDir(id, target, { log: opts.log });
  const fail = (msg) => { if (stopped.length) plugins.setRestartRequired(root, true); return catErr("DOWNLOAD_FAILED", msg); };
  try { renameRetry(target, old); } catch (e) { rm(dir); throw fail(`No se pudo sustituir ${id}: la carpeta está en uso (${e.code || e.message}). Cierra los programas que la tengan abierta y reintenta.`); }
  try { renameRetry(dir, target); } catch (e) { renameRetry(old, target); rm(dir); throw fail(`No se pudo sustituir ${id}: ${e.message}`); }
  rm(old);
  const now = plugins.getPlugin(root, id);
  if (before.status === "active" || now.status === "active") { try { syncPermissions(root); } catch {} plugins.setRestartRequired(root, true); }
  return { ...now, restartRequired: plugins.restartRequired(root) };
}

export function remove(root = ROOT, id, { purgeSecrets = false } = {}) {
  const target = plugins.pluginDir(id, root);
  if (!plugins.ID_RE.test(String(id || "")) || !fs.existsSync(target)) throw new PluginError("NOT_FOUND", 404, `No existe el plugin ${id}`);
  let wasActive = false;
  try { const cur = plugins.getPlugin(root, id); wasActive = cur.status === "active"; if (cur.enabled) throw new PluginError("PLUGIN_ACTIVE", 409, `${id} está activado: desactívalo antes de desinstalarlo`); } catch (e) { if (e.code === "PLUGIN_ACTIVE") throw e; }
  releasePluginDir(id, target);
  try { rmRetry(target); } catch (e) { if (wasActive) plugins.setRestartRequired(root, true); throw catErr("DOWNLOAD_FAILED", `No se pudo desinstalar ${id}: la carpeta está en uso (${e.code || e.message})`); }
  const purged = purgeSecrets ? secrets.unsetPrefix(secrets.pluginPrefix(id), root) : [];
  try { syncPermissions(root); } catch {}
  if (wasActive) plugins.setRestartRequired(root, true);
  return { ok: true, purged: purged.length };
}
