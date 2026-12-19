// Gestión (2.4.0): lógica compartida por la pantalla (http.ts) y las tools MCP (gestion-tools.ts).
// - Vínculo issue ↔ cambio de Atalaya (crea el cambio con el CLI de Atalaya: `node bin/atalaya change new`).
// - Edición de campos validada con editmeta.
// - Notificaciones por sondeo de `updated`.
import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { adfToMarkdown } from "./adf-to-markdown.js";
import type { JiraClient, JiraEditMeta, JiraIssue } from "./jira-client.js";
import { isEpicType } from "./mirror/format.js";

const execFileP = promisify(execFile);
const KEY_RE = /^[A-Za-z][A-Za-z0-9_]*-\d+$/;
const CHANGE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
export const ARTIFACTS_DIR = "jira";

export class GestionError extends Error {
  constructor(message: string, public code = "BAD_REQUEST") {
    super(message);
  }
}

// ── Edición de campos con editmeta ──────────────────────────────────────────

export interface EditInput {
  priority?: string | null;
  labels?: string[];
  storyPoints?: number | null;
  components?: string[];
  fixVersions?: string[];
}

export interface EditPlan {
  fields: Record<string, unknown>;
  changes: Array<{ field: string; label: string; to: string }>;
}

const allowedName = (v: { name?: string; value?: string; id: string }) => v.name ?? v.value ?? v.id;

/** Convierte una edición «amigable» en `fields` de Jira validando contra editmeta (campo editable y valor permitido). */
export function buildEditFields(meta: JiraEditMeta, input: EditInput, storyPointsField: string): EditPlan {
  const fields: Record<string, unknown> = {};
  const changes: EditPlan["changes"] = [];
  const editable = meta?.fields || {};
  const need = (id: string, label: string) => {
    if (!editable[id]) {
      const list = Object.entries(editable).map(([k, v]) => `${v.name} (${k})`).join(", ");
      throw new GestionError(`El campo ${label} no es editable en esta issue. Editables: ${list || "ninguno"}`);
    }
    return editable[id];
  };
  const pick = (id: string, label: string, names: string[]) => {
    const m = need(id, label);
    if (!m.allowedValues) return names.map((name) => ({ name }));
    return names.map((n) => {
      const v = m.allowedValues!.find((a) => a.id === n || allowedName(a).toLowerCase() === n.toLowerCase());
      if (!v) throw new GestionError(`${label}: «${n}» no es un valor permitido. Permitidos: ${m.allowedValues!.map(allowedName).join(", ")}`);
      return { id: v.id };
    });
  };

  if (input.priority !== undefined) {
    if (input.priority === null || input.priority === "") throw new GestionError("La prioridad no puede quedar vacía");
    fields.priority = pick("priority", "Prioridad", [input.priority])[0];
    changes.push({ field: "priority", label: "Prioridad", to: input.priority });
  }
  if (input.labels !== undefined) {
    need("labels", "Etiquetas");
    const labels = [...new Set(input.labels.map((l) => String(l).trim()).filter(Boolean))];
    if (labels.some((l) => /\s/.test(l))) throw new GestionError("Las etiquetas no pueden contener espacios");
    fields.labels = labels;
    changes.push({ field: "labels", label: "Etiquetas", to: labels.join(", ") || "∅" });
  }
  if (input.storyPoints !== undefined) {
    need(storyPointsField, "Story points");
    if (input.storyPoints !== null && !(typeof input.storyPoints === "number" && isFinite(input.storyPoints) && input.storyPoints >= 0)) {
      throw new GestionError("Story points debe ser un número ≥ 0 o vacío");
    }
    fields[storyPointsField] = input.storyPoints;
    changes.push({ field: storyPointsField, label: "Story points", to: input.storyPoints === null ? "∅" : String(input.storyPoints) });
  }
  if (input.components !== undefined) {
    fields.components = pick("components", "Componentes", input.components);
    changes.push({ field: "components", label: "Componentes", to: input.components.join(", ") || "∅" });
  }
  if (input.fixVersions !== undefined) {
    fields.fixVersions = pick("fixVersions", "Fix versions", input.fixVersions);
    changes.push({ field: "fixVersions", label: "Fix versions", to: input.fixVersions.join(", ") || "∅" });
  }
  return { fields, changes };
}

/** Resumen de editmeta para la pantalla: solo los campos soportados por la edición inline. */
export function editableSummary(meta: JiraEditMeta, storyPointsField: string) {
  const f = meta?.fields || {};
  const vals = (id: string) => (f[id]?.allowedValues ? f[id].allowedValues!.map((v) => ({ id: v.id, name: allowedName(v) })) : null);
  return {
    priority: f.priority ? { allowed: vals("priority") } : null,
    labels: f.labels ? {} : null,
    storyPoints: f[storyPointsField] ? { field: storyPointsField } : null,
    components: f.components ? { allowed: vals("components") } : null,
    fixVersions: f.fixVersions ? { allowed: vals("fixVersions") } : null,
    assignee: f.assignee ? {} : null,
  };
}

// ── Vínculo issue ↔ cambio de Atalaya ──────────────────────────────────────────

export interface LinkedChange {
  id: string;
  title: string;
  state: string;
  issues: string[];
}

async function readJson(file: string): Promise<any> {
  try {
    return JSON.parse(await fs.readFile(file, "utf8"));
  } catch {
    return undefined;
  }
}

/** Cambios de Atalaya con issues de Jira vinculadas (changes/<id>/jira/links.json o changes/<id>/jira/<KEY>.md). */
export async function allLinkedChanges(root: string): Promise<LinkedChange[]> {
  const dir = path.join(root, "changes");
  let ids: string[] = [];
  try {
    ids = await fs.readdir(dir);
  } catch {
    return [];
  }
  const out: LinkedChange[] = [];
  for (const id of ids) {
    if (!CHANGE_ID_RE.test(id)) continue;
    const meta = await readJson(path.join(dir, id, "change.json"));
    if (!meta) continue;
    const jdir = path.join(dir, id, ARTIFACTS_DIR);
    const keys = new Set<string>();
    const links = await readJson(path.join(jdir, "links.json"));
    for (const k of Array.isArray(links?.issues) ? links.issues : []) if (KEY_RE.test(String(k))) keys.add(String(k).toUpperCase());
    try {
      for (const f of await fs.readdir(jdir)) {
        const m = /^([A-Za-z][A-Za-z0-9_]*-\d+)\.md$/.exec(f);
        if (m) keys.add(m[1].toUpperCase());
      }
    } catch {
      /* sin carpeta jira */
    }
    if (keys.size) out.push({ id, title: String(meta.title || ""), state: String(meta.state || ""), issues: [...keys].sort() });
  }
  return out;
}

export async function linkedChanges(root: string, key: string): Promise<LinkedChange[]> {
  const k = key.toUpperCase();
  return (await allLinkedChanges(root)).filter((c) => c.issues.includes(k));
}

export function defaultChangeId(key: string, now = new Date()): string {
  const d = now.toISOString().slice(0, 10).replace(/-/g, "");
  return `CHG-${d}-jira-${key.toLowerCase()}`;
}

export interface EpicChild {
  key: string;
  summary: string;
  status: string;
  statusCategory: string;
  type: string;
  isSubtask: boolean;
}

export const CHILDREN_MAX = 1000;

export interface EpicChildren {
  items: EpicChild[];
  /** Se alcanzó CHILDREN_MAX: la lista puede estar incompleta. */
  truncated: boolean;
}

/** Criterio único de épica (el mismo que usa el espejo: `isEpicType`). */
export const isEpicIssue = (issue: JiraIssue) => isEpicType((issue.fields as any)?.issuetype);

/**
 * Elementos hijos de una épica (`parent = KEY`, sin subtareas). `undefined` si no es épica o si la búsqueda
 * falla (nunca lanza: los hijos son secundarios y no deben romper la ficha ni la creación del cambio).
 */
export async function epicChildren(
  jira: Partial<Pick<JiraClient, "searchIssues">>,
  issue: JiraIssue
): Promise<EpicChildren | undefined> {
  if (!isEpicIssue(issue) || !jira.searchIssues) return undefined;
  const key = issue.key.toUpperCase();
  if (!KEY_RE.test(key)) return undefined;
  let found: JiraIssue[];
  try {
    found = await jira.searchIssues(`parent = ${key} ORDER BY rank ASC`, CHILDREN_MAX, ["summary", "status", "issuetype"]);
  } catch (error) {
    console.error(`[jira] No se pudieron obtener los hijos de ${key}: ${(error as Error).message}`);
    return undefined;
  }
  const items = found
    .map((i) => {
      const f = i.fields as any;
      return {
        key: i.key,
        summary: String(f?.summary ?? ""),
        status: String(f?.status?.name ?? ""),
        statusCategory: String(f?.status?.statusCategory?.key ?? ""),
        type: String(f?.issuetype?.name ?? ""),
        isSubtask: Boolean(f?.issuetype?.subtask),
      };
    })
    .filter((c) => !c.isSubtask);
  return { items, truncated: found.length >= CHILDREN_MAX };
}

/** Sección Markdown «## Elementos hijos» (vacía si no hay datos). */
export function childrenMarkdown(children?: EpicChildren): string[] {
  if (!children) return [];
  const out = ["", `## Elementos hijos (${children.items.length})`, ""];
  if (!children.items.length) out.push("_Sin elementos hijos._");
  out.push(...children.items.map((c) => `- ${c.key} — ${c.summary} [${c.type} · ${c.status}]`));
  if (children.truncated) out.push("", `> Aviso: lista incompleta (límite de ${CHILDREN_MAX} hijos alcanzado).`);
  return out;
}

/** Issue de Jira en Markdown íntegro (cabecera, descripción, criterios, subtareas, enlaces, adjuntos, comentarios). */
export function issueToMarkdown(issue: JiraIssue, url: string, children?: EpicChildren): string {
  const f = issue.fields as Record<string, any>;
  const lines = [
    `# ${issue.key} — ${f.summary ?? ""}`,
    "",
    `- **URL:** ${url}`,
    `- **Tipo:** ${f.issuetype?.name ?? ""}`,
    `- **Estado:** ${f.status?.name ?? ""}`,
    `- **Prioridad:** ${f.priority?.name ?? "—"}`,
    `- **Asignado:** ${f.assignee?.displayName ?? "Sin asignar"}`,
    `- **Informador:** ${f.reporter?.displayName ?? "—"}`,
    f.labels?.length ? `- **Etiquetas:** ${f.labels.join(", ")}` : "",
    f.components?.length ? `- **Componentes:** ${f.components.map((c: any) => c.name).join(", ")}` : "",
    f.fixVersions?.length ? `- **Fix versions:** ${f.fixVersions.map((c: any) => c.name).join(", ")}` : "",
    f.parent ? `- **Padre:** ${f.parent.key} — ${f.parent.fields?.summary ?? ""}` : "",
    `- **Actualizada:** ${f.updated ?? ""}`,
    "",
    "## Descripción",
    "",
    adfToMarkdown(f.description).markdown || "_Sin descripción_",
  ].filter((l, i, a) => l !== "" || a[i - 1] !== "");
  for (const [id, name] of Object.entries(issue.names || {})) {
    if (!/criterio|acceptance/i.test(name) || !f[id]) continue;
    lines.push("", `## ${name}`, "", typeof f[id] === "string" ? f[id] : adfToMarkdown(f[id]).markdown);
  }
  if (f.subtasks?.length) {
    lines.push("", "## Subtareas", "", ...f.subtasks.map((s: any) => `- ${s.key} — ${s.fields?.summary ?? ""} [${s.fields?.status?.name ?? ""}]`));
  }
  lines.push(...childrenMarkdown(children));
  if (f.issuelinks?.length) {
    lines.push("", "## Enlaces", "");
    for (const l of f.issuelinks) {
      const other = l.outwardIssue ?? l.inwardIssue;
      const rel = l.outwardIssue ? l.type?.outward : l.type?.inward;
      lines.push(`- ${rel ?? l.type?.name}: ${other?.key} — ${other?.fields?.summary ?? ""}`);
    }
  }
  if (f.attachment?.length) {
    lines.push("", "## Adjuntos", "", ...f.attachment.map((a: any) => `- ${a.filename} (${a.mimeType}, ${a.size} bytes, id ${a.id})`));
  }
  const comments = f.comment?.comments || [];
  if (comments.length) {
    lines.push("", `## Comentarios (${comments.length})`);
    for (const c of comments) {
      lines.push("", `### ${c.author?.displayName ?? "—"} · ${String(c.created ?? "").slice(0, 16)}`, "", typeof c.body === "string" ? c.body : adfToMarkdown(c.body).markdown);
    }
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n") + "\n";
}

export type ChangeCreator = (root: string, id: string, title: string) => Promise<void>;

/** Crea el cambio con el CLI de Atalaya (`node <root>/bin/atalaya change new <id> --title <t> --json`), sin shell. */
export const atalayaCliCreate: ChangeCreator = async (root, id, title) => {
  const bin = path.join(root, "bin", "atalaya");
  try {
    await fs.access(bin);
  } catch {
    throw new GestionError(`No se encuentra el CLI de Atalaya en ${bin}: arranca el plugin con --atalaya-root`, "NO_ATALAYA");
  }
  try {
    await execFileP(process.execPath, [bin, "change", "new", id, "--title", title, "--json"], { cwd: root, timeout: 30000 });
  } catch (e) {
    const err = e as Error & { stderr?: string };
    throw new GestionError(`atalaya change new falló: ${(err.stderr || err.message).split("\n").filter(Boolean).slice(-1)[0] || "error"}`, "ATALAYA_CLI");
  }
};

export interface CreateChangeResult {
  id: string;
  path: string;
  files: string[];
  attachments: { downloaded: number; failed: number };
}

/**
 * Crea un cambio de Atalaya a partir de una issue: `atalaya change new` + request.md citando la issue + volcado en
 * changes/<id>/jira/ (README.md índice, <KEY>.md íntegro, links.json y adjuntos opcionales). Solo escribe en changes/<id>/.
 */
export async function createChangeFromIssue(
  jira: Pick<JiraClient, "getIssue" | "browseUrl"> & Partial<Pick<JiraClient, "getIssueAttachmentContents" | "searchIssues">>,
  root: string,
  opts: { key: string; id?: string; title?: string; notes?: string; attachments?: boolean },
  create: ChangeCreator = atalayaCliCreate,
  now = new Date()
): Promise<CreateChangeResult> {
  if (!KEY_RE.test(opts.key)) throw new GestionError(`Clave no válida: ${opts.key}`);
  const key = opts.key.toUpperCase();
  const issue = await jira.getIssue(key);
  const url = jira.browseUrl(key);
  const summary = String((issue.fields as any).summary || "");
  const title = (opts.title?.trim() || `${key} ${summary}`).slice(0, 200);

  let id = opts.id?.trim();
  if (id) {
    if (!CHANGE_ID_RE.test(id)) throw new GestionError(`Id de cambio no válido: ${id}`);
  } else {
    const base = defaultChangeId(key, now);
    id = base;
    for (let n = 2; await exists(path.join(root, "changes", id)); n++) id = `${base}-${n}`;
  }
  const dir = path.join(root, "changes", id);
  if (await exists(dir)) throw new GestionError(`Ya existe changes/${id}`, "CONFLICT");

  await create(root, id, title);
  if (!(await exists(path.join(dir, "change.json")))) throw new GestionError(`atalaya change new no creó changes/${id}`, "ATALAYA_CLI");

  const jdir = path.join(dir, ARTIFACTS_DIR);
  await fs.mkdir(jdir, { recursive: true });
  const files: string[] = [];
  const write = async (rel: string, text: string) => {
    await fs.writeFile(path.join(dir, rel), text);
    files.push(`changes/${id}/${rel}`);
  };

  let att = { downloaded: 0, failed: 0 };
  const attList: string[] = [];
  if (opts.attachments && jira.getIssueAttachmentContents && ((issue.fields as any).attachment || []).length) {
    const r = await jira.getIssueAttachmentContents(key, { outputDir: path.join(jdir, "adjuntos", key), maxSizeMB: 20 });
    att = { downloaded: r.downloaded.length, failed: r.failed.length };
    for (const d of r.downloaded) attList.push(`- [${d.filename}](adjuntos/${key}/${path.basename(d.savedPath || d.filename)})`);
    for (const d of r.failed) attList.push(`- ${d.filename}: no descargado (${d.error})`);
  }

  await write(`${ARTIFACTS_DIR}/${key}.md`, issueToMarkdown(issue, url, await epicChildren(jira, issue)));
  await write(`${ARTIFACTS_DIR}/links.json`, JSON.stringify({ issues: [key], source: "jira", createdAt: now.toISOString() }, null, 2) + "\n");
  await write(
    `${ARTIFACTS_DIR}/README.md`,
    [
      `# Jira — ${id}`,
      "",
      `Volcado de Jira para el cambio ${id} (plugin jira, ${now.toISOString().slice(0, 16).replace("T", " ")}).`,
      "",
      "| Issue | Tipo | Estado | Título | Fichero |",
      "|---|---|---|---|---|",
      `| [${key}](${url}) | ${(issue.fields as any).issuetype?.name ?? ""} | ${(issue.fields as any).status?.name ?? ""} | ${summary.replace(/\|/g, "\\|")} | [${key}.md](${key}.md) |`,
      "",
      attList.length ? "## Adjuntos\n\n" + attList.join("\n") + "\n" : "",
    ].join("\n")
  );
  await write(
    "request.md",
    [
      `# Petición — ${id}`,
      "",
      `Origen: issue de Jira **[${key}](${url})** — ${summary}`,
      "",
      opts.notes?.trim() ? `## Indicaciones\n\n${opts.notes.trim()}\n` : "",
      "## Fuentes",
      "",
      `- \`changes/${id}/jira/README.md\` (índice) y \`changes/${id}/jira/${key}.md\` (issue íntegra: descripción, criterios, comentarios).`,
      "",
      "> Creado desde el plugin Jira. Siguiente paso: redactar la spec funcional y técnica (estado `spec_review`).",
      "",
    ].join("\n")
  );
  return { id, path: `changes/${id}`, files, attachments: att };
}

async function exists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

// ── Notificaciones por sondeo de `updated` ───────────────────────────────────

/** Fecha para JQL (yyyy/MM/dd HH:mm, en hora local del proceso; Jira usa la zona del usuario). Se resta 1 min de margen. */
export function jqlDate(iso: string): string {
  const d = new Date(new Date(iso).getTime() - 60_000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function watchJql(since: string, linkedKeys: string[]): string {
  const who = ["assignee = currentUser()", "watcher = currentUser()", "reporter = currentUser()"];
  const keys = linkedKeys.filter((k) => KEY_RE.test(k)).slice(0, 500);
  if (keys.length) who.push(`key in (${keys.join(", ")})`);
  return `(${who.join(" OR ")}) AND updated > "${jqlDate(since)}" ORDER BY updated DESC`;
}

export interface RecentChange {
  key: string;
  summary: string;
  status: string;
  updated: string;
  /** Cambios de Atalaya vinculados a la issue */
  changes: string[];
}

/** Issues (mías, vigiladas o vinculadas a cambios de Atalaya) actualizadas desde `since`. */
export async function recentChanges(
  jira: Pick<JiraClient, "searchIssues">,
  root: string,
  since: string,
  max = 50
): Promise<{ since: string; jql: string; issues: RecentChange[] }> {
  if (isNaN(new Date(since).getTime())) throw new GestionError(`Fecha no válida: ${since}`);
  const linked = await allLinkedChanges(root);
  const byKey = new Map<string, string[]>();
  for (const c of linked) for (const k of c.issues) byKey.set(k, [...(byKey.get(k) || []), c.id]);
  const jql = watchJql(since, [...byKey.keys()]);
  const issues = await jira.searchIssues(jql, max, ["summary", "status", "updated", "assignee"]);
  const t = new Date(since).getTime();
  return {
    since,
    jql,
    issues: issues
      .filter((i) => !(i.fields as any).updated || new Date((i.fields as any).updated).getTime() > t)
      .map((i) => ({
        key: i.key,
        summary: String((i.fields as any).summary || ""),
        status: String((i.fields as any).status?.name || ""),
        updated: String((i.fields as any).updated || ""),
        changes: byKey.get(i.key) || [],
      })),
  };
}
