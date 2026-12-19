// Núcleo de plugins MCP de Atalaya (contratos plugin-manifest v1, secrets-env v1, dashboard-plugins-api v1).
// Un plugin instalado vive en <root>/plugins/<id>/ con su atalaya-plugin.json, su código compilado y config.json
// (no sensible, ignorado por git). Los secretos van al .env raíz (tools/secrets.mjs) como PLUGIN_<ID>_<KEY>.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { ROOT } from "./root.mjs";
import * as secrets from "./secrets.mjs";
import { syncPermissions } from "./claude-sync.mjs";
import * as pa from "./plugin-agents.mjs";

export const MANIFEST = "atalaya-plugin.json";
export const MANIFEST_VERSION = 1;
export const ATALAYA_VERSION = "0.1.0";
export const ID_RE = /^[a-z][a-z0-9-]{1,31}$/;
/** Ids reservados: su prefijo de tools (`<id>_*`) chocaría con tools de Atalaya/opencode al reservarlas a los agentes del plugin. */
export const RESERVED_IDS = ["memory", "atalaya", "opencode", "plugin", "playwright", "experimental", "browser", "external", "doom", "market", "catalog", "create", "install"];
/**
 * Prefijos reservados: con un id que empieza así, la denegación global de sus tools en la grafía con «_» (`<id>_*`, con
 * «-» cambiado por «_», que se queda en plugin-agents.mjs) casaría con tools de opencode (`opencode_*`) y se las negaría a
 * todos los agentes: leer los recursos MCP, con «opencode-read» u «opencode-list» (`opencode_read_mcp_resource` y
 * `opencode_list_mcp_resources`), o mover una sesión, con «opencode-session» (`opencode_session_move`). Solo «opencode-»:
 * «atalaya-» o «playwright-» los usan plugins del market.
 */
export const RESERVED_ID_PREFIXES = ["opencode-"];
/** Si un id está reservado: uno de RESERVED_IDS o uno que empieza por un prefijo de RESERVED_ID_PREFIXES. */
export const isReservedId = (id) => RESERVED_IDS.includes(id) || RESERVED_ID_PREFIXES.some((p) => String(id).startsWith(p));
export const FIELD_TYPES = ["string", "url", "number", "boolean", "select"];
export const BASE_ENV = ["PATH", "HOME", "USERPROFILE", "SystemRoot", "TMPDIR", "TEMP", "TMP", "LANG", "APPDATA", "LOCALAPPDATA"];

export class PluginError extends Error {
  constructor(code, status, message, extra = {}) {
    super(message || code);
    this.code = code;
    this.status = status;
    this.details = { code, ...extra };
  }
}

export const pluginsDir = (root = ROOT) => path.join(root, "plugins");
export const pluginDir = (id, root = ROOT) => path.join(pluginsDir(root), id);
const stateFile = (root) => path.join(pluginsDir(root), ".state.json");
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return d; } };
const writeJson = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); const t = `${f}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`; fs.writeFileSync(t, JSON.stringify(v, null, 2) + "\n"); fs.renameSync(t, f); };

// ---------- semver mínimo (sin dependencias) ----------
export function parseVersion(v) {
  const m = String(v || "").trim().replace(/^v/, "").match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?$/);
  return m ? [Number(m[1]), Number(m[2] || 0), Number(m[3] || 0)] : null;
}
export const isSemver = (v) => /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(String(v || ""));
export function compareVersions(a, b) {
  const x = parseVersion(a), y = parseVersion(b);
  if (!x || !y) return 0;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}
/** Rango tipo npm reducido: `>=1.2`, `<2`, `^1.2.3`, `~1.2`, `1.2.3`, `*`, combinados con espacio (AND) o `||`. */
export function satisfies(version, range) {
  if (!range || range === "*") return true;
  return String(range).split("||").some((part) => part.trim().split(/\s+/).filter(Boolean).every((c) => {
    const m = c.match(/^(>=|<=|>|<|=|\^|~)?\s*(.+)$/);
    const op = m[1] || "=";
    const v = parseVersion(m[2]);
    if (!v) return false;
    const cmp = compareVersions(version, m[2]);
    if (op === ">=") return cmp >= 0;
    if (op === "<=") return cmp <= 0;
    if (op === ">") return cmp > 0;
    if (op === "<") return cmp < 0;
    if (op === "=") return cmp === 0;
    const cur = parseVersion(version);
    if (!cur || cmp < 0) return false;
    if (op === "^") return v[0] > 0 ? cur[0] === v[0] : cur[0] === 0 && cur[1] === v[1];
    return cur[0] === v[0] && cur[1] === v[1]; // ~
  }));
}

// ---------- manifest ----------
/** Valida un manifest. Lanza PluginError MANIFEST_INVALID / ID_MISMATCH / UNSUPPORTED_RUNTIME. */
export function validateManifest(m, { dirName, dir } = {}) {
  const errors = {};
  const bad = (k, msg) => { errors[k] = msg; };
  if (!m || typeof m !== "object") throw new PluginError("MANIFEST_INVALID", 400, `${MANIFEST} no es un objeto JSON`, { fields: {} });
  if (!Number.isInteger(m.manifestVersion)) bad("manifestVersion", "obligatorio (entero)");
  else if (m.manifestVersion > MANIFEST_VERSION) throw new PluginError("MANIFEST_INVALID", 400, `manifestVersion ${m.manifestVersion} no soportado por esta versión de Atalaya (máximo ${MANIFEST_VERSION}); actualiza Atalaya`, { fields: { manifestVersion: "no soportado" } });
  if (!ID_RE.test(m.id || "")) bad("id", "debe cumplir ^[a-z][a-z0-9-]{1,31}$");
  else if (RESERVED_IDS.includes(m.id)) bad("id", `id reservado (${RESERVED_IDS.join(", ")})`);
  else if (RESERVED_ID_PREFIXES.some((p) => m.id.startsWith(p))) bad("id", `id reservado: no puede empezar por ${RESERVED_ID_PREFIXES.join(", ")}`);
  if (!m.name || typeof m.name !== "string") bad("name", "obligatorio");
  if (!isSemver(m.version)) bad("version", "debe ser semver x.y.z");
  if (m.description !== undefined && typeof m.description !== "string") bad("description", "debe ser texto");
  if (m.author !== undefined && (typeof m.author !== "object" || !m.author.name)) bad("author", "debe ser { name, email? }");
  if (m.build !== undefined && (!Array.isArray(m.build) || m.build.some((s) => typeof s !== "string"))) bad("build", "debe ser lista de comandos");
  if (!m.mcp || typeof m.mcp !== "object") bad("mcp", "obligatorio");
  else {
    if ((m.mcp.transport || "stdio") !== "stdio") bad("mcp.transport", "solo se admite stdio");
    if (!m.mcp.command || typeof m.mcp.command !== "string") bad("mcp.command", "obligatorio");
    if (m.mcp.args !== undefined && (!Array.isArray(m.mcp.args) || m.mcp.args.some((s) => typeof s !== "string"))) bad("mcp.args", "debe ser lista de textos");
  }
  const keys = new Set();
  if (m.config !== undefined && !Array.isArray(m.config)) bad("config", "debe ser lista");
  for (const [i, f] of (Array.isArray(m.config) ? m.config : []).entries()) {
    const k = `config[${i}]`;
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(f?.key || "")) { bad(k, "key no válida"); continue; }
    if (keys.has(f.key)) bad(k, `key duplicada ${f.key}`);
    keys.add(f.key);
    if (!FIELD_TYPES.includes(f.type)) bad(k, `type debe ser ${FIELD_TYPES.join("|")}`);
    if (f.secret && f.type !== "string") bad(k, "secret solo se admite en type string");
    if (f.secret && f.default !== undefined) bad(k, "un secreto no puede tener default");
    if (f.type === "select" && (!Array.isArray(f.options) || !f.options.length)) bad(k, "select requiere options");
  }
  if (m.env !== undefined) {
    if (typeof m.env !== "object" || Array.isArray(m.env)) bad("env", "debe ser objeto VARIABLE → key");
    else for (const [v, k] of Object.entries(m.env)) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(v)) bad(`env.${v}`, "nombre de variable no válido");
      if (!keys.has(k)) bad(`env.${v}`, `key desconocida ${k}`);
    }
  }
  if (m.test !== undefined && (typeof m.test !== "object" || !Array.isArray(m.test.args))) bad("test", "debe ser { args: [...], timeoutMs? }");
  if (m.tools !== undefined && (!Array.isArray(m.tools) || m.tools.some((t) => !t?.name))) bad("tools", "debe ser lista de { name, description }");
  if (m.tags !== undefined && (!Array.isArray(m.tags) || m.tags.some((t) => typeof t !== "string"))) bad("tags", "debe ser lista de textos");
  if (m.agentTools !== undefined && m.agentTools !== "own") bad("agentTools", 'solo admite "own"');
  if (m.manual !== undefined) {
    if (typeof m.manual !== "string" || !m.manual || path.isAbsolute(m.manual) || m.manual.split(/[\\/]/).includes("..")) bad("manual", "debe ser una ruta relativa dentro del plugin (p.ej. MANUAL.md)");
    else if (dir && !fs.existsSync(path.join(dir, m.manual))) bad("manual", `no existe ${m.manual}`);
  }
  validateUi(m, bad);
  pa.validateShape(m, bad);
  if (dir) pa.validateFiles(m, dir, bad);
  if (Object.keys(errors).length) throw new PluginError("MANIFEST_INVALID", 400, `${MANIFEST} no válido: ${Object.entries(errors).map(([k, v]) => `${k} ${v}`).join("; ")}`, { fields: errors });
  if (dirName && dirName !== m.id) throw new PluginError("ID_MISMATCH", 400, `El id del manifest (${m.id}) no coincide con la carpeta (${dirName})`);
  if (m.atalaya && !satisfies(ATALAYA_VERSION, m.atalaya)) throw new PluginError("UNSUPPORTED_RUNTIME", 400, `El plugin requiere Atalaya ${m.atalaya} (tienes ${ATALAYA_VERSION})`);
  const rt = m.runtime || { type: "node" };
  if (rt.type && rt.type !== "node") throw new PluginError("UNSUPPORTED_RUNTIME", 400, `Runtime ${rt.type} no soportado (solo node)`);
  if (rt.version && !satisfies(process.versions.node, rt.version)) throw new PluginError("UNSUPPORTED_RUNTIME", 400, `El plugin requiere Node ${rt.version} (tienes ${process.versions.node})`);
  return m;
}

export const SCREEN_ID_RE = /^[a-z][a-z0-9-]{1,31}$/;
const strList = (a) => Array.isArray(a) && a.every((s) => typeof s === "string");

/** Bloque opcional `ui` (contrato plugin-ui): pantallas integradas en el dashboard. */
function validateUi(m, bad) {
  if (m.ui === undefined) return;
  const ui = m.ui;
  if (!ui || typeof ui !== "object" || Array.isArray(ui)) return bad("ui", "debe ser objeto { args, screens }");
  if (ui.command !== undefined && (typeof ui.command !== "string" || !ui.command)) bad("ui.command", "debe ser texto");
  if (!strList(ui.args)) bad("ui.args", "obligatorio: lista de textos");
  if (ui.startTimeoutMs !== undefined && !(Number(ui.startTimeoutMs) > 0)) bad("ui.startTimeoutMs", "debe ser número > 0");
  if (!Array.isArray(ui.screens) || !ui.screens.length) return bad("ui.screens", "obligatorio: al menos una pantalla");
  const ids = new Set();
  for (const [i, sc] of ui.screens.entries()) {
    const k = `ui.screens[${i}]`;
    if (!sc || typeof sc !== "object") { bad(k, "debe ser objeto"); continue; }
    if (!SCREEN_ID_RE.test(sc.id || "")) bad(`${k}.id`, "debe cumplir ^[a-z][a-z0-9-]{1,31}$");
    else if (ids.has(sc.id)) bad(`${k}.id`, `id duplicado ${sc.id}`);
    ids.add(sc.id);
    if (!sc.title || typeof sc.title !== "string") bad(`${k}.title`, "obligatorio");
    if (sc.path !== undefined && (typeof sc.path !== "string" || !sc.path.startsWith("/"))) bad(`${k}.path`, "debe empezar por /");
    for (const f of ["icon", "description"]) if (sc[f] !== undefined && typeof sc[f] !== "string") bad(`${k}.${f}`, "debe ser texto");
  }
}

export const screensOf = (m) => (m.ui?.screens || []).map((s) => ({ id: s.id, title: s.title, path: s.path || "/", ...(s.icon ? { icon: s.icon } : {}), ...(s.description ? { description: s.description } : {}) }));

/** Manual de usuario (Markdown) del plugin en `dir`: campo `manual` del manifest o MANUAL.md. null si no hay. */
export function readManual(dir, m = {}) {
  const rel = typeof m?.manual === "string" && m.manual ? m.manual : "MANUAL.md";
  if (path.isAbsolute(rel) || rel.split(/[\\/]/).includes("..")) return null;
  let s;
  try { s = fs.readFileSync(path.join(dir, rel), "utf8"); } catch { return null; }
  const MAX = 200 * 1024;
  return Buffer.byteLength(s) > MAX ? Buffer.from(s).subarray(0, MAX).toString("utf8") + "\n\n…(manual truncado a 200 KB)" : s;
}

export function readManifestAt(dir, opts = {}) {
  const f = path.join(dir, MANIFEST);
  if (!fs.existsSync(f)) throw new PluginError("MANIFEST_INVALID", 400, `No existe ${MANIFEST} en ${dir}`);
  let m;
  try { m = JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) { throw new PluginError("MANIFEST_INVALID", 400, `${MANIFEST} no es JSON válido: ${e.message}`); }
  return validateManifest(m, { ...opts, dir });
}

export function readManifest(root, id) {
  if (!ID_RE.test(String(id || "")) || !fs.existsSync(path.join(pluginDir(id, root), MANIFEST))) throw new PluginError("NOT_FOUND", 404, `No existe el plugin ${id}`);
  return readManifestAt(pluginDir(id, root), { dirName: id });
}

export const installedIds = (root = ROOT) => (fs.existsSync(pluginsDir(root)) ? fs.readdirSync(pluginsDir(root), { withFileTypes: true })
  .filter((e) => e.isDirectory() && !e.name.startsWith(".") && fs.existsSync(path.join(pluginsDir(root), e.name, MANIFEST))).map((e) => e.name).sort() : []);

// ---------- config / estado ----------
export const readConfig = (root, id) => { const c = readJson(path.join(pluginDir(id, root), "config.json"), {}); return { enabled: !!c.enabled, values: c.values && typeof c.values === "object" ? c.values : {} }; };
export const writeConfig = (root, id, c) => writeJson(path.join(pluginDir(id, root), "config.json"), { enabled: !!c.enabled, values: c.values || {} });
export const restartRequired = (root = ROOT) => !!readJson(stateFile(root), {}).restartRequired;
export function setRestartRequired(root, v) { if (fs.existsSync(pluginsDir(root)) || v) writeJson(stateFile(root), { ...readJson(stateFile(root), {}), restartRequired: !!v, at: new Date().toISOString() }); }
export const restartAck = (root = ROOT) => { setRestartRequired(root, false); return { restartRequired: false }; };

export function expandVars(s, { dir, root, port }) {
  let out = String(s).replace(/\$\{pluginDir\}/g, dir).replace(/\$\{atalayaRoot\}/g, root);
  if (port !== undefined) out = out.replace(/\$\{port\}/g, String(port));
  return out;
}

const valueOf = (f, values) => (values[f.key] !== undefined && values[f.key] !== "" ? values[f.key] : f.default);

function missingOf(root, m, cfg) {
  return (m.config || []).filter((f) => f.required).filter((f) => (f.secret ? !secrets.has(secrets.pluginKey(m.id, f.key), root) : valueOf(f, cfg.values) === undefined || valueOf(f, cfg.values) === "")).map((f) => f.key);
}

function buildErrorOf(root, m) {
  const dir = pluginDir(m.id, root);
  const be = path.join(dir, ".build-error");
  if (fs.existsSync(be)) return fs.readFileSync(be, "utf8").slice(0, 2000) || "Build fallido";
  for (const a of m.mcp.args || []) {
    if (!a.includes("${pluginDir}")) continue;
    const p = expandVars(a, { dir, root });
    if (!fs.existsSync(p)) return `Falta ${path.relative(dir, p)}: el plugin no está compilado (reinstálalo o ejecuta su build)`;
  }
  return null;
}

/** InstalledPlugin del contrato dashboard-plugins-api (sin valores de secretos). */
export function getPlugin(root, id, { catalog, withManual = false } = {}) {
  let m;
  try { m = readManifest(root, id); } catch (e) {
    if (e.code === "NOT_FOUND") throw e;
    return { id, name: id, version: "?", description: "", author: null, tags: [], tools: [], screens: [], status: "error", missing: [], error: e.message, fields: [] };
  }
  const cfg = readConfig(root, id);
  const missing = missingOf(root, m, cfg);
  const error = buildErrorOf(root, m);
  const status = error ? "error" : missing.length ? "unconfigured" : cfg.enabled ? "active" : "inactive";
  const fields = (m.config || []).map((f) => {
    const base = { key: f.key, label: f.label || f.key, type: f.type, required: !!f.required, secret: !!f.secret, ...(f.default !== undefined ? { default: f.default } : {}), ...(f.options ? { options: f.options } : {}), ...(f.help ? { help: f.help } : {}) };
    return f.secret ? { ...base, configured: secrets.has(secrets.pluginKey(id, f.key), root) } : { ...base, value: valueOf(f, cfg.values) };
  });
  const entry = catalog?.plugins?.find((p) => p.id === id);
  const updateAvailable = entry?.latest && compareVersions(entry.latest, m.version) > 0 ? entry.latest : undefined;
  return {
    id, name: m.name, version: m.version, description: m.description || "", author: m.author || null, tags: m.tags || [],
    tools: (m.tools || []).map((t) => ({ name: t.name, description: t.description || "" })),
    ...pa.describe(m, pluginDir(id, root)),
    screens: screensOf(m),
    ...(m.ui?.menu?.texto && screensOf(m).length ? { menu: String(m.ui.menu.texto).slice(0, 30) } : {}),
    status, enabled: cfg.enabled, missing, ...(error ? { error } : {}), ...(updateAvailable ? { updateAvailable } : {}), fields,
    ...(withManual ? { manual: readManual(pluginDir(id, root), m) } : {}),
  };
}

export function list(root = ROOT, opts = {}) {
  return { plugins: installedIds(root).map((id) => getPlugin(root, id, opts)), restartRequired: restartRequired(root) };
}

/** Plugins activos y configurados (los que se registran como servidores MCP). */
export function activePlugins(root = ROOT, opts = {}) {
  const out = [];
  for (const id of installedIds(root)) { try { const p = getPlugin(root, id, opts); if (p.status === "active") out.push(p); } catch {} }
  return out;
}

function afterChange(root, wasActive, id) {
  const now = getPlugin(root, id).status === "active";
  if (wasActive || now) {
    try { syncPermissions(root); } catch {}
    setRestartRequired(root, true);
  }
}

// ---------- configuración ----------
function coerce(f, v) {
  if (f.type === "number") { const n = typeof v === "number" ? v : Number(String(v).trim()); if (String(v).trim() === "" || !Number.isFinite(n)) throw new Error("debe ser un número"); return n; }
  if (f.type === "boolean") { if (typeof v === "boolean") return v; if (/^(true|1|si|sí|yes)$/i.test(String(v))) return true; if (/^(false|0|no)$/i.test(String(v))) return false; throw new Error("debe ser true/false"); }
  const s = String(v);
  if (f.type === "url") { let u; try { u = new URL(s); } catch { throw new Error("URL no válida"); } if (!/^https?:$/.test(u.protocol)) throw new Error("la URL debe ser http(s)"); return s; }
  if (f.type === "select" && !f.options.includes(s)) throw new Error(`debe ser uno de: ${f.options.join(", ")}`);
  return s;
}

/** Aplica `{ values, secrets, unsetSecrets }`. Valida todo antes de escribir nada. */
export function setConfig(root, id, { values = {}, secrets: secs = {}, unsetSecrets = [] } = {}) {
  const m = readManifest(root, id);
  const byKey = Object.fromEntries((m.config || []).map((f) => [f.key, f]));
  const fields = {};
  const cfg = readConfig(root, id);
  const wasActive = getPlugin(root, id).status === "active";
  const nextValues = { ...cfg.values };
  for (const [k, v] of Object.entries(values || {})) {
    const f = byKey[k];
    if (!f) { fields[k] = "campo desconocido"; continue; }
    if (f.secret) { fields[k] = "es un secreto: usa secrets"; continue; }
    if (v === null || v === undefined || v === "") { if (f.required && f.default === undefined) fields[k] = "obligatorio"; else delete nextValues[k]; continue; }
    try { nextValues[k] = coerce(f, v); } catch (e) { fields[k] = e.message; }
  }
  const toSet = {};
  for (const [k, v] of Object.entries(secs || {})) {
    const f = byKey[k];
    if (!f || !f.secret) { fields[k] = f ? "no es un secreto" : "campo desconocido"; continue; }
    if (typeof v !== "string" || !v.length) { fields[k] = "valor vacío (usa unsetSecrets para borrarlo)"; continue; }
    if (/[\r\n]/.test(v)) { fields[k] = "no puede contener saltos de línea"; continue; }
    toSet[k] = v;
  }
  for (const k of unsetSecrets || []) if (!byKey[k]?.secret) fields[k] = "no es un secreto";
  if (Object.keys(fields).length) throw new PluginError("VALIDATION", 400, `Configuración no válida: ${Object.entries(fields).map(([k, v]) => `${k} ${v}`).join("; ")}`, { fields });
  writeConfig(root, id, { ...cfg, values: nextValues });
  for (const [k, v] of Object.entries(toSet)) secrets.set(secrets.pluginKey(id, k), v, root);
  for (const k of unsetSecrets || []) secrets.unset(secrets.pluginKey(id, k), root);
  // Un plugin activado al que le faltan obligatorios queda «Falta configuración» (no se registra su MCP): no se
  // desactiva, para que al completar la configuración pase a activo sin pasos extra.
  afterChange(root, wasActive, id);
  return { ...getPlugin(root, id), restartRequired: restartRequired(root) };
}

/** Lanza NAME_CONFLICT si los agentes/skills de `id` se instalarían con el mismo nombre que los de otro plugin. */
export function assertNoNameConflicts(root, m, { onlyActive = false } = {}) {
  const others = [];
  for (const o of installedIds(root)) {
    if (o === m.id) continue;
    if (onlyActive && getPlugin(root, o).status !== "active") continue;
    try { others.push(readManifest(root, o)); } catch {}
  }
  const c = pa.nameConflicts(m, others);
  if (c.length) throw new PluginError("NAME_CONFLICT", 409, `Conflicto de nombres con otros plugins: ${c.map((x) => `${x.name} (ya lo instala ${x.with})`).join(", ")}`, { conflicts: c });
}

export function enable(root, id) {
  const p = getPlugin(root, id);
  if (p.status === "error") throw new PluginError("PLUGIN_ERROR", 409, `No se puede activar ${id}: ${p.error}`);
  if (p.missing.length) throw new PluginError("NOT_CONFIGURED", 409, `Faltan campos obligatorios: ${p.missing.join(", ")}`, { missing: p.missing });
  assertNoNameConflicts(root, readManifest(root, id), { onlyActive: true });
  if (!p.enabled) { writeConfig(root, id, { ...readConfig(root, id), enabled: true }); afterChange(root, false, id); }
  return { ...getPlugin(root, id), restartRequired: restartRequired(root) };
}

export function disable(root, id) {
  const p = getPlugin(root, id);
  if (p.enabled) { writeConfig(root, id, { ...readConfig(root, id), enabled: false }); afterChange(root, p.status === "active", id); }
  return { ...getPlugin(root, id), restartRequired: restartRequired(root) };
}

// ---------- ejecución ----------
/** Entorno del proceso MCP: variables base mínimas + SOLO las claves de este plugin. */
export function childEnv(root, id, { base = process.env } = {}) {
  const m = readManifest(root, id);
  const cfg = readConfig(root, id);
  const env = {};
  for (const k of BASE_ENV) if (base[k] !== undefined) env[k] = base[k];
  const secretKeys = (m.config || []).filter((f) => f.secret).map((f) => secrets.pluginKey(id, f.key));
  const sv = secrets.pick(secretKeys, root);
  const valueFor = (key) => {
    const f = (m.config || []).find((x) => x.key === key);
    if (!f) return undefined;
    const v = f.secret ? sv[secrets.pluginKey(id, key)] : valueOf(f, cfg.values);
    return v === undefined || v === null ? undefined : String(v);
  };
  const mapping = m.env || Object.fromEntries((m.config || []).map((f) => [secrets.pluginKey(id, f.key), f.key]));
  for (const [name, key] of Object.entries(mapping)) { const v = valueFor(key); if (v !== undefined) env[name] = v; }
  return { env, secretValues: Object.values(sv).filter(Boolean), manifest: m };
}

export function commandOf(root, id, m, args) {
  const dir = pluginDir(id, root);
  const cmd = m.mcp.command === "node" ? process.execPath : expandVars(m.mcp.command, { dir, root });
  return { cmd, args: (args || m.mcp.args || []).map((a) => expandVars(a, { dir, root })), cwd: dir };
}

/** Comando del proceso de pantallas (`ui`): por defecto el mismo ejecutable que el MCP. */
export function uiCommandOf(root, id, m, port) {
  const dir = pluginDir(id, root);
  const raw = m.ui.command || m.mcp.command;
  const cmd = raw === "node" ? process.execPath : expandVars(raw, { dir, root, port });
  return { cmd, args: (m.ui.args || []).map((a) => expandVars(a, { dir, root, port })), cwd: dir };
}

/** `atalaya plugin run <id>`: lanza el MCP con stdio heredado, reenvía señales y propaga el código de salida. */
export function run(root, id, { exit = (c) => process.exit(c) } = {}) {
  const p = getPlugin(root, id);
  if (p.status === "error") throw new PluginError("PLUGIN_ERROR", 409, `Plugin ${id} con error: ${p.error}`);
  const { env, manifest } = childEnv(root, id);
  const { cmd, args, cwd } = commandOf(root, id, manifest);
  const child = spawn(cmd, args, { stdio: "inherit", cwd, env });
  const fwd = (sig) => () => { try { child.kill(sig); } catch {} };
  for (const s of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(s, fwd(s));
  child.on("error", (e) => { process.stderr.write(`atalaya plugin run ${id}: ${e.message}\n`); exit(1); });
  child.on("exit", (code, signal) => exit(code ?? (signal ? 1 : 0)));
  return child;
}

const MAX_OUT = 4096;
export function redact(text, values) {
  let t = String(text || "");
  for (const v of values) if (v && v.length >= 3) t = t.split(v).join("***");
  return t;
}

/** Probar conexión: ejecuta mcp.command con test.args. Devuelve { ok, output } truncado y redactado. */
export function test(root, id) {
  const m = readManifest(root, id);
  if (!m.test?.args) return Promise.resolve({ ok: false, output: "El plugin no declara prueba de conexión (test.args)" });
  const { env, secretValues } = childEnv(root, id);
  const { cmd, args, cwd } = commandOf(root, id, m, m.test.args);
  const timeoutMs = Number(m.test.timeoutMs) > 0 ? Number(m.test.timeoutMs) : 20000;
  return new Promise((resolve) => {
    let out = "";
    let done = false;
    const finish = (ok, extra = "") => {
      if (done) return; done = true;
      let o = redact(out + extra, secretValues).trim();
      if (o.length > MAX_OUT) o = `…${o.slice(-MAX_OUT)}`;
      resolve({ ok, output: o });
    };
    let child;
    try { child = spawn(cmd, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] }); } catch (e) { return finish(false, e.message); }
    const t = setTimeout(() => { try { child.kill("SIGKILL"); } catch {} finish(false, `\nTiempo agotado (${timeoutMs} ms)`); }, timeoutMs);
    child.stdout.on("data", (d) => { out += d; if (out.length > MAX_OUT * 4) out = out.slice(-MAX_OUT * 2); });
    child.stderr.on("data", (d) => { out += d; if (out.length > MAX_OUT * 4) out = out.slice(-MAX_OUT * 2); });
    child.on("error", (e) => { clearTimeout(t); finish(false, `\n${e.message}`); });
    child.on("close", (code) => { clearTimeout(t); finish(code === 0, code === 0 ? "" : `\n(código de salida ${code})`); });
  });
}
