// Validación única de plugins del market (market/<id>): contrato plugin-manifest v1 (tools/plugins.mjs →
// validateManifest) + reglas de publicación portadas de atalaya-plugins/scripts (campos obligatorios para el market,
// tools no vacías, frontmatter de agentes/skills, sin secretos ni ficheros prohibidos), PROMPT.md (receta) y versión
// creciente frente a una ref git (`--base`). La usan el market (al listar/instalar), el creador y `atalaya plugin validate`.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { ROOT } from "./root.mjs";
import * as plugins from "./plugins.mjs";
import * as pa from "./plugin-agents.mjs";

export const MARKET = "market";
export const marketDir = (root = ROOT) => path.join(root, MARKET);
/** Carpetas de market/ que son plugins (se ignoran `_template`, ocultas y ficheros). */
export const marketIds = (root = ROOT) => (fs.existsSync(marketDir(root)) ? fs.readdirSync(marketDir(root), { withFileTypes: true })
  .filter((e) => e.isDirectory() && !/^[_.]/.test(e.name)).map((e) => e.name).sort() : []);

export const SECRET_PATTERNS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\b(?:glpat-|ghp_|gho_|github_pat_)[A-Za-z0-9_-]{16,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bxox[abpr]-[A-Za-z0-9-]{10,}/,
  /(?:api[_-]?token|password|secret|passwd)\s*[:=]\s*["']?(?!tu-|your|changeme|<|\$\{|\{env)[A-Za-z0-9+/_\-]{12,}/i,
];
const SKIP_DIRS = new Set(["node_modules", "dist", ".git"]);
const FORBIDDEN_FILES = [/^\.env$/, /^\.env\.(?!example$)/, /\.pem$/, /\.p12$/, /id_rsa/];

function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p); else if (e.isFile()) yield p;
  }
}

const git = (root, args) => {
  const r = spawnSync("git", ["-C", root, ...args], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  return r.status === 0 ? r.stdout : null;
};

/** Reglas de publicación del market que no están en validateManifest. Devuelve lista de errores. */
export function marketRules(m, dir) {
  const e = [];
  const req = (c, msg) => { if (!c) e.push(msg); };
  req(typeof m.description === "string" && m.description.trim(), "description obligatoria");
  req(m.author && typeof m.author.name === "string" && m.author.name.trim(), "author.name obligatorio");
  req(m.runtime && m.runtime.type === "node", "runtime.type obligatorio (node)");
  req(m.mcp && m.mcp.transport === "stdio" && Array.isArray(m.mcp.args), "mcp { transport: stdio, command, args[] } obligatorio");
  for (const f of Array.isArray(m.config) ? m.config : []) req(/^[A-Z][A-Z0-9_]*$/.test(f?.key || ""), `config.key debe ir en MAYÚSCULAS_CON_GUION_BAJO: ${f?.key}`);
  req(m.requirements === undefined || (Array.isArray(m.requirements) && m.requirements.every((r) => typeof r === "string")), "requirements debe ser lista de textos");
  req(Array.isArray(m.tools) && m.tools.length > 0 && m.tools.every((t) => t?.name && t?.description), "tools[] con name y description obligatorio (al menos una)");
  for (const a of Array.isArray(m.agents) ? m.agents : []) {
    if (!pa.safeRel(a)) continue;
    const f = path.join(dir, a);
    if (!fs.existsSync(f)) continue; // ya lo reporta validateManifest
    try { req(pa.scalar(pa.splitFrontmatter(fs.readFileSync(f, "utf8")), "description"), `agents ${a}: falta description en el frontmatter`); } catch {}
  }
  for (const s of Array.isArray(m.skills) ? m.skills : []) {
    if (!pa.safeRel(s)) continue;
    const f = path.join(dir, s, "SKILL.md");
    if (!fs.existsSync(f)) continue;
    try {
      const fm = pa.splitFrontmatter(fs.readFileSync(f, "utf8"));
      req(pa.scalar(fm, "name") === path.basename(s.replace(/[\\/]+$/, "")), `skills ${s}: name del frontmatter debe ser "${path.basename(s)}"`);
      req(pa.scalar(fm, "description"), `skills ${s}: falta description`);
    } catch {}
  }
  return e;
}

/** Ficheros prohibidos o con aspecto de secreto (nunca se muestra el valor). */
export function secretFindings(dir) {
  const e = [];
  for (const file of walk(dir)) {
    const rel = path.relative(dir, file);
    if (FORBIDDEN_FILES.some((r) => r.test(path.basename(file)))) { e.push(`fichero prohibido: ${rel}`); continue; }
    if (fs.statSync(file).size > 2_000_000 || /\.(png|jpe?g|gif|ico|lock|woff2?|ttf)$/.test(file) || path.basename(file) === "package-lock.json") continue;
    if (SECRET_PATTERNS.some((r) => r.test(fs.readFileSync(file, "utf8")))) e.push(`posible secreto en ${rel} (no se muestra el valor)`);
  }
  return e;
}

/** Comprueba que la versión sube si market/<id> cambió respecto a `base` (incluye cambios sin commit). */
export function versionCheck(root, id, version, base) {
  const prev = git(root, ["show", `${base}:${MARKET}/${id}/${plugins.MANIFEST}`]);
  if (prev == null) return null;
  let pv;
  try { pv = JSON.parse(prev).version; } catch { return null; }
  const changed = (git(root, ["diff", "--name-only", base, "--", `${MARKET}/${id}`]) || "").trim()
    || (git(root, ["ls-files", "--others", "--exclude-standard", "--", `${MARKET}/${id}`]) || "").trim();
  if (changed && plugins.compareVersions(version, pv) <= 0) return `hay cambios respecto a ${base} pero la versión no sube (${pv} → ${version})`;
  return null;
}

/**
 * Valida market/<id> (o `dir`). Devuelve `{ id, version, manifest, errors[], warnings[] }`, sin lanzar.
 * `strict`: PROMPT.md obligatorio (error). `base`: ref git para exigir subida de versión.
 */
export function validatePlugin(root = ROOT, id, { dir, base, strict = false } = {}) {
  dir ||= path.join(marketDir(root), id);
  const out = { id, version: null, manifest: null, errors: [], warnings: [] };
  if (!fs.existsSync(path.join(dir, plugins.MANIFEST))) { out.errors.push(`falta ${plugins.MANIFEST}`); return out; }
  let raw;
  try { raw = JSON.parse(fs.readFileSync(path.join(dir, plugins.MANIFEST), "utf8")); } catch (e) { out.errors.push(`${plugins.MANIFEST} no es JSON válido: ${e.message}`); return out; }
  out.version = typeof raw.version === "string" ? raw.version : null;
  try { plugins.validateManifest(raw, { dirName: id, dir }); out.manifest = raw; } catch (e) {
    const f = e.details?.fields;
    if (f && Object.keys(f).length) for (const [k, v] of Object.entries(f)) out.errors.push(`${k} ${v}`);
    else out.errors.push(e.message);
  }
  out.errors.push(...marketRules(raw, dir), ...secretFindings(dir));
  if (!fs.existsSync(path.join(dir, "PROMPT.md"))) (strict ? out.errors : out.warnings).push("falta PROMPT.md (receta para recrear el plugin)");
  if (!fs.existsSync(path.join(dir, "MANUAL.md")) && !out.manifest?.manual) out.warnings.push("falta MANUAL.md (manual de usuario que muestra el dashboard)");
  if (base && out.version) { const v = versionCheck(root, id, out.version, base); if (v) out.errors.push(v); }
  if (out.errors.length) out.manifest = null;
  return out;
}

/** Valida varios plugins del market (todos si `ids` vacío). */
export function validateMarket(root = ROOT, { ids = [], base, strict = false } = {}) {
  const list = ids.length ? ids : marketIds(root);
  const results = list.map((id) => validatePlugin(root, id, { base, strict }));
  return { ok: results.every((r) => !r.errors.length), results };
}
