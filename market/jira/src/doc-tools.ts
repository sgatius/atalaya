// Cambios documentales (kind: doc) en el plugin: tool MCP jira_propose y lectura de propuestas de
// changes/<id>/proposals/<KEY>.json. Contrato: changes/CHG-20261108-jira-cambios-ia/contracts/doc-change.md.
// El plugin solo LEE propuestas y ESCRIBE propuestas nuevas (jira_propose); aprobar/rechazar va por el dashboard.
import { createHash, randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Mirror } from "./mirror/sync.js";
import { DRAFT_KEY, draftSlug, formatLink, parseLink, renderDraft, type DraftLink } from "./mirror/format.js";
import { RuleError, listRules, readRule } from "./rules.js";

export const CHANGE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
export const ISSUE_KEY_RE = /^[A-Z][A-Z0-9]+-\d+$/;
/** Prefijo de `file` en las propuestas: ruta relativa a la raíz de Atalaya. */
export const MIRROR_PREFIX = ".atalaya/jira/";

const CLOSED = new Set(["delivered", "cancelled"]);

export class DocError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export interface DocChange {
  id: string;
  kind?: string;
  /** "generate" = generación de borradores en el Espejo con una regla (config/jira/rules) */
  intent?: string;
  rule?: string;
  board?: string;
  projects?: string[];
  state: string;
  title?: string;
  issues?: string[];
  session?: string;
  source?: string;
}

export interface Proposal {
  key: string;
  status: "pending" | "approved" | "rejected";
  createdAt: string;
  file: string;
  baseHash: string;
  proposed: string;
  summary: string;
  structure?: { op: string; summary?: string; type?: string }[];
  decidedAt?: string;
}

export const sha256 = (t: string) => createHash("sha256").update(t, "utf8").digest("hex");

export function checkChangeId(id: string): string {
  if (!CHANGE_ID_RE.test(id || "")) throw new DocError(400, "id de cambio no válido");
  return id;
}
export function checkIssueKey(key: string): string {
  const k = String(key || "").toUpperCase();
  if (!ISSUE_KEY_RE.test(k)) throw new DocError(400, "clave de issue no válida");
  return k;
}

const changeDir = (root: string, id: string) => {
  const base = path.resolve(root, "changes");
  const d = path.resolve(base, checkChangeId(id));
  if (path.dirname(d) !== base) throw new DocError(400, "id de cambio no válido");
  return d;
};

export async function readDocChange(root: string, id: string): Promise<DocChange> {
  let c: DocChange;
  try {
    c = JSON.parse(await fs.readFile(path.join(changeDir(root, id), "change.json"), "utf8"));
  } catch (e) {
    if (e instanceof DocError) throw e;
    throw new DocError(404, `No existe el cambio ${id}`);
  }
  if (c.kind !== "doc") throw new DocError(400, `${id} no es un cambio documental`);
  return c;
}

export async function listProposals(root: string, id: string): Promise<Proposal[]> {
  const d = path.join(changeDir(root, id), "proposals");
  let files: string[] = [];
  try {
    files = (await fs.readdir(d)).filter((f) => f.endsWith(".json")).sort();
  } catch {
    return [];
  }
  const out: Proposal[] = [];
  for (const f of files) {
    try {
      out.push(JSON.parse(await fs.readFile(path.join(d, f), "utf8")));
    } catch {
      /* propuesta corrupta: se ignora */
    }
  }
  return out;
}

async function docChanges(root: string): Promise<DocChange[]> {
  let ids: string[] = [];
  try {
    ids = await fs.readdir(path.join(root, "changes"));
  } catch {
    return [];
  }
  const out: DocChange[] = [];
  for (const id of ids) {
    if (!CHANGE_ID_RE.test(id)) continue;
    try {
      out.push(await readDocChange(root, id));
    } catch {
      /* no es doc */
    }
  }
  return out;
}

/** Propuesta pendiente más reciente de una clave en todos los cambios doc no cancelados. */
export async function findProposal(root: string, key: string): Promise<{ change: string; proposal: Proposal } | null> {
  const k = checkIssueKey(key);
  let best: { change: string; proposal: Proposal } | null = null;
  for (const c of await docChanges(root)) {
    if (CLOSED.has(c.state) || !(c.issues || []).includes(k)) continue;
    const p = (await listProposals(root, c.id)).find((x) => x.key === k && x.status === "pending");
    if (p && (!best || (p.createdAt || "") > (best.proposal.createdAt || ""))) best = { change: c.id, proposal: p };
  }
  return best;
}

/** { [key]: changeId } con propuesta pendiente (insignias «IA»). */
export async function pendingIndex(root: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const best: Record<string, string> = {};
  for (const c of await docChanges(root)) {
    if (CLOSED.has(c.state)) continue;
    for (const p of await listProposals(root, c.id)) {
      if (p.status !== "pending" || !(c.issues || []).includes(p.key)) continue;
      if (!out[p.key] || (p.createdAt || "") > best[p.key]) {
        out[p.key] = c.id;
        best[p.key] = p.createdAt || "";
      }
    }
  }
  return out;
}

/** Cambios documentales de una issue (sección «Cambios de Atalaya» del modal), más recientes primero. */
export async function docChangesOf(root: string, key: string): Promise<{ id: string; state: string; title: string; runsHash: string; proposal: string | null }[]> {
  const k = checkIssueKey(key);
  const out: { id: string; state: string; title: string; runsHash: string; proposal: string | null; updated: string }[] = [];
  for (const c of await docChanges(root)) {
    if (!(c.issues || []).includes(k)) continue;
    const p = (await listProposals(root, c.id)).find((x) => x.key === k);
    out.push({ id: c.id, state: c.state, title: c.title || "", runsHash: `#/runs/chg:${c.id}`, proposal: p?.status ?? null, updated: (c as { updated?: string }).updated || "" });
  }
  return out.sort((a, b) => b.updated.localeCompare(a.updated)).map(({ updated: _u, ...r }) => r);
}

/** Ruta relativa al espejo a partir de `file` (`.atalaya/jira/<ruta>.md`), sin `..` ni rutas absolutas. */
export function mirrorRel(file: string): string {
  const f = String(file || "").replace(/\\/g, "/");
  if (!f.startsWith(MIRROR_PREFIX) || !f.endsWith(".md") || f.split("/").includes("..") || path.isAbsolute(f)) throw new DocError(400, "ruta fuera del espejo .atalaya/jira");
  return f.slice(MIRROR_PREFIX.length);
}

export interface ProposeInput {
  change: string;
  key: string;
  proposed: string;
  summary: string;
  structure?: { op: string; summary?: string; type?: string }[];
}

/** Escribe changes/<id>/proposals/<KEY>.json (pending). No toca el espejo ni Jira. Sustituye la anterior. */
export async function propose(root: string, mirror: Pick<Mirror, "locate" | "read">, input: ProposeInput): Promise<Proposal> {
  const c = await readDocChange(root, input.change);
  if (c.state === "delivered" || c.state === "cancelled") throw new DocError(409, `El cambio ${c.id} está cerrado (${c.state})`);
  const key = checkIssueKey(input.key);
  if (!(c.issues || []).includes(key)) throw new DocError(400, `${key} no pertenece al cambio ${c.id}`);
  if (typeof input.proposed !== "string" || !input.proposed.trim()) throw new DocError(400, "proposed obligatorio");
  const loc = await mirror.locate(key);
  if (!loc) throw new DocError(404, `${key} no está en el espejo: bájala antes con jira_mirror_pull`);
  const file = MIRROR_PREFIX + loc.file.replace(/\\/g, "/");
  mirrorRel(file);
  const current = (await mirror.read(loc.file)).text;
  const p: Proposal = {
    key,
    status: "pending",
    createdAt: new Date().toISOString(),
    file,
    baseHash: sha256(current),
    proposed: input.proposed.replace(/\r\n/g, "\n"),
    summary: String(input.summary || "").slice(0, 1000),
    ...(Array.isArray(input.structure) ? { structure: input.structure.slice(0, 100) } : {}),
  };
  const d = path.join(changeDir(root, c.id), "proposals");
  await fs.mkdir(d, { recursive: true });
  const out = path.join(d, `${key}.json`);
  const tmp = `${out}.tmp-${process.pid}-${Date.now()}`;
  await fs.writeFile(tmp, JSON.stringify(p, null, 2) + "\n");
  await fs.rename(tmp, out);
  return p;
}

// ─── Generación de borradores (jira_draft_write) ────────────────────────────────────────────────────────────

export interface DraftWriteInput {
  change: string;
  type: string;
  parent?: string;
  board?: string;
  summary: string;
  body: string;
  /** Claves (se enlazan con el linkType de la regla) o `<tipo>:<clave>` */
  links?: string[];
  fields?: Record<string, string>;
  labels?: string[];
  /** Por defecto, la del cambio */
  rule?: string;
}

export interface DraftRecord {
  file: string;
  type: string;
  summary: string;
  parent?: string;
  rule: string;
  /** Versión de la regla usada al generar (2.17.0) */
  ruleVersion?: number;
  createdAt: string;
}

/** Cola en proceso por fichero drafts.json: serializa leer-añadir-escribir (escrituras concurrentes sin pérdidas). */
const draftQueues = new Map<string, Promise<unknown>>();
function serialized<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = draftQueues.get(key) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  const tail = next.catch(() => undefined);
  draftQueues.set(key, tail);
  tail.then(() => { if (draftQueues.get(key) === tail) draftQueues.delete(key); });
  return next;
}

const draftsFile = (root: string, id: string) => path.join(changeDir(root, id), "drafts.json");

export async function listDrafts(root: string, id: string): Promise<DraftRecord[]> {
  try {
    const v = JSON.parse(await fs.readFile(draftsFile(root, id), "utf8"));
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

async function writeAtomic(file: string, text: string): Promise<void> {
  const tmp = `${file}.tmp-${process.pid}-${randomUUID()}`;
  await fs.writeFile(tmp, text);
  await fs.rename(tmp, file);
}

/**
 * Escribe un borrador `key: NUEVA` en la ruta canónica del Espejo (nunca sobrescribe: slug -2, -3…) y lo registra en
 * changes/<id>/drafts.json. Aplica campos fijos, etiquetas, tipo de enlace y prefijo de la regla. No toca Jira.
 */
export async function writeDraft(root: string, mirror: Pick<Mirror, "locate" | "root">, input: DraftWriteInput): Promise<DraftRecord> {
  const c = await readDocChange(root, input.change);
  if (c.intent !== "generate") throw new DocError(400, `${c.id} no es un cambio de generación (intent: generate)`);
  if (CLOSED.has(c.state)) throw new DocError(409, `El cambio ${c.id} está cerrado (${c.state})`);
  const ruleId = String(input.rule || c.rule || "");
  if (input.rule && c.rule && input.rule !== c.rule) throw new DocError(400, `El cambio ${c.id} usa la regla ${c.rule}`);
  let rule;
  try {
    rule = await readRule(root, ruleId);
  } catch (e) {
    if (e instanceof RuleError) throw new DocError(e.status, e.message);
    throw e;
  }
  const type = String(input.type || "").trim();
  if (!type) throw new DocError(400, "type obligatorio");
  if (/^(sub-?task|subtarea|sub-?tarea)s?$/i.test(type)) throw new DocError(400, "no se generan subtareas");
  const summary = String(input.summary || "").replace(/\s+/g, " ").trim();
  if (!summary) throw new DocError(400, "summary obligatorio");
  const body = String(input.body || "").replace(/\r\n/g, "\n");
  if (/^##\s+Tareas\s*$/im.test(body)) throw new DocError(400, "un borrador no admite la sección «Tareas» (sin subtareas)");
  if (/^---\s*$/m.test(body.split("\n")[0] || "")) throw new DocError(400, "body es solo el cuerpo (sin front-matter)");
  const parent = input.parent ? checkIssueKey(input.parent) : "";
  const links: DraftLink[] = [];
  for (const raw of input.links || []) {
    const s = String(raw).trim();
    const l = /^[A-Za-z][A-Za-z0-9_]*-\d+$/.test(s) ? { type: rule.linkType, key: s.toUpperCase() } : parseLink(s);
    if (!l) throw new DocError(400, `enlace no válido «${s}» (usa <clave> o <tipo>:<clave>)`);
    if (!links.some((x) => formatLink(x) === formatLink(l))) links.push(l);
  }
  const fields = { ...rule.fields, ...(input.fields || {}) };
  const labels = [...new Set([...rule.labels, "atalaya-generated", ...(input.labels || [])])];
  // Sin espacio si el título sigue con otro bloque «[…]» (p. ej. prefijo + «[capa]»)
  const title = rule.titlePrefix && !summary.startsWith(rule.titlePrefix) ? `${rule.titlePrefix}${/\s$/.test(rule.titlePrefix) || summary.startsWith("[") ? "" : " "}${summary}` : summary;

  // Ruta canónica: con padre, dentro de la carpeta del padre (<PROY>/<PADRE> <slug>/); si no, en la raíz del proyecto
  let dir: string;
  let project = rule.project;
  if (parent) {
    const loc = await mirror.locate(parent);
    project = parent.split("-")[0];
    dir = loc ? loc.file.replace(/\\/g, "/").replace(/\.md$/, "") : `${project}/${parent}`;
  } else {
    if (!project) throw new DocError(400, `La regla ${rule.id} no tiene proyecto destino («project»): indica un padre o configúralo en Configuración`);
    dir = project;
  }
  const base = `${DRAFT_KEY}-${draftSlug(summary)}`;
  const text = renderDraft({
    type, summary: title, body, parent, board: String(input.board || c.board || rule.board || ""), rule: ruleId, ruleVersion: rule.version,
    links, labels, fields, source: c.id,
  });
  const mroot = path.resolve(mirror.root);
  await fs.mkdir(path.join(mroot, dir), { recursive: true });
  let rel = "";
  for (let n = 1; n < 1000; n++) {
    const candidate = `${dir}/${base}${n > 1 ? `-${n}` : ""}.md`;
    const abs = path.resolve(mroot, candidate);
    if (!abs.startsWith(mroot + path.sep)) throw new DocError(400, "ruta fuera del espejo");
    try {
      await fs.writeFile(abs, text, { flag: "wx" });
      rel = candidate;
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    }
  }
  if (!rel) throw new DocError(409, "no se encontró un nombre libre para el borrador");
  const rec: DraftRecord = { file: MIRROR_PREFIX + rel, type, summary: title, ...(parent ? { parent } : {}), rule: ruleId, ruleVersion: rule.version, createdAt: new Date().toISOString() };
  await serialized(draftsFile(root, c.id), async () => {
    const all = await listDrafts(root, c.id);
    all.push(rec);
    await writeAtomic(draftsFile(root, c.id), JSON.stringify(all, null, 2) + "\n");
  });
  return rec;
}

export function registerDocTools(server: McpServer, mirror: Mirror, opts: { root: string }) {
  const root = path.resolve(opts.root);
  server.registerTool(
    "jira_rules",
    {
      title: "Reglas de generación de issues",
      description:
        "Solo lectura. Lista las reglas de generación globales de este Atalaya (publicadas en config/jira/rules/*.md y borradores locales en .atalaya/jira/rules/*.md, que prevalecen sobre la publicada del mismo id; campos «status» draft|published, «version», «publishedVersion» y «teamVersion» si el equipo tiene una más nueva; tipo de origen, cardinalidad, tipo " +
        "generado, relación y enlace, generador, proyecto/tablero destino, prefijo, etiquetas y campos fijos) o lee una con `id`, " +
        "que incluye sus «instructions» (cómo debe trabajar el agente) y su «template» (estructura de cada issue). Las inválidas salen con valid:false y su motivo.",
      inputSchema: { id: z.string().regex(/^[a-z0-9-]+$/).optional().describe("Id de la regla (fichero sin .md)") },
    },
    async (a) => {
      try {
        const out = a.id ? await readRule(root, a.id) : await listRules(root);
        return { content: [{ type: "text" as const, text: JSON.stringify(out, null, 2) }] };
      } catch (e) {
        return { content: [{ type: "text" as const, text: `No se pudo leer: ${(e as Error).message}` }], isError: true };
      }
    }
  );
  server.registerTool(
    "jira_draft_write",
    {
      title: "Escribir borrador de issue nueva en el Espejo",
      description:
        "Solo en cambios de generación (intent: generate). Crea un fichero borrador `key: NUEVA` en el Espejo (.atalaya/jira) con el " +
        "front-matter de la regla (campos, etiquetas, enlace, tablero) y lo registra en changes/<id>/drafts.json. Nunca sobrescribe " +
        "(slug -2, -3…) ni escribe en Jira: el usuario lo revisa y lo sube con la subida manual del Espejo. Sin subtareas.",
      inputSchema: {
        change: z.string().regex(CHANGE_ID_RE).describe("Id del cambio documental de generación"),
        type: z.string().min(1).describe("Tipo de issue a crear (el `output` de la regla)"),
        parent: z.string().regex(/^[A-Za-z][A-Za-z0-9]+-\d+$/).optional().describe("Clave del padre (relación hija)"),
        board: z.string().optional().describe("Tablero destino (por defecto el del cambio o de la regla)"),
        rule: z.string().optional().describe("Regla (por defecto la del cambio)"),
        summary: z.string().min(1).describe("Título"),
        body: z.string().describe("Cuerpo Markdown con secciones ## según la plantilla de la regla (sin front-matter)"),
        links: z.array(z.string()).optional().describe("Claves a enlazar (tipo de enlace de la regla) o `<tipo>:<clave>`"),
        fields: z.record(z.string(), z.string()).optional().describe("Campos extra {<nombre de campo Jira>: <valor>}"),
        labels: z.array(z.string()).optional().describe("Etiquetas extra (p.ej. la capa en historias técnicas)"),
      },
    },
    async (a) => {
      try {
        const r = await writeDraft(root, mirror, a);
        return { content: [{ type: "text" as const, text: `✓ Borrador ${r.file} (${r.type}) registrado en changes/${a.change}/drafts.json. No se ha creado nada en Jira.` }] };
      } catch (e) {
        return { content: [{ type: "text" as const, text: `No se pudo escribir el borrador: ${(e as Error).message}` }], isError: true };
      }
    }
  );
  server.registerTool(
    "jira_propose",
    {
      title: "Proponer cambio documental sobre una issue",
      description:
        "Modo documental (cambios kind: doc). Deja una PROPUESTA para una issue del cambio en changes/<id>/proposals/<KEY>.json: " +
        "`proposed` es el contenido COMPLETO del .md del espejo propuesto (las sub-issues nuevas van dentro como `### <título>` sin clave). " +
        "No modifica el espejo ni Jira: el usuario aprueba o rechaza. Sustituye la propuesta pendiente anterior de esa issue.",
      inputSchema: {
        change: z.string().regex(CHANGE_ID_RE).describe("Id del cambio documental (CHG-<fecha>-doc-…)"),
        key: z.string().regex(/^[A-Za-z][A-Za-z0-9]+-\d+$/).describe("Clave de la issue (debe pertenecer al cambio)"),
        proposed: z.string().min(1).describe("Contenido completo propuesto del .md del espejo"),
        summary: z.string().describe("Qué cambia y por qué (1-3 líneas)"),
        structure: z
          .array(z.object({ op: z.string(), summary: z.string().optional(), type: z.string().optional() }))
          .optional()
          .describe("Cambios de estructura (informativo), p.ej. [{op:'create', summary:'…', type:'Sub-task'}]"),
      },
    },
    async (a) => {
      try {
        const p = await propose(root, mirror, a);
        return { content: [{ type: "text" as const, text: `✓ Propuesta para ${p.key} en changes/${a.change}/proposals/${p.key}.json (pendiente de aprobación del usuario).` }] };
      } catch (e) {
        return { content: [{ type: "text" as const, text: `No se pudo guardar la propuesta: ${(e as Error).message}` }], isError: true };
      }
    }
  );
}
