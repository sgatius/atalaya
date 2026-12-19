// Agentes y skills que declara un plugin: validación del manifest y de sus ficheros, y la skill que se instala en
// .claude/skills (claude-sync.mjs). Los agentes se validan y se listan, pero Claude no los instala.
import fs from "node:fs";
import path from "node:path";

export const ARTIFACT_DIR_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const NAME_RE = /^[a-z0-9][a-z0-9-]*$/;


/** Ruta relativa segura: sin absoluta, sin `..`, sin NUL. */
export function safeRel(p) {
  return typeof p === "string" && p.trim() !== "" && !path.isAbsolute(p) && !path.win32.isAbsolute(p) && !p.split(/[\\/]+/).includes("..") && !p.includes("\0");
}

/** Validación estructural (sin disco) de agents/skills/artifacts. Añade errores vía `bad(campo, msg)`. */
export function validateShape(m, bad) {
  if (m.agents !== undefined) {
    if (!Array.isArray(m.agents)) bad("agents", "debe ser lista de rutas a .md");
    else for (const [i, a] of m.agents.entries()) {
      if (!safeRel(a) || !/\.md$/.test(a)) bad(`agents[${i}]`, "ruta relativa a un .md, sin ..");
      else if (!NAME_RE.test(path.basename(a, ".md"))) bad(`agents[${i}]`, "nombre de fichero no válido ([a-z0-9-])");
    }
  }
  if (m.skills !== undefined) {
    if (!Array.isArray(m.skills)) bad("skills", "debe ser lista de carpetas con SKILL.md");
    else for (const [i, s] of m.skills.entries()) {
      if (!safeRel(s)) bad(`skills[${i}]`, "ruta relativa, sin ..");
      else if (!NAME_RE.test(path.basename(s.replace(/[\\/]+$/, "")))) bad(`skills[${i}]`, "nombre de carpeta no válido ([a-z0-9-])");
    }
  }
  if (m.artifacts !== undefined) {
    if (!m.artifacts || typeof m.artifacts !== "object" || Array.isArray(m.artifacts)) bad("artifacts", "debe ser { dir }");
    else if (m.artifacts.dir !== undefined && !ARTIFACT_DIR_RE.test(String(m.artifacts.dir))) bad("artifacts.dir", "nombre de carpeta simple ([a-z0-9._-])");
  }
}

// ---------- frontmatter (subconjunto estricto de YAML) ----------
// Cada línea del frontmatter debe ser `clave: valor` con clave simple y valor escalar simple (texto plano sin
// `: ` ni ` #`, o una cadena entre comillas sin escapes ni comillas internas). Nada de claves entre comillas, `?`,
// `<<`, bloques `|`/`>`, listas, mapas, indentación ni claves duplicadas: el frontmatter instalado lo regenera Atalaya.
const KEY_RE = /^([A-Za-z][A-Za-z0-9_-]*):(?: (.*))?$/;
function parseValue(raw) {
  const v = String(raw ?? "").trim();
  if (v === "") return { error: "valor vacío o multilínea" };
  if (/^"[^"\\]*"$/.test(v) || /^'[^']*'$/.test(v)) return { value: v.slice(1, -1) };
  if (/^["'[\]{}|>&*!%@`#?<,-]/.test(v) || /: |:$| #/.test(v)) return { error: "no es un escalar simple" };
  return { value: v };
}
/** `{ fields, body, errors }` o null si no hay frontmatter. */
export function parseFrontmatter(text) {
  const m = String(text).match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return null;
  const fields = {};
  const errors = [];
  for (const [n, line] of m[1].split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    const k = line.match(KEY_RE);
    if (!k) { errors.push(`línea ${n + 2}: no es «clave: valor» simple`); continue; }
    if (Object.prototype.hasOwnProperty.call(fields, k[1])) { errors.push(`clave duplicada ${k[1]}`); continue; }
    const v = parseValue(k[2]);
    if (v.error) { errors.push(`${k[1]}: ${v.error}`); continue; }
    fields[k[1]] = v.value;
  }
  return { fields, body: m[2], errors };
}
/** Compatibilidad: lectura tolerante de un campo (para describir fichas del catálogo). */
export const splitFrontmatter = parseFrontmatter;
export const scalar = (fm, key) => fm?.fields?.[key];

/** Error si `rel` dentro de `dir` es (o atraviesa) un enlace simbólico, o contiene alguno (carpetas). */
export function assertNoSymlinks(dir, rel) {
  let cur = path.resolve(dir);
  for (const part of rel.replace(/[\\/]+$/, "").split(/[\\/]+/)) {
    cur = path.join(cur, part);
    if (!fs.existsSync(cur) && !fs.lstatSync(cur, { throwIfNoEntry: false })) return;
    if (fs.lstatSync(cur).isSymbolicLink()) throw new Error(`${rel} es o contiene un enlace simbólico (no permitido)`);
  }
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isSymbolicLink()) throw new Error(`${path.relative(dir, p)} es un enlace simbólico (no permitido)`);
    if (e.isDirectory()) walk(p);
  } };
  if (fs.statSync(cur).isDirectory()) walk(cur);
}

function checkAgent(dir, a) {
  assertNoSymlinks(dir, a);
  const f = path.join(dir, a);
  if (!fs.existsSync(f)) throw new Error(`no existe ${a}`);
  const fm = parseFrontmatter(fs.readFileSync(f, "utf8"));
  if (!fm) throw new Error("sin frontmatter YAML");
  if (fm.errors.length) throw new Error(`frontmatter no válido: ${fm.errors.join("; ")}`);
  if (!fm.fields.description) throw new Error("frontmatter sin description");
  if (!fm.fields.mode) throw new Error("frontmatter sin mode");
  return fm;
}
function checkSkill(dir, s) {
  assertNoSymlinks(dir, s);
  const f = path.join(dir, s, "SKILL.md");
  if (!fs.existsSync(f)) throw new Error(`no existe ${s}/SKILL.md`);
  const fm = parseFrontmatter(fs.readFileSync(f, "utf8"));
  if (!fm || fm.errors.length || !fm.fields.name || !fm.fields.description) throw new Error(`SKILL.md sin frontmatter name/description válido${fm?.errors.length ? `: ${fm.errors.join("; ")}` : ""}`);
  return fm;
}

/** Lee y valida el disco: frontmatter estricto, sin symlinks, agentes con description y mode, skills con name y description. */
export function validateFiles(m, dir, bad) {
  for (const [i, a] of (Array.isArray(m.agents) ? m.agents : []).entries()) { if (safeRel(a)) try { checkAgent(dir, a); } catch (e) { bad(`agents[${i}]`, e.message); } }
  for (const [i, s] of (Array.isArray(m.skills) ? m.skills : []).entries()) { if (safeRel(s)) try { checkSkill(dir, s); } catch (e) { bad(`skills[${i}]`, e.message); } }
}

// ---------- nombres instalados ----------
export const agentInstallName = (id, file) => { const n = path.basename(file, ".md"); return n === id ? `plugin-${id}` : `plugin-${id}-${n}`; };
export const skillInstallName = (id, dir) => `plugin-${id}-${path.basename(String(dir).replace(/[\\/]+$/, ""))}`;
export const artifactsDirOf = (m) => m.artifacts?.dir || m.id;
/** Nombres instalados de un manifest (agentes y skills). */
export const installNames = (m) => [...(m.agents || []).filter(safeRel).map((a) => agentInstallName(m.id, a)), ...(m.skills || []).filter(safeRel).map((s) => skillInstallName(m.id, s))];
/** Colisiones de nombres instalados de `m` con otros manifests: `[{ name, with }]`. */
export function nameConflicts(m, others) {
  const mine = new Set(installNames(m));
  const out = [];
  for (const o of others) if (o.id !== m.id) for (const n of installNames(o)) if (mine.has(n)) out.push({ name: n, with: o.id });
  return out;
}
/** Plugins activos cuyo id cuelga de `id` (`id-…`). Con opencode 2.2.6, sus tools (`<otro>_<tool>`, con el guion) no casan con
 * `<id>_*`, así que negarlas en los agentes es solo defensivo. Un id no lleva «_» (ID_RE): la rama `id_…` no se da hoy. */

const yq = (s) => JSON.stringify(String(s));
/** SKILL.md instalado: frontmatter regenerado (name instalado + description). */
export function renderSkill(src, name) {
  const fm = parseFrontmatter(src);
  if (!fm || fm.errors.length) throw new Error("SKILL.md con frontmatter no válido");
  return `---\nname: ${name}\ndescription: ${yq(fm.fields.description || "")}\n---\n${fm.body}`;
}

/** Agentes y skills (nombre instalado + descripción) de un plugin en `dir`. Tolerante a ficheros rotos. */
export function describe(m, dir) {
  const read = (f) => { try { return parseFrontmatter(fs.readFileSync(f, "utf8")); } catch { return null; } };
  return {
    agents: (m.agents || []).filter(safeRel).map((a) => ({ name: agentInstallName(m.id, a), description: scalar(read(path.join(dir, a)), "description") || "" })),
    skills: (m.skills || []).filter(safeRel).map((s) => ({ name: skillInstallName(m.id, s), description: scalar(read(path.join(dir, s, "SKILL.md")), "description") || "" })),
    artifactsDir: artifactsDirOf(m),
  };
}
