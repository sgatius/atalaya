// Reglas de generación (dato GLOBAL del fork de Atalaya, FUERA del plugin). Dos ubicaciones (CHG-20261114-team-sync-alcance,
// estados y versión en CHG-20261122-plugin-jira-reglas-version):
// - publicadas (equipo): <atalayaRoot>/config/jira/rules/<id>.md (se sincronizan), con `version` entera que sube al publicar;
// - borradores locales: <atalayaRoot>/.atalaya/jira/rules/<id>.md (no se versionan). Toda regla nueva o clonada nace borrador
//   (versión 1). Editar una publicada crea un borrador con el mismo id que PREVALECE en este Atalaya; la publicada sigue intacta.
// Contrato: changes/CHG-20261111-jira-epicas-desarrollo/contracts/jira-rules.md. El plugin es agnóstico: no trae
// reglas ni nombres de proyecto; solo lee, valida y guarda el esquema.
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";

export const RULES_DIR = path.join("config", "jira", "rules");
export const PERSONAL_RULES_DIR = path.join(".atalaya", "jira", "rules");
const dirOf = (shared: boolean) => (shared ? RULES_DIR : PERSONAL_RULES_DIR);
export const RULE_ID_RE = /^[a-z0-9-]+$/;
export const SOURCE_TYPES = ["Epic", "Story", "Task"] as const;
export const CARDINALITIES = ["una-por-hija", "una-por-origen", "varias-por-origen"] as const;
export const RELATIONS = ["hija", "enlazada"] as const;
export const GENERATORS = ["ia", "analisis-tecnico"] as const;

export class RuleError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export interface Rule {
  id: string;
  name: string;
  description: string;
  /** Tipo de issue de origen (uno) */
  from: (typeof SOURCE_TYPES)[number];
  cardinality: (typeof CARDINALITIES)[number];
  output: string;
  relation: (typeof RELATIONS)[number];
  linkType: string;
  generator: (typeof GENERATORS)[number];
  project: string;
  board: string;
  titlePrefix: string;
  labels: string[];
  /** Campos fijos {<nombre de campo Jira>: <valor>} */
  fields: Record<string, string>;
  /** Cómo debe trabajar el agente (Markdown) */
  instructions: string;
  /** Estructura del contenido de cada issue generada (Markdown) */
  template: string;
  /** Ruta relativa a la raíz de Atalaya */
  file: string;
  /** true = publicada con el equipo (config/jira/rules); false = borrador local (.atalaya/jira/rules). Deriva de la ubicación. */
  shared: boolean;
  /** Versión entera (≥1). Sube sola al publicar; las reglas sin `version` valen 1. */
  version: number;
  /** "published" (config/jira/rules) | "draft" (.atalaya/jira/rules, solo en este Atalaya) */
  status: RuleStatus;
  /** Si es un borrador local que sustituye a una publicada con el mismo id: versión de esa publicada. */
  publishedVersion?: number;
  /** Versión de la regla en el Atalaya del equipo (origin/main, sin fetch) si es MAYOR que la local publicada. */
  teamVersion?: number;
}

export type RuleStatus = "draft" | "published";

export type RuleSummary = Partial<Omit<Rule, "instructions" | "template">> & { id: string; valid: boolean; error?: string };

// ─── YAML mínimo (subconjunto: mapas, listas, listas/mapas en línea, escalares) ─────────────────────────────

type Y = string | Y[] | { [k: string]: Y };

function stripComment(line: string): string {
  let quote = "";
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === quote) quote = "";
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "#" && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i).trimEnd();
  }
  return line.trimEnd();
}

function splitTop(s: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quote = "";
  let depth = 0;
  for (const ch of s) {
    if (quote) {
      if (ch === quote) quote = "";
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "[" || ch === "{") depth++;
    else if (ch === "]" || ch === "}") depth--;
    else if (ch === "," && depth === 0) {
      out.push(cur.trim());
      cur = "";
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** Separa «clave: valor» por el primer «:» fuera de comillas seguido de espacio o fin. */
function splitKey(s: string): [string, string] | null {
  let quote = "";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quote) {
      if (ch === quote) quote = "";
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === ":" && (i === s.length - 1 || s[i + 1] === " ")) return [unq(s.slice(0, i)), s.slice(i + 1).trim()];
  }
  return null;
}

const unq = (s: string) => s.trim().replace(/^(["'])([\s\S]*)\1$/, "$2");

function scalar(v: string): Y {
  const t = v.trim();
  if (t.startsWith("[") && t.endsWith("]")) return splitTop(t.slice(1, -1)).map(scalar);
  if (t.startsWith("{") && t.endsWith("}")) {
    const o: Record<string, Y> = {};
    for (const part of splitTop(t.slice(1, -1))) {
      const kv = splitKey(part);
      if (kv) o[kv[0]] = scalar(kv[1]);
    }
    return o;
  }
  return unq(t);
}

interface Line {
  indent: number;
  text: string;
  n: number;
}

function parseBlock(lines: Line[], i: number, indent: number): [Y, number] {
  if (i >= lines.length) return ["", i];
  if (lines[i].text.startsWith("- ") || lines[i].text === "-") {
    const list: Y[] = [];
    while (i < lines.length && lines[i].indent === indent && (lines[i].text.startsWith("- ") || lines[i].text === "-")) {
      const rest = lines[i].text.slice(1).trim();
      const childIndent = indent + 2;
      if (!rest) {
        const [v, next] = i + 1 < lines.length && lines[i + 1].indent > indent ? parseBlock(lines, i + 1, lines[i + 1].indent) : ["", i + 1];
        list.push(v);
        i = next;
        continue;
      }
      const kv = splitKey(rest);
      if (kv && !rest.startsWith("[") && !rest.startsWith("{")) {
        // elemento mapa: la primera clave en la línea del guion y el resto indentado
        const sub: Line[] = [{ indent: childIndent, text: rest, n: lines[i].n }];
        let j = i + 1;
        while (j < lines.length && lines[j].indent > indent) sub.push(lines[j++]);
        const [v] = parseBlock(sub, 0, childIndent);
        list.push(v);
        i = j;
      } else {
        list.push(scalar(rest));
        i++;
      }
    }
    return [list, i];
  }
  const obj: Record<string, Y> = {};
  while (i < lines.length && lines[i].indent === indent) {
    const kv = splitKey(lines[i].text);
    if (!kv) throw new RuleError(400, `línea ${lines[i].n}: se esperaba «clave: valor»`);
    const [k, v] = kv;
    if (v) {
      obj[k] = scalar(v);
      i++;
    } else if (i + 1 < lines.length && lines[i + 1].indent > indent) {
      const [val, next] = parseBlock(lines, i + 1, lines[i + 1].indent);
      obj[k] = val;
      i = next;
    } else if (i + 1 < lines.length && lines[i + 1].indent === indent && lines[i + 1].text.startsWith("- ")) {
      const [val, next] = parseBlock(lines, i + 1, indent);
      obj[k] = val;
      i = next;
    } else {
      obj[k] = "";
      i++;
    }
  }
  if (i < lines.length && lines[i].indent > indent) throw new RuleError(400, `línea ${lines[i].n}: indentación inesperada`);
  return [obj, i];
}

export function parseYaml(src: string): Y {
  const lines: Line[] = [];
  src.replace(/\r\n/g, "\n").split("\n").forEach((raw, idx) => {
    if (/\t/.test(raw.match(/^\s*/)![0])) throw new RuleError(400, `línea ${idx + 1}: usa espacios, no tabuladores`);
    const t = stripComment(raw);
    if (!t.trim()) return;
    lines.push({ indent: t.length - t.trimStart().length, text: t.trim(), n: idx + 1 });
  });
  if (!lines.length) return {};
  const [v, i] = parseBlock(lines, 0, lines[0].indent);
  if (i < lines.length) throw new RuleError(400, `línea ${lines[i].n}: estructura no reconocida`);
  return v;
}

// ─── Regla ────────────────────────────────────────────────────────────────────

const str = (v: Y | undefined) => (typeof v === "string" ? v.trim() : "");
const list = (v: Y | undefined) => (Array.isArray(v) ? v.map((x) => str(x)).filter(Boolean) : typeof v === "string" && v.trim() ? [v.trim()] : []);
const norm = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();

/** Tipo de origen canónico (Epic|Story|Task) desde nombres en inglés o español; "" si no se reconoce. */
export function sourceType(t: string): Rule["from"] | "" {
  const n = norm(t || "");
  if (["epic", "epica"].includes(n)) return "Epic";
  if (["story", "historia", "hu", "user story", "historia de usuario"].includes(n)) return "Story";
  if (["task", "tarea"].includes(n)) return "Task";
  return "";
}

const INSTR_RE = /^##\s+Instrucciones\s*$/i;
const TPL_RE = /^##\s+Plantilla\s*$/i;

/** Cuerpo: `## Instrucciones` … `## Plantilla` … (la plantilla puede tener sus propias secciones `##`). */
function splitBody(body: string): { instructions: string; template: string } {
  const lines = body.split("\n");
  let fence = false;
  let iI = -1;
  let iT = -1;
  lines.forEach((l, i) => {
    if (/^(```|~~~)/.test(l)) fence = !fence;
    if (fence) return;
    if (iI < 0 && iT < 0 && INSTR_RE.test(l)) iI = i;
    else if (iT < 0 && TPL_RE.test(l)) iT = i;
  });
  const instructions = iI < 0 ? "" : lines.slice(iI + 1, iT < 0 ? lines.length : iT).join("\n").trim();
  const template = iT < 0 ? "" : lines.slice(iT + 1).join("\n").trim();
  return { instructions, template };
}

type RuleInput = Partial<Record<keyof Rule, unknown>>;

/** Valida y normaliza una regla a partir de valores sueltos (front-matter o formulario). */
export function normalizeRule(id: string, y: RuleInput, file = "", shared = file.startsWith("config/")): Rule {
  const err = (m: string) => new RuleError(400, `regla ${id || "(sin id)"}: ${m}`);
  if (!RULE_ID_RE.test(id || "")) throw err("«id» obligatorio ([a-z0-9-])");
  const s = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
  if (y.id !== undefined && s(y.id) && s(y.id) !== id) throw err(`el id («${s(y.id)}») no coincide con el fichero`);
  const name = s(y.name);
  if (!name) throw err("«name» obligatorio");
  if (Array.isArray(y.from) && y.from.length !== 1) throw err("«from» debe ser un único tipo de origen (Epic | Story | Task)");
  const from = sourceType(Array.isArray(y.from) ? s(y.from[0]) : s(y.from));
  if (!from) throw err("«from» obligatorio: Epic | Story | Task (un solo tipo)");
  const cardinality = s(y.cardinality) as Rule["cardinality"];
  if (!CARDINALITIES.includes(cardinality)) throw err(`«cardinality» debe ser ${CARDINALITIES.join(" | ")}`);
  const output = s(y.output);
  if (!output) throw err("«output» obligatorio (tipo de issue generado)");
  if (/^(sub-?task|subtarea|sub-?tarea)s?$/i.test(output)) throw err("no se generan subtareas");
  const relation = (s(y.relation) || "enlazada") as Rule["relation"];
  if (!RELATIONS.includes(relation)) throw err(`«relation» debe ser ${RELATIONS.join(" | ")}`);
  const generator = s(y.generator) as Rule["generator"];
  if (!GENERATORS.includes(generator)) throw err(`«generator» debe ser ${GENERATORS.join(" | ")}`);
  const project = s(y.project).toUpperCase();
  if (project && !/^[A-Z][A-Z0-9_]*$/.test(project)) throw err("«project» debe ser una clave de proyecto Jira");
  const board = s(y.board);
  if (board && !/^\d+$/.test(board)) throw err("«board» debe ser el id numérico del tablero");
  const fields: Record<string, string> = {};
  if (y.fields !== undefined && y.fields !== "" && y.fields !== null) {
    if (typeof y.fields !== "object" || Array.isArray(y.fields)) throw err("«fields» debe ser un mapa {<campo Jira>: <valor>}");
    for (const [k, v] of Object.entries(y.fields as Record<string, unknown>)) {
      const key = k.trim();
      if (!key) continue;
      if (v && typeof v === "object" && !Array.isArray(v)) throw err(`«fields.${key}» debe ser un valor, no un mapa`);
      fields[key] = Array.isArray(v) ? v.map(s).filter(Boolean).join(", ") : s(v);
    }
  }
  const labels = Array.isArray(y.labels) ? y.labels.map(s).filter(Boolean) : s(y.labels) ? s(y.labels).split(",").map((x) => x.trim()).filter(Boolean) : [];
  const instructions = typeof y.instructions === "string" ? y.instructions.replace(/\r\n/g, "\n").trim() : "";
  const template = typeof y.template === "string" ? y.template.replace(/\r\n/g, "\n").trim() : "";
  if (!template) throw err("«Plantilla» obligatoria (estructura del contenido de cada issue)");
  if (instructions.split("\n").some((l) => TPL_RE.test(l))) throw err("las instrucciones no pueden contener una línea «## Plantilla»");
  const vs = s(y.version);
  if (vs && !/^[1-9]\d{0,5}$/.test(vs)) throw err("«version» debe ser un entero ≥ 1");
  const version = vs ? Number(vs) : 1;
  return {
    id, name, description: s(y.description), from, cardinality, output, relation, linkType: s(y.linkType) || "Relates", generator,
    project, board, titlePrefix: s(y.titlePrefix), labels: [...new Set(labels)], fields, instructions, template, file, shared,
    version, status: shared ? "published" : "draft",
  };
}

/** Valida y normaliza una regla (texto completo del .md). Lanza RuleError con el motivo. */
export function parseRule(id: string, text: string, file = "", shared = file.startsWith("config/")): Rule {
  const src = text.replace(/\r\n/g, "\n");
  const fm = /^---\n([\s\S]*?)\n---\n?/.exec(src);
  if (!fm) throw new RuleError(400, `regla ${id}: falta el front-matter YAML (--- … ---)`);
  const y = parseYaml(fm[1]);
  if (!y || typeof y !== "object" || Array.isArray(y)) throw new RuleError(400, `regla ${id}: el front-matter debe ser un mapa`);
  const { instructions, template } = splitBody(src.slice(fm[0].length));
  return normalizeRule(id, { ...y, from: Array.isArray(y.from) ? list(y.from) : str(y.from as Y), instructions, template } as RuleInput, file, shared);
}

/** Escalar YAML: entre comillas si hace falta para que parseYaml lo lea igual. */
function q(v: string): string {
  if (v && /^[^\s"'\[\]{},#:&*!|>%@`-][^:#\[\]{},"']*$/.test(v) && !/\s$/.test(v)) return v;
  if (!v.includes('"')) return `"${v}"`;
  if (!v.includes("'")) return `'${v}'`;
  throw new RuleError(400, `valor con comillas simples y dobles no admitido: ${v}`);
}

/** Texto .md canónico de una regla. */
export function renderRule(r: Rule): string {
  const fm = [
    `id: ${r.id}`,
    `name: ${q(r.name)}`,
    `version: ${r.version || 1}`,
    ...(r.description ? [`description: ${q(r.description)}`] : []),
    `from: ${r.from}`,
    `cardinality: ${r.cardinality}`,
    `output: ${q(r.output)}`,
    `relation: ${r.relation}`,
    `linkType: ${q(r.linkType)}`,
    `generator: ${r.generator}`,
    `project: ${r.project}`,
    `board: ${r.board}`,
    ...(r.titlePrefix ? [`titlePrefix: ${q(r.titlePrefix)}`] : []),
    `labels: [${r.labels.map(q).join(", ")}]`,
    ...(Object.keys(r.fields).length ? ["fields:", ...Object.entries(r.fields).map(([k, v]) => `  ${q(k)}: ${q(v)}`)] : ["fields: {}"]),
  ];
  return `---\n${fm.join("\n")}\n---\n## Instrucciones\n\n${r.instructions}\n\n## Plantilla\n\n${r.template}\n`;
}

function checkRuleId(id: string): string {
  if (!RULE_ID_RE.test(id || "") || id.includes("..")) throw new RuleError(400, "id de regla no válido ([a-z0-9-])");
  return id;
}

const relFile = (id: string, shared = true) => path.join(dirOf(shared), `${id}.md`).split(path.sep).join("/");
const absFile = (root: string, id: string, shared: boolean) => path.join(root, dirOf(shared), `${id}.md`);
const exists = (f: string) => fs.access(f).then(() => true, () => false);

/** Qué copias hay de una regla: publicada (config/jira/rules) y/o borrador local (.atalaya/jira/rules). */
async function copies(root: string, id: string): Promise<{ pub: boolean; draft: boolean }> {
  const [pub, draft] = await Promise.all([exists(absFile(root, id, true)), exists(absFile(root, id, false))]);
  return { pub, draft };
}

async function readCopy(root: string, id: string, shared: boolean): Promise<Rule> {
  const text = await fs.readFile(absFile(root, id, shared), "utf8");
  return parseRule(id, text, relFile(id, shared), shared);
}

/** `version:` de primer nivel de un .md de regla (1 si no tiene o no es válida). */
export function versionOf(text: string): number {
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(String(text || ""));
  const m = fm && /^version:\s*["']?(\d+)["']?\s*(?:#.*)?$/m.exec(fm[1]);
  const n = m ? Number(m[1]) : 1;
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

/**
 * Versión de la regla en el Atalaya del equipo: `origin/main:config/jira/rules/<id>.md` (la ref que ya trajo team-sync;
 * NUNCA hace fetch ni pull). null si no hay git, remoto, ref o fichero. `ATALAYA_JIRA_RULES_TEAM_REF` cambia la ref (tests).
 */
export function teamVersion(root: string, id: string): Promise<number | null> {
  checkRuleId(id);
  const ref = process.env.ATALAYA_JIRA_RULES_TEAM_REF || "origin/main";
  return new Promise((resolve) => {
    try {
      execFile("git", ["-C", root, "show", `${ref}:config/jira/rules/${id}.md`], { timeout: 4000, windowsHide: true, maxBuffer: 1 << 20 },
        (err, stdout) => resolve(err ? null : versionOf(String(stdout))));
    } catch {
      resolve(null);
    }
  });
}

/** Añade publishedVersion (borrador sobre publicada) y teamVersion (si el equipo tiene una versión mayor). */
async function decorate<T extends { id: string; status?: RuleStatus; version?: number; publishedVersion?: number; teamVersion?: number }>(
  root: string, r: T, pub: boolean, pubVersion: number | null, team = true
): Promise<T> {
  if (r.status === "draft" && pub && pubVersion !== null) r.publishedVersion = pubVersion;
  if (team) {
    const tv = await teamVersion(root, r.id);
    const local = pubVersion ?? 0;
    if (tv !== null && tv > local) r.teamVersion = tv;
  }
  return r;
}

/**
 * Regla efectiva en este Atalaya: el borrador local prevalece sobre la publicada con el mismo id (la del equipo sigue
 * intacta). `which` = "published" | "draft" lee una copia concreta.
 */
export async function readRule(root: string, id: string, which: "effective" | "published" | "draft" = "effective"): Promise<Rule> {
  checkRuleId(id);
  const c = await copies(root, id);
  const useDraft = which === "draft" ? c.draft : which === "published" ? false : c.draft;
  const avail = which === "published" ? c.pub : which === "draft" ? c.draft : c.pub || c.draft;
  if (!avail) throw new RuleError(404, `No existe la regla ${id} (${relFile(id)} ni ${relFile(id, false)})`);
  const rule = await readCopy(root, id, !useDraft);
  let pubVersion: number | null = null;
  if (c.pub) pubVersion = useDraft ? versionOf(await fs.readFile(absFile(root, id, true), "utf8").catch(() => "")) : rule.version;
  return decorate(root, rule, c.pub, pubVersion);
}

/** Todas las reglas (una por id: el borrador local prevalece; resumen sin instrucciones ni plantilla); inválidas con `valid:false`. */
export async function listRules(root: string): Promise<{ rules: RuleSummary[] }> {
  const ids = new Set<string>();
  for (const shared of [true, false]) {
    let names: string[] = [];
    try { names = (await fs.readdir(path.join(root, dirOf(shared)))).filter((f) => f.endsWith(".md")); } catch { continue; }
    for (const n of names) { const id = n.replace(/\.md$/, ""); if (RULE_ID_RE.test(id)) ids.add(id); }
  }
  const rules: RuleSummary[] = [];
  for (const id of [...ids].sort()) {
    const c = await copies(root, id);
    try {
      const { instructions: _i, template: _t, ...rest } = await readRule(root, id);
      rules.push({ ...rest, valid: true });
    } catch (e) {
      const shared = !c.draft;
      const pubVersion = c.pub ? versionOf(await fs.readFile(absFile(root, id, true), "utf8").catch(() => "")) : null;
      rules.push(await decorate(root, { id, file: relFile(id, shared), shared, status: shared ? "published" : "draft", valid: false, error: (e as Error).message } as RuleSummary, c.pub, pubVersion));
    }
  }
  return { rules };
}

async function writeAtomic(abs: string, text: string): Promise<void> {
  await fs.mkdir(path.dirname(abs), { recursive: true });
  const tmp = `${abs}.tmp-${process.pid}-${randomUUID()}`;
  await fs.writeFile(tmp, text);
  await fs.rename(tmp, abs);
}

/** Valida, renderiza (ida y vuelta) y escribe una regla en su ubicación. */
async function writeRule(root: string, id: string, input: RuleInput, shared: boolean, version: number): Promise<Rule> {
  const rule = normalizeRule(id, { ...input, version }, relFile(id, shared), shared);
  const text = renderRule(rule);
  parseRule(id, text, rule.file, shared); // ida y vuelta: lo guardado se puede leer
  await writeAtomic(absFile(root, id, shared), text);
  return rule;
}

/**
 * Guarda una regla SIEMPRE como borrador local (.atalaya/jira/rules): `originalId` ausente = alta (409 si el id ya existe,
 * nace con versión 1); igual a `id` = editar (si solo existe la publicada se crea el borrador con su versión y la del
 * equipo no se toca); distinto = renombrar (solo borradores sin publicar). `shared`, `status` y `version` del cuerpo se ignoran:
 * se publica con publishRule.
 */
export async function saveRule(root: string, input: RuleInput & { originalId?: unknown }): Promise<Rule> {
  const id = checkRuleId(String(input.id ?? "").trim());
  const original = input.originalId ? checkRuleId(String(input.originalId)) : "";
  const { shared: _s, status: _st, version: _v, publishedVersion: _p, teamVersion: _t, file: _f, ...data } = input as RuleInput & Record<string, unknown>;
  let version = 1;
  if (!original) {
    const c = await copies(root, id);
    if (c.pub || c.draft) throw new RuleError(409, `Ya existe una regla con id ${id}`);
  } else {
    const prev = await copies(root, original);
    if (!prev.pub && !prev.draft) throw new RuleError(404, `No existe la regla ${original}`);
    if (original !== id) {
      if (prev.pub) throw new RuleError(400, `La regla ${original} está publicada: no se puede renombrar (usa «Clonar»)`);
      const c = await copies(root, id);
      if (c.pub || c.draft) throw new RuleError(409, `Ya existe una regla con id ${id}`);
    }
    version = versionOf(await fs.readFile(absFile(root, original, !prev.draft), "utf8"));
  }
  const rule = await writeRule(root, id, data, false, version);
  if (original && original !== id) await fs.rm(absFile(root, original, false), { force: true });
  return (await readRule(root, id).catch(() => rule));
}

/**
 * Publica el borrador local: lo escribe en config/jira/rules (versión = publicada + 1, o la del borrador si es la
 * primera publicación) y borra el borrador. Se compartirá con el equipo en la siguiente sincronización de Atalaya.
 */
export async function publishRule(root: string, id: string): Promise<Rule> {
  checkRuleId(id);
  const c = await copies(root, id);
  if (!c.draft) throw new RuleError(c.pub ? 409 : 404, c.pub ? `La regla ${id} ya está publicada y no tiene borrador` : `No existe la regla ${id}`);
  const draft = await readCopy(root, id, false);
  const version = c.pub ? versionOf(await fs.readFile(absFile(root, id, true), "utf8")) + 1 : draft.version;
  const { file: _f, shared: _s, status: _st, version: _v, ...data } = draft;
  await writeRule(root, id, data, true, version);
  await fs.rm(absFile(root, id, false), { force: true });
  return readRule(root, id);
}

/** Descarta el borrador local de una regla publicada (vuelve a usarse la del equipo). */
export async function discardDraft(root: string, id: string): Promise<Rule> {
  checkRuleId(id);
  const c = await copies(root, id);
  if (!c.draft) throw new RuleError(404, `La regla ${id} no tiene borrador`);
  if (!c.pub) throw new RuleError(409, `La regla ${id} no está publicada: bórrala si ya no la quieres`);
  await fs.rm(absFile(root, id, false), { force: true });
  return readRule(root, id);
}

/** Id a partir de un nombre: minúsculas, sin tildes, [a-z0-9-]. */
export function slugRuleId(name: string): string {
  const s = String(name || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "");
  return s || "regla";
}

/** Clona la regla (la efectiva) con un nombre nuevo: id derivado y único, nace borrador con versión 1. */
export async function cloneRule(root: string, id: string, name: string): Promise<Rule> {
  checkRuleId(id);
  const newName = String(name || "").trim();
  if (!newName) throw new RuleError(400, "Indica el nombre de la regla nueva");
  const src = await readRule(root, id);
  const base = slugRuleId(newName);
  let newId = "";
  for (let n = 1; n < 1000 && !newId; n++) {
    const cand = n > 1 ? `${base}-${n}` : base;
    const c = await copies(root, cand);
    if (!c.pub && !c.draft) newId = cand;
  }
  if (!newId) throw new RuleError(409, "No se encontró un id libre");
  const { id: _id, file: _f, shared: _s, status: _st, version: _v, publishedVersion: _p, teamVersion: _t, ...data } = src;
  await writeRule(root, newId, { ...data, name: newName }, false, 1);
  return readRule(root, newId);
}

/** Borra la regla entera (publicada y borrador local). Para quitar solo el borrador: discardDraft. */
export async function deleteRule(root: string, id: string): Promise<{ id: string; deleted: boolean }> {
  checkRuleId(id);
  const c = await copies(root, id);
  if (!c.pub && !c.draft) throw new RuleError(404, `No existe la regla ${id}`);
  for (const shared of [true, false]) if (shared ? c.pub : c.draft) await fs.unlink(absFile(root, id, shared));
  return { id, deleted: true };
}

/** Reglas cuyo tipo de origen coincide con el tipo de issue (en inglés o español). */
export function rulesFor<T extends { from?: string; valid?: boolean }>(rules: T[], issueType: string): T[] {
  const t = sourceType(issueType);
  return t ? rules.filter((r) => r.valid !== false && r.from === t) : [];
}
