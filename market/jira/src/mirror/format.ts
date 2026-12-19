// Formato Markdown del espejo Jira (ver changes/CHG-20261108-quiero-que-ampliemos-el-plugin-d/contracts/jira-markdown-format.md).
// Render: issue de Jira → Markdown. Parse: Markdown → campos editables. Ambos producen la misma forma canónica
// (canonicalFields / localFields) para poder comparar por hash sin falsos cambios.
import { adfToMarkdown, hashText, normalizeMarkdown } from "../adf-to-markdown.js";
import type { JiraIssue } from "../jira-client.js";

export const SECTION_DESCRIPTION = "Descripción";
export const SECTION_ACCEPTANCE = "Criterios de aceptación";
export const SECTION_TASKS = "Tareas";
export const READONLY_MARKER = "<!-- jira: solo lectura (contenido no representable en Markdown; no se sube) -->";

/** Campos personalizados que usa el espejo (ids resueltos en el sitio de Jira). */
export interface FieldMap {
  storyPoints: string;
  sprint?: string;
  /** Campo de criterios; si no hay, los criterios son una sección de la descripción */
  acceptance?: { id: string; rich: boolean };
  functional: Array<{ id: string; name: string; rich: boolean }>;
}

export interface UserRef {
  name: string;
  accountId: string;
}

export interface IssueView {
  key: string;
  project: string;
  type: string;
  isEpic: boolean;
  isSubtask: boolean;
  status: string;
  statusCategory: string;
  assignee: UserRef | null;
  /** Informador (solo metadatos para filtrar; no se escribe en el Markdown) */
  reporter?: UserRef | null;
  storyPoints: string;
  sprint: string;
  labels: string[];
  priority: string;
  parent: { key: string; summary: string; isEpic: boolean } | null;
  updated: string;
  summary: string;
  /** description, acceptance, fn:<id> → Markdown */
  text: Record<string, string>;
  /** Campos de texto con contenido no representable (no se suben) */
  lossy: string[];
}

export function isEpicType(type?: { name?: string; hierarchyLevel?: number } | null): boolean {
  if (!type) return false;
  if (type.hierarchyLevel === 1) return true;
  return /^(epic|épica|epica)$/i.test(type.name || "");
}

function sprintName(value: unknown): string {
  if (!Array.isArray(value) || value.length === 0) return "";
  const sprints = value as Array<{ name?: string; state?: string }>;
  const active = sprints.find((s) => s?.state === "active") || sprints[sprints.length - 1];
  return typeof active === "object" && active ? String(active.name ?? "") : String(active);
}

function textValue(value: unknown): { markdown: string; lossy: boolean } {
  if (value === null || value === undefined) return { markdown: "", lossy: false };
  if (typeof value === "object") return adfToMarkdown(value);
  return { markdown: String(value).trim(), lossy: false };
}

const ACCEPTANCE_HEADING = /^(#{1,6})\s*criterios?\s+de\s+aceptaci[oó]n\s*:?\s*$/i;

/** Saca la sección «Criterios de aceptación» de una descripción (modo sin campo propio). */
export function splitAcceptance(description: string): { description: string; acceptance: string } {
  const lines = description.split("\n");
  let inFence = false;
  let start = -1;
  let level = 0;
  let end = lines.length;
  for (let i = 0; i < lines.length; i++) {
    if (/^(```|~~~)/.test(lines[i])) inFence = !inFence;
    if (inFence) continue;
    const heading = /^(#{1,6})\s/.exec(lines[i]);
    if (start < 0) {
      const m = ACCEPTANCE_HEADING.exec(lines[i]);
      if (m) {
        start = i;
        level = m[1].length;
      }
    } else if (heading && heading[1].length <= level) {
      end = i;
      break;
    }
  }
  if (start < 0) return { description, acceptance: "" };
  return {
    description: [...lines.slice(0, start), ...lines.slice(end)].join("\n").trim(),
    acceptance: lines.slice(start + 1, end).join("\n").trim(),
  };
}

export function joinAcceptance(description: string, acceptance: string): string {
  const d = description.trim();
  const a = acceptance.trim();
  if (!a) return d;
  return `${d}${d ? "\n\n" : ""}## ${SECTION_ACCEPTANCE}\n\n${a}`;
}

export function toView(issue: JiraIssue, map: FieldMap): IssueView {
  const f = issue.fields as Record<string, any>;
  const lossy: string[] = [];
  const text: Record<string, string> = {};

  const description = textValue(f.description);
  if (description.lossy) lossy.push("description");
  if (map.acceptance) {
    text.description = description.markdown;
    const acc = textValue(f[map.acceptance.id]);
    if (acc.lossy) lossy.push("acceptance");
    text.acceptance = acc.markdown;
  } else {
    const split = splitAcceptance(description.markdown);
    text.description = split.description;
    text.acceptance = split.acceptance;
    if (description.lossy) lossy.push("acceptance");
  }
  for (const fn of map.functional) {
    const v = textValue(f[fn.id]);
    if (v.lossy) lossy.push(`fn:${fn.id}`);
    text[`fn:${fn.id}`] = v.markdown;
  }

  const parent = f.parent as { key: string; fields?: { summary?: string; issuetype?: { name?: string; hierarchyLevel?: number } } } | undefined;
  const sp = f[map.storyPoints];
  return {
    key: issue.key,
    project: String(f.project?.key ?? issue.key.split("-")[0]),
    type: String(f.issuetype?.name ?? ""),
    isEpic: isEpicType(f.issuetype),
    isSubtask: Boolean(f.issuetype?.subtask),
    status: String(f.status?.name ?? ""),
    statusCategory: String(f.status?.statusCategory?.name ?? ""),
    assignee: f.assignee ? { name: String(f.assignee.displayName ?? ""), accountId: String(f.assignee.accountId ?? "") } : null,
    reporter: f.reporter ? { name: String(f.reporter.displayName ?? ""), accountId: String(f.reporter.accountId ?? "") } : null,
    storyPoints: sp === null || sp === undefined ? "" : String(sp),
    sprint: map.sprint ? sprintName(f[map.sprint]) : "",
    labels: Array.isArray(f.labels) ? [...f.labels].map(String).sort() : [],
    priority: String(f.priority?.name ?? ""),
    parent: parent
      ? { key: parent.key, summary: String(parent.fields?.summary ?? ""), isEpic: isEpicType(parent.fields?.issuetype) }
      : null,
    updated: String(f.updated ?? ""),
    summary: String(f.summary ?? ""),
    text,
    lossy,
  };
}

// ─── Rutas ────────────────────────────────────────────────────────────────────

export function slug(title: string): string {
  const clean = title
    .replace(/[\/\\:*?"<>|\x00-\x1f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60)
    .replace(/[. ]+$/, "");
  return clean || "sin-titulo";
}

/** Slug de fichero de borrador: ASCII en minúsculas con guiones. */
export function draftSlug(title: string): string {
  return (
    title
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 50)
      .replace(/-+$/, "") || "issue"
  );
}

/** Ruta relativa a la raíz del espejo del fichero de una épica o historia. */
export function filePath(view: IssueView): string {
  if (view.isEpic) return `${view.project}/${view.key} ${slug(view.summary)}.md`;
  if (view.parent?.isEpic) {
    return `${view.project}/${view.parent.key} ${slug(view.parent.summary)}/${view.key} ${slug(view.summary)}.md`;
  }
  return `${view.project}/_sin-epica/${view.key} ${slug(view.summary)}.md`;
}

// ─── Encabezados dentro de las secciones ──────────────────────────────────────
// Las secciones del fichero son `##` y las tareas `###`: los encabezados del contenido se desplazan para no chocar.

function mapHeadings(md: string, fn: (level: number) => number): string {
  let inFence = false;
  return md
    .split("\n")
    .map((line) => {
      if (/^(```|~~~)/.test(line)) inFence = !inFence;
      if (inFence) return line;
      const m = /^(#{1,6})(\s.*)$/.exec(line);
      return m ? "#".repeat(fn(m[1].length)) + m[2] : line;
    })
    .join("\n");
}

export const shiftHeadings = (md: string, by: number) => mapHeadings(md, (l) => Math.min(6, l + by));
export const unshiftHeadings = (md: string, by: number) => mapHeadings(md, (l) => Math.max(1, l - by));

/** Forma canónica de un texto tal como queda tras pasar por el fichero. */
export function canonicalText(md: string, shift: number): string {
  return normalizeMarkdown(unshiftHeadings(shiftHeadings(normalizeMarkdown(md), shift), shift));
}

// ─── Campos canónicos ─────────────────────────────────────────────────────────

export type Fields = Record<string, string>;

export const userLabel = (u: UserRef | null) => (u ? `${u.name} (${u.accountId})` : "");

/** Campos editables + de solo lectura (prefijo ro:) de un issue remoto. */
export function canonicalFields(view: IssueView, map: FieldMap, asTask = false): Fields {
  if (asTask) {
    return {
      summary: view.summary.trim(),
      description: canonicalText(view.text.description || "", 3),
      assignee: view.assignee?.name ?? "",
      "ro:status": view.status,
    };
  }
  const fields: Fields = {
    summary: view.summary.trim(),
    description: canonicalText(view.text.description || "", 2),
    acceptance: canonicalText(view.text.acceptance || "", 2),
    assignee: userLabel(view.assignee),
    storyPoints: view.storyPoints,
    labels: view.labels.join(", "),
    priority: view.priority,
    "ro:status": view.status,
    "ro:sprint": view.sprint,
    "ro:type": view.type,
    "ro:parent": view.parent?.key ?? "",
  };
  for (const fn of map.functional) fields[`fn:${fn.id}`] = canonicalText(view.text[`fn:${fn.id}`] || "", 2);
  return fields;
}

export function hashFields(fields: Fields): Record<string, string> {
  return Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, hashText(v)]));
}

export function fieldLabel(field: string, map: FieldMap): string {
  const labels: Record<string, string> = {
    summary: "Título",
    description: SECTION_DESCRIPTION,
    acceptance: SECTION_ACCEPTANCE,
    assignee: "Asignado",
    storyPoints: "Story points",
    labels: "Etiquetas",
    priority: "Prioridad",
    "ro:status": "Estado",
    "ro:sprint": "Sprint",
    "ro:type": "Tipo",
    "ro:parent": "Padre",
  };
  if (labels[field]) return labels[field];
  if (field.startsWith("fn:")) return map.functional.find((f) => `fn:${f.id}` === field)?.name ?? field;
  return field;
}

// ─── Render ───────────────────────────────────────────────────────────────────

function section(title: string, body: string, shift: number, lossy: boolean): string {
  const content = shiftHeadings(normalizeMarkdown(body), shift);
  return `## ${title}\n\n${lossy ? READONLY_MARKER + "\n\n" : ""}${content}`.trimEnd();
}

function taskHeading(view: IssueView): string {
  const who = view.assignee ? ` @${view.assignee.name}` : "";
  return `### ${view.key} · ${view.summary.replace(/\n/g, " ")} [${view.status}]${who}`;
}

export function renderFile(view: IssueView, tasks: IssueView[], map: FieldMap): string {
  const meta = [
    "---",
    `key: ${view.key}`,
    `type: ${view.type}`,
    `status: ${view.status}`,
    `assignee: ${userLabel(view.assignee)}`,
    `storyPoints: ${view.storyPoints}`,
    `sprint: ${view.sprint}`,
    `labels: [${view.labels.join(", ")}]`,
    `priority: ${view.priority}`,
    `parent: ${view.parent?.key ?? ""}`,
    `updated: ${view.updated}`,
    "---",
  ];
  const parts = [meta.join("\n"), `# ${view.key} · ${view.summary.replace(/\n/g, " ")}`];
  parts.push(section(SECTION_DESCRIPTION, view.text.description || "", 2, view.lossy.includes("description")));
  parts.push(section(SECTION_ACCEPTANCE, view.text.acceptance || "", 2, view.lossy.includes("acceptance")));
  for (const fn of map.functional) {
    parts.push(section(fn.name, view.text[`fn:${fn.id}`] || "", 2, view.lossy.includes(`fn:${fn.id}`)));
  }
  if (!view.isEpic) {
    const taskBlocks = tasks.map((t) => {
      const body = shiftHeadings(normalizeMarkdown(t.text.description || ""), 3);
      const marker = t.lossy.includes("description") ? READONLY_MARKER + "\n\n" : "";
      return `${taskHeading(t)}\n\n${marker}${body}`.trimEnd();
    });
    parts.push([`## ${SECTION_TASKS}`, ...taskBlocks].join("\n\n"));
  }
  return parts.join("\n\n") + "\n";
}

// ─── Parse ────────────────────────────────────────────────────────────────────

export interface ParsedTask {
  key?: string;
  isNew: boolean;
  summary: string;
  status: string;
  assignee: string;
  description: string;
}

export interface ParsedDoc {
  meta: Record<string, string>;
  key: string;
  summary: string;
  sections: Array<{ name: string; body: string }>;
  tasks: ParsedTask[];
  hasTasks: boolean;
}

const TASK_RE = /^###\s+(?:([A-Za-z][A-Za-z0-9_]*-\d+)\s*·\s*|NUEVA:\s*)(.*?)(?:\s+\[([^\]]*)\])?(?:\s+@(.+?))?\s*$/;

function stripMarker(body: string): string {
  return body
    .split("\n")
    .filter((l) => l.trim() !== READONLY_MARKER)
    .join("\n")
    .trim();
}

export function parseFile(text: string): ParsedDoc {
  const src = text.replace(/\r\n/g, "\n");
  const meta: Record<string, string> = {};
  let body = src;
  const fm = /^---\n([\s\S]*?)\n---\n?/.exec(src);
  if (fm) {
    for (const line of fm[1].split("\n")) {
      const m = /^([A-Za-z][\w-]*):\s?(.*)$/.exec(line);
      if (m) meta[m[1]] = m[2].trim();
    }
    body = src.slice(fm[0].length);
  }

  const lines = body.split("\n");
  let summary = "";
  let keyFromTitle = "";
  const sections: Array<{ name: string; lines: string[] }> = [];
  let current: { name: string; lines: string[] } | null = null;
  let inFence = false;
  for (const line of lines) {
    if (/^(```|~~~)/.test(line)) inFence = !inFence;
    if (!inFence && !current && !summary && /^#\s/.test(line)) {
      const title = line.replace(/^#\s+/, "").trim();
      const m = /^([A-Za-z][A-Za-z0-9_]*-\d+)\s*·\s*(.*)$/.exec(title);
      keyFromTitle = m ? m[1] : "";
      summary = (m ? m[2] : title).trim();
      continue;
    }
    if (!inFence && /^##\s/.test(line)) {
      current = { name: line.replace(/^##\s+/, "").trim(), lines: [] };
      sections.push(current);
      continue;
    }
    if (current) current.lines.push(line);
  }

  const tasks: ParsedTask[] = [];
  let hasTasks = false;
  const result: Array<{ name: string; body: string }> = [];
  for (const s of sections) {
    if (s.name.toLowerCase() === SECTION_TASKS.toLowerCase()) {
      hasTasks = true;
      let task: (ParsedTask & { lines: string[] }) | null = null;
      let fence = false;
      for (const line of s.lines) {
        if (/^(```|~~~)/.test(line)) fence = !fence;
        const m = !fence && /^###\s/.test(line) ? TASK_RE.exec(line) : null;
        if (m) {
          task = {
            key: m[1] ? m[1].toUpperCase() : undefined,
            isNew: !m[1],
            summary: (m[2] || "").trim(),
            status: (m[3] || "").trim(),
            assignee: (m[4] || "").trim(),
            description: "",
            lines: [],
          };
          tasks.push(task);
        } else if (task) task.lines.push(line);
      }
      for (const t of tasks as Array<ParsedTask & { lines?: string[] }>) {
        t.description = unshiftHeadings(stripMarker((t.lines || []).join("\n")), 3);
        delete t.lines;
      }
      continue;
    }
    result.push({ name: s.name, body: unshiftHeadings(stripMarker(s.lines.join("\n")), 2) });
  }

  const key = (meta.key || keyFromTitle).toUpperCase();
  if (key === DRAFT_KEY) summary = summary.replace(/^NUEVA\s*·\s*/i, "").trim();
  return { meta, key, summary, sections: result, tasks, hasTasks };
}

// ─── Borradores de issues nuevas (contracts/mirror-draft.md del cambio CHG-20261111-jira-epicas-desarrollo) ───

/** Valor de `key` que marca un fichero como issue NUEVA (aún no creada en Jira). */
export const DRAFT_KEY = "NUEVA";

export interface DraftLink {
  type: string;
  key: string;
}

export interface DraftMeta {
  type: string;
  parent: string;
  board: string;
  rule: string;
  links: DraftLink[];
  labels: string[];
  fields: Record<string, string>;
  source: string;
}

export const isDraft = (doc: Pick<ParsedDoc, "key">) => doc.key === DRAFT_KEY;

/** Trocea por comas fuera de comillas. */
function splitTop(s: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quote = "";
  for (const ch of s) {
    if (quote) {
      if (ch === quote) quote = "";
      cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
    } else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
}
const unquote = (s: string) => s.trim().replace(/^(["'])([\s\S]*)\1$/, "$2");
const needsQuote = (s: string) => /[,:{}\[\]"']/.test(s) || s !== s.trim();
const q = (s: string) => (needsQuote(s) ? `"${s.replace(/"/g, "'")}"` : s);

/** Lista en línea `[a, "b c"]` → ["a", "b c"]. */
export function parseInlineList(value: string): string[] {
  const v = (value || "").trim().replace(/^\[|\]$/g, "");
  return splitTop(v).map(unquote).filter(Boolean);
}

/** Objeto en línea `{Campo: valor, "Otro campo": "v, w"}` → {...}. */
export function parseInlineMap(value: string): Record<string, string> {
  const v = (value || "").trim().replace(/^\{|\}$/g, "");
  const out: Record<string, string> = {};
  for (const part of splitTop(v)) {
    // separador: primer «:» fuera de comillas
    let quote = "";
    let idx = -1;
    for (let i = 0; i < part.length; i++) {
      const ch = part[i];
      if (quote) {
        if (ch === quote) quote = "";
      } else if (ch === '"' || ch === "'") quote = ch;
      else if (ch === ":") {
        idx = i;
        break;
      }
    }
    if (idx < 0) continue;
    const k = unquote(part.slice(0, idx));
    if (k) out[k] = unquote(part.slice(idx + 1));
  }
  return out;
}

/** Enlace `<tipo>:<clave>` (comillas si el tipo lleva espacios). */
export function parseLink(raw: string): DraftLink | null {
  const s = raw.trim();
  const m = /^(?:"([^"]+)"|'([^']+)'|([^:"']+)):\s*([A-Za-z][A-Za-z0-9_]*-\d+)$/.exec(s);
  if (!m) return null;
  return { type: (m[1] ?? m[2] ?? m[3]).trim(), key: m[4].toUpperCase() };
}

export function formatLink(l: DraftLink): string {
  return `${/\s|[,:]/.test(l.type) ? `"${l.type}"` : l.type}:${l.key}`;
}

/** Front-matter de borrador → DraftMeta (los enlaces mal formados se devuelven aparte). */
export function draftMeta(doc: ParsedDoc): DraftMeta & { badLinks: string[] } {
  const m = doc.meta;
  const rawLinks = splitTop((m.links || "").trim().replace(/^\[|\]$/g, ""));
  const links: DraftLink[] = [];
  const badLinks: string[] = [];
  for (const r of rawLinks) {
    const l = parseLink(r);
    if (l) links.push(l);
    else badLinks.push(r);
  }
  return {
    type: unquote(m.type || ""),
    parent: ((p) => (/^[A-Za-z][A-Za-z0-9_]*-\d+$/.test(p) ? p.toUpperCase() : p))(unquote(m.parent || "")),
    board: unquote(m.board || ""),
    rule: unquote(m.rule || ""),
    links,
    labels: parseInlineList(m.labels || ""),
    fields: parseInlineMap(m.fields || ""),
    source: unquote(m.source || ""),
    badLinks,
  };
}

export interface DraftInput extends Partial<DraftMeta> {
  type: string;
  summary: string;
  /** Cuerpo Markdown con secciones `##` (Descripción, Criterios de aceptación, Preguntas abiertas…) */
  body: string;
  /** Versión de la regla usada (front-matter `ruleVersion`) */
  ruleVersion?: number;
}

/** Fichero borrador según el contrato (front-matter + `# NUEVA · título` + cuerpo). */
export function renderDraft(d: DraftInput): string {
  const fields = Object.entries(d.fields || {});
  const meta = [
    "---",
    `key: ${DRAFT_KEY}`,
    `type: ${d.type}`,
    ...(d.parent ? [`parent: ${d.parent}`] : []),
    ...(d.board ? [`board: ${d.board}`] : []),
    ...(d.rule ? [`rule: ${d.rule}`] : []),
    ...(d.rule && d.ruleVersion ? [`ruleVersion: ${d.ruleVersion}`] : []),
    `links: [${(d.links || []).map(formatLink).join(", ")}]`,
    `labels: [${(d.labels || []).map(q).join(", ")}]`,
    `fields: {${fields.map(([k, v]) => `${q(k)}: ${q(String(v))}`).join(", ")}}`,
    ...(d.source ? [`source: ${d.source}`] : []),
    "---",
  ];
  const body = normalizeMarkdown(d.body || "").trim();
  return `${meta.join("\n")}\n\n# ${DRAFT_KEY} · ${d.summary.replace(/\n/g, " ").trim()}\n\n${body}\n`;
}

export function parseLabels(value: string): string[] {
  return value
    .replace(/^\[|\]$/g, "")
    .split(",")
    .map((l) => l.trim().replace(/^["']|["']$/g, ""))
    .filter(Boolean)
    .sort();
}

const norm = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();

/** Campos editables locales con la misma forma que canonicalFields. */
export function localFields(doc: ParsedDoc, map: FieldMap): { fields: Fields; unknownSections: string[] } {
  const byName = new Map(doc.sections.map((s) => [norm(s.name), s.body]));
  const known = new Set([norm(SECTION_DESCRIPTION), norm(SECTION_ACCEPTANCE), ...map.functional.map((f) => norm(f.name))]);
  const fields: Fields = {
    summary: doc.summary.trim(),
    description: normalizeMarkdown(byName.get(norm(SECTION_DESCRIPTION)) ?? ""),
    acceptance: normalizeMarkdown(byName.get(norm(SECTION_ACCEPTANCE)) ?? ""),
    assignee: (doc.meta.assignee ?? "").trim(),
    storyPoints: (doc.meta.storyPoints ?? "").trim(),
    labels: parseLabels(doc.meta.labels ?? "").join(", "),
    priority: (doc.meta.priority ?? "").trim(),
    "ro:status": (doc.meta.status ?? "").trim(),
    "ro:sprint": (doc.meta.sprint ?? "").trim(),
    "ro:type": (doc.meta.type ?? "").trim(),
    "ro:parent": (doc.meta.parent ?? "").trim(),
  };
  for (const fn of map.functional) fields[`fn:${fn.id}`] = normalizeMarkdown(byName.get(norm(fn.name)) ?? "");
  const unknownSections = doc.sections.filter((s) => !known.has(norm(s.name))).map((s) => s.name);
  return { fields, unknownSections };
}

export function localTaskFields(task: ParsedTask): Fields {
  return {
    summary: task.summary.trim(),
    description: normalizeMarkdown(task.description),
    assignee: task.assignee.trim(),
    "ro:status": task.status.trim(),
  };
}

/** Lista de secciones del fichero con sus líneas (para la navegación por sección en la pantalla). */
export function sectionIndex(text: string): Array<{ name: string; line: number }> {
  const out: Array<{ name: string; line: number }> = [];
  let inFence = false;
  text.split("\n").forEach((line, i) => {
    if (/^(```|~~~)/.test(line)) inFence = !inFence;
    if (!inFence && /^#{1,3}\s/.test(line)) out.push({ name: line.replace(/^#+\s+/, ""), line: i });
  });
  return out;
}

export { hashText };
