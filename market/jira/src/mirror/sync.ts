// Espejo local de Jira en Markdown: bajar (pull), previsualizar subida (preview), aplicar (apply), diff y resolución.
// Estado por proyecto en <MIRROR_DIR>/<PROJECT>/.sync.json (hash por campo del contenido bajado).
import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { markdownToAdf } from "../markdown-to-adf.js";
import { mirrorJql } from "../jql.js";
import type { JiraCreateMeta, JiraField, JiraIssue, JiraUser } from "../jira-client.js";
import {
  type FieldMap,
  type Fields,
  type IssueView,
  type DraftLink,
  DRAFT_KEY,
  canonicalFields,
  draftMeta,
  fieldLabel,
  isDraft,
  isEpicType,
  filePath,
  hashFields,
  hashText,
  joinAcceptance,
  localFields,
  localTaskFields,
  parseFile,
  parseLabels,
  renderFile,
  toView,
} from "./format.js";

/** Subconjunto del cliente de Jira que usa el espejo (permite un cliente simulado en pruebas). */
export interface MirrorJira {
  searchIssues(jql: string, maxResults?: number, fields?: string[], onPage?: (count: number) => void): Promise<JiraIssue[]>;
  getFields(): Promise<JiraField[]>;
  updateIssue(issueKey: string, fields: Record<string, unknown>): Promise<void>;
  createIssue(fields: Record<string, unknown>): Promise<{ id: string; key: string; url: string }>;
  assignIssue(issueKey: string, accountId: string | null): Promise<void>;
  searchUsers(query: string, maxResults?: number): Promise<JiraUser[]>;
  getSubtaskIssueType(projectKey: string): Promise<string>;
  /** Issues de un tablero (aplica el filtro del tablero) con JQL adicional. Opcional: solo para bajar por tablero. */
  getBoardIssuesJql?(boardId: number, jql?: string, maxResults?: number): Promise<JiraIssue[]>;
  /** Metadatos de creación (campos y valores permitidos) para validar borradores. Opcional. */
  getCreateMeta?(projectKey: string, issueType: string): Promise<JiraCreateMeta>;
  /** Enlace entre issues (borradores con `links`). Opcional. */
  createIssueLink?(typeName: string, outwardKey: string, inwardKey: string): Promise<void>;
}

export interface MirrorOptions {
  root: string;
  storyPointsField: string;
  acceptanceField: string;
  /** Campos funcionales extra (secciones `##`); ya no se configuran, por defecto ninguno */
  functionalFieldNames?: string[];
  /** Raíz de Atalaya (opcional): permite leer `changes/<source>/change.json` para el origen de los borradores */
  atalayaRoot?: string;
}

export interface SyncEntry {
  file: string;
  remoteUpdated: string;
  base: Record<string, string>;
  /** Hash del fichero completo al escribirlo (solo en épicas/historias) */
  fileHash?: string;
  /** Clave del fichero que contiene esta tarea */
  parent?: string;
  conflict?: boolean;
  lossy?: string[];
  /** Metadatos para filtrar el árbol (solo épicas/historias) */
  meta?: { type?: string; status?: string; assignee?: string; assigneeId?: string; reporter?: string; reporterId?: string };
  /** Tableros por los que se ha bajado este fichero (pertenencia, para filtrar el árbol por tablero) */
  boards?: number[];
}

/** Tablero bajado (registro para alternar entre tableros en el Espejo). */
export interface MirroredBoard {
  id: number;
  name?: string;
  project: string;
  pulledAt?: string;
}

export interface SyncState {
  version: 1;
  project: string;
  lastPull?: string;
  issues: Record<string, SyncEntry>;
  /** Tableros bajados de este proyecto (desde 2.11.0) */
  boards?: MirroredBoard[];
}

export interface PlanChange {
  field: string;
  label: string;
  from: string;
  to: string;
}

export interface PlanOp {
  /** update = editar; create = subtarea `### NUEVA:`; createIssue = fichero borrador `key: NUEVA` */
  kind: "update" | "create" | "createIssue";
  key?: string;
  file: string;
  fileKey: string;
  project: string;
  conflict: boolean;
  changes: PlanChange[];
  /** Valores ya preparados para Jira (no se muestran) */
  payload: Record<string, unknown>;
  assignee?: string | null;
  summary?: string;
  /** `updated` de Jira visto en la previsualización (se recomprueba al aplicar) */
  remoteUpdated?: string;
  /** createIssue: tipo de issue, padre (clave), padre borrador del mismo plan (NUEVA-…), enlaces y tablero */
  type?: string;
  parent?: string;
  parentRef?: string;
  links?: DraftLink[];
  board?: string;
}

export interface Plan {
  planId: string;
  createdAt: number;
  ops: PlanOp[];
  conflicts: string[];
  warnings: string[];
  files: string[];
  /** Hash de cada fichero en el momento de la previsualización */
  fileHashes: Record<string, string>;
  /** Ficheros con contenido que no se sube (avisos): tras aplicar no se regeneran desde Jira */
  keepFiles: string[];
}

/** Progreso de una bajada: search = consultando Jira; write = escribiendo ficheros (done/total). */
export interface PullProgress {
  phase: "search" | "write";
  done: number;
  total: number;
}

export interface PullResult {
  project: string;
  /** Tablero al que se acotó la bajada (si se indicó) */
  board?: number;
  written: string[];
  unchanged: number;
  skippedDirty: string[];
  conflicts: string[];
  removed: string[];
  total: number;
  /** La búsqueda llegó al límite de seguridad MIRROR_MAX: la bajada es parcial (no se limpia nada). */
  truncated?: boolean;
  /** Issues leídos de Jira en la búsqueda del proyecto (estimación del total si se truncó). */
  searched?: number;
}

export interface TreeNode {
  name: string;
  path: string;
  type: "dir" | "file";
  /** Título real del issue (cabecera `# CLAVE · Título` del fichero; en carpetas de épica, el de la épica). */
  title?: string;
  key?: string;
  dirty?: boolean;
  conflict?: boolean;
  /** Fichero de épica mostrado dentro de su carpeta (primer hijo). */
  epic?: boolean;
  /** Carpeta de presentación sin carpeta en disco (épica sin historias). */
  virtual?: boolean;
  issueType?: string;
  status?: string;
  assignee?: string;
  assigneeId?: string;
  reporter?: string;
  reporterId?: string;
  /** Tableros a los que pertenece (según las bajadas por tablero); ausente = sin dato */
  boards?: number[];
  /** Borrador de issue nueva (`key: NUEVA`), aún no creada en Jira */
  draft?: boolean;
  /** Borradores: padre declarado (clave Jira o `NUEVA-<slug>`) */
  parent?: string;
  /** Borradores: claves enlazadas (`links`) */
  links?: string[];
  /** Borradores: id del cambio de generación */
  source?: string;
  /** Borradores: issues origen (issues del cambio `source` + parent + links, sin duplicados) */
  origins?: string[];
  children?: TreeNode[];
}

const ISSUE_KEY = /^[A-Za-z][A-Za-z0-9_]*-\d+$/;

/** Origen de un borrador: padre (si es clave Jira) y enlaces; si no hay, las issues del cambio de generación. */
export function draftOrigins(parent: string, links: string[], sourceIssues: string[] = []): string[] {
  const pick = (list: string[]) => {
    const out: string[] = [];
    for (const k of list) {
      const u = String(k || "").toUpperCase();
      if (ISSUE_KEY.test(u) && !u.startsWith("NUEVA-") && !out.includes(u)) out.push(u);
    }
    return out;
  };
  const own = pick([parent, ...links]);
  return own.length ? own : pick(sourceIssues);
}

/** Borrador hijo de otro borrador (`parent: NUEVA-<slug>`) sin origen propio: hereda el del borrador padre. */
export function inheritDraftOrigins(nodes: TreeNode[]): TreeNode[] {
  const byName = new Map<string, TreeNode>();
  const collect = (l: TreeNode[]) => { for (const n of l) { if (n.draft) byName.set(n.name.toLowerCase(), n); if (n.children) collect(n.children); } };
  collect(nodes);
  const resolve = (n: TreeNode, seen: Set<TreeNode>): string[] => {
    if (n.origins?.length || !n.parent || seen.has(n)) return n.origins ?? [];
    seen.add(n);
    const p = byName.get(n.parent.toLowerCase());
    return p ? resolve(p, seen) : n.origins ?? [];
  };
  for (const n of byName.values()) if (!n.origins?.length) n.origins = resolve(n, new Set());
  return nodes;
}

/**
 * Jerarquía de presentación (el disco no cambia): el `.md` de cada épica, que vive junto a su carpeta
 * (`<P>/<EPICA>.md` + `<P>/<EPICA>/`), se muestra DENTRO de la carpeta como primer hijo (`epic: true`).
 * Una épica sin historias se presenta igualmente como carpeta (virtual: sin carpeta en disco).
 */
export function nestEpics(nodes: TreeNode[]): TreeNode[] {
  const dirs = new Map<string, TreeNode>();
  for (const n of nodes) if (n.type === "dir" && n.name !== "_sin-epica") dirs.set(n.name, n);
  const out: TreeNode[] = [];
  const used = new Set<TreeNode>();
  for (const n of nodes) {
    if (n.type !== "file" || !n.key) continue;
    const epicFile: TreeNode = { ...n, epic: true };
    const dir = dirs.get(n.name);
    const parentPath = n.path.replace(/\.md$/, "");
    const meta = { issueType: n.issueType, status: n.status, assignee: n.assignee, assigneeId: n.assigneeId, reporter: n.reporter, reporterId: n.reporterId, boards: n.boards };
    const folder: TreeNode = dir
      ? { ...dir, ...meta, key: dir.key ?? n.key, title: n.title, children: [epicFile, ...(dir.children || [])] }
      : { ...meta, name: n.name, path: parentPath, type: "dir", key: n.key, title: n.title, virtual: true, children: [epicFile] };
    folder.dirty = Boolean(n.dirty || folder.children!.some((c) => c.dirty));
    folder.conflict = Boolean(n.conflict || folder.children!.some((c) => c.conflict));
    if (dir) used.add(dir);
    used.add(n);
    out.push(folder);
  }
  for (const n of nodes) if (!used.has(n)) out.push(n);
  const last = (n: TreeNode) => (n.name === "_sin-epica" ? 1 : 0);
  return out.sort((a, b) => last(a) - last(b) || a.name.localeCompare(b.name, "es", { numeric: true }));
}

/** Metadatos de filtrado leídos del front-matter de un fichero (`assignee: Nombre (accountId)`). */
export function frontMatterMeta(text: string): SyncEntry["meta"] | undefined {
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!fm) return undefined;
  const v: Record<string, string> = {};
  for (const line of fm[1].split(/\r?\n/)) {
    const m = /^([A-Za-z][\w-]*):\s?(.*)$/.exec(line);
    if (m) v[m[1]] = m[2].trim();
  }
  const person = (s?: string): { name?: string; id?: string } => {
    if (!s) return {};
    const m = /^(.*?)\s*\(([^()]+)\)$/.exec(s);
    return m ? { name: m[1].trim(), id: m[2].trim() } : { name: s };
  };
  const a = person(v.assignee);
  const r = person(v.reporter);
  const out: NonNullable<SyncEntry["meta"]> = {};
  if (v.type) out.type = v.type;
  if (v.status) out.status = v.status;
  if (a.name) { out.assignee = a.name; if (a.id) out.assigneeId = a.id; }
  if (r.name) { out.reporter = r.name; if (r.id) out.reporterId = r.id; }
  return Object.keys(out).length ? out : undefined;
}

export class MirrorError extends Error {
  constructor(message: string, public code: string) {
    super(message);
  }
}

const PLAN_TTL_MS = 10 * 60 * 1000;
const KEY_RE = /^[A-Za-z][A-Za-z0-9_]*-\d+$/;

/** Mensajes legibles de un error de la API de Jira (errorMessages / errors), sin URL ni cuerpo crudo. */
export function readableJiraError(message: string): string {
  const nl = message.indexOf("\n");
  if (nl >= 0) {
    try {
      const body = JSON.parse(message.slice(nl + 1));
      const msgs = [...(body.errorMessages || []), ...Object.values(body.errors || {})].map(String).filter(Boolean);
      if (msgs.length) return msgs.join(" · ");
    } catch {
      /* cuerpo no JSON */
    }
  }
  return message.split("\n")[0].replace(/ - \S+$/, "");
}
const PROJECT_RE = /^[A-Za-z][A-Za-z0-9_]*$/;
const CHUNK = 50;
/** Límite de seguridad de issues por bajada de proyecto (antes 5000; hay proyectos que ya lo superan). */
export const MIRROR_MAX = 50000;

const chunks = <T>(items: T[], size: number) =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

const normName = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();

export class Mirror {
  private map?: FieldMap;
  private plans = new Map<string, Plan>();
  private subtaskTypes = new Map<string, string>();

  constructor(private jira: MirrorJira, readonly opts: MirrorOptions) {}

  get root(): string {
    return this.opts.root;
  }

  // ── Rutas y estado ─────────────────────────────────────────────────────────

  async ensureRoot(): Promise<void> {
    await fs.mkdir(this.root, { recursive: true });
    const ignore = path.join(this.root, ".gitignore");
    // El espejo nunca se versiona, aunque la carpeta se configure fuera de .atalaya/
    await fs.writeFile(ignore, "*\n", { flag: "wx" }).catch(() => undefined);
  }

  abs(rel: string): string {
    const clean = rel.replace(/\\/g, "/").replace(/^\/+/, "");
    const abs = path.resolve(this.root, clean);
    if (abs !== this.root && !abs.startsWith(this.root + path.sep)) throw new MirrorError("Ruta fuera del espejo", "BAD_PATH");
    return abs;
  }

  private statePath(project: string): string {
    if (!PROJECT_RE.test(project)) throw new MirrorError(`Proyecto no válido: ${project}`, "BAD_REQUEST");
    return this.abs(`${project}/.sync.json`);
  }

  async loadState(project: string): Promise<SyncState> {
    try {
      const state = JSON.parse(await fs.readFile(this.statePath(project), "utf8")) as Partial<SyncState>;
      return { ...state, version: 1, project, issues: state.issues || {} };
    } catch {
      return { version: 1, project, issues: {} };
    }
  }

  async saveState(state: SyncState): Promise<void> {
    const file = this.statePath(state.project);
    await fs.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(state, null, 2));
    await fs.rename(tmp, file);
  }

  private async readText(rel: string): Promise<string | null> {
    const file = this.abs(rel);
    try {
      return await fs.readFile(file, "utf8");
    } catch {
      return null;
    }
  }

  private async writeText(rel: string, text: string): Promise<void> {
    const file = this.abs(rel);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, text);
  }

  private async removeFile(rel: string): Promise<void> {
    await fs.rm(this.abs(rel), { force: true });
    // Limpia carpetas de épica que se quedan vacías al renombrar
    let dir = path.dirname(this.abs(rel));
    while (dir.startsWith(this.root + path.sep) && path.dirname(dir) !== this.root) {
      const left = await fs.readdir(dir).catch(() => ["x"]);
      if (left.length > 0) break;
      await fs.rmdir(dir).catch(() => undefined);
      dir = path.dirname(dir);
    }
  }

  // ── Campos ─────────────────────────────────────────────────────────────────

  async fieldMap(): Promise<FieldMap> {
    if (this.map) return this.map;
    const all = await this.jira.getFields();
    const find = (ref: string) =>
      all.find((f) => f.id === ref) || all.find((f) => normName(f.name) === normName(ref));
    const rich = (f: JiraField) => f.id === "description" || Boolean(f.schema?.custom?.endsWith(":textarea"));
    const sprint = all.find((f) => f.schema?.custom === "com.pyxis.greenhopper.jira:gh-sprint") || find("Sprint");
    const acc = this.opts.acceptanceField ? find(this.opts.acceptanceField) : undefined;
    if (this.opts.acceptanceField && !acc) {
      throw new MirrorError(`El campo de criterios «${this.opts.acceptanceField}» no existe en Jira`, "BAD_CONFIG");
    }
    const functional = (this.opts.functionalFieldNames ?? [])
      .map(find)
      .filter((f): f is JiraField => Boolean(f) && f!.id !== acc?.id && f!.id !== "description")
      .map((f) => ({ id: f.id, name: f.name, rich: rich(f) }));
    this.map = {
      storyPoints: this.opts.storyPointsField,
      sprint: sprint?.id,
      acceptance: acc ? { id: acc.id, rich: rich(acc) } : undefined,
      functional,
    };
    return this.map;
  }

  private async fetchFields(): Promise<string[]> {
    const map = await this.fieldMap();
    return [
      "summary", "description", "status", "assignee", "reporter", "labels", "priority", "parent", "issuetype", "updated", "project",
      map.storyPoints,
      ...(map.sprint ? [map.sprint] : []),
      ...(map.acceptance ? [map.acceptance.id] : []),
      ...map.functional.map((f) => f.id),
    ];
  }

  private async search(jql: string, onPage?: (count: number) => void, max = MIRROR_MAX): Promise<JiraIssue[]> {
    return this.jira.searchIssues(jql, max, await this.fetchFields(), onPage);
  }

  /** Límite de la búsqueda de proyecto (sobrescribible en pruebas). */
  protected mirrorMax(): number {
    return MIRROR_MAX;
  }

  private async byKeys(keys: string[]): Promise<JiraIssue[]> {
    const out: JiraIssue[] = [];
    for (const part of chunks([...new Set(keys)], CHUNK)) out.push(...(await this.search(`key in (${part.join(",")}) ORDER BY key ASC`)));
    return out;
  }

  private async childrenOf(keys: string[]): Promise<JiraIssue[]> {
    const out: JiraIssue[] = [];
    for (const part of chunks([...new Set(keys)], CHUNK)) out.push(...(await this.search(`parent in (${part.join(",")}) ORDER BY key ASC`)));
    return out;
  }

  /** Issues de fichero (épicas/historias) + subtareas de las historias. */
  private async fetchFiles(fileKeys: string[]): Promise<{ files: IssueView[]; tasks: Map<string, IssueView[]> }> {
    const map = await this.fieldMap();
    const files = (await this.byKeys(fileKeys)).map((i) => toView(i, map)).filter((v) => !v.isSubtask);
    const storyKeys = files.filter((v) => !v.isEpic).map((v) => v.key);
    const tasks = new Map<string, IssueView[]>();
    if (storyKeys.length > 0) {
      for (const issue of await this.childrenOf(storyKeys)) {
        const v = toView(issue, map);
        if (!v.isSubtask || !v.parent) continue;
        tasks.set(v.parent.key, [...(tasks.get(v.parent.key) || []), v]);
      }
    }
    return { files, tasks };
  }

  // ── Pull ──────────────────────────────────────────────────────────────────

  /**
   * Baja un proyecto, solo las issues de un tablero del proyecto, una épica (con sus historias) o una historia/tarea.
   * Nunca baja todos los proyectos: sin clave, el proyecto es obligatorio.
   */
  async pull(input: { project?: string; key?: string; board?: number; boardName?: string }, onProgress?: (p: PullProgress) => void): Promise<PullResult> {
    onProgress?.({ phase: "search", done: 0, total: 0 });
    await this.ensureRoot();
    const map = await this.fieldMap();
    let project = (input.project || "").toUpperCase();
    let files: IssueView[];
    let tasks: Map<string, IssueView[]>;
    const board = input.key ? undefined : input.board;
    if (board !== undefined && !(Number.isInteger(board) && board > 0)) throw new MirrorError(`Tablero no válido: ${input.board}`, "BAD_REQUEST");
    let truncated = false;
    let searched: number | undefined;

    if (input.key) {
      const key = input.key.toUpperCase();
      if (!KEY_RE.test(key)) throw new MirrorError(`Clave no válida: ${input.key}`, "BAD_REQUEST");
      const [issue] = await this.byKeys([key]);
      if (!issue) throw new MirrorError(`No existe el issue ${key}`, "NOT_FOUND");
      const view = toView(issue, map);
      project = view.project;
      let fileKeys = [key];
      if (view.isSubtask && view.parent) fileKeys = [view.parent.key];
      else if (view.isEpic) {
        const children = (await this.childrenOf([key])).map((i) => toView(i, map)).filter((v) => !v.isSubtask);
        fileKeys = [key, ...children.map((c) => c.key)];
      }
      ({ files, tasks } = await this.fetchFiles(fileKeys));
    } else {
      if (!PROJECT_RE.test(project)) throw new MirrorError("Indica un proyecto o una clave", "BAD_REQUEST");
      const max = this.mirrorMax();
      if (board) {
        if (!this.jira.getBoardIssuesJql) throw new MirrorError("El cliente de Jira no permite bajar por tablero", "BAD_REQUEST");
        // Claves del tablero (acotadas al proyecto); las subtareas aportan su historia y las historias su épica
        const onBoard = await this.jira.getBoardIssuesJql(board, mirrorJql({ project, board }), max);
        searched = onBoard.length;
        truncated = onBoard.length >= max;
        onProgress?.({ phase: "search", done: onBoard.length, total: 0 });
        const keys = new Set<string>();
        for (const i of onBoard) {
          const v = toView(i, map);
          if (v.project !== project) continue;
          if (v.isSubtask) {
            if (v.parent) keys.add(v.parent.key);
          } else {
            keys.add(v.key);
            if (v.parent?.isEpic) keys.add(v.parent.key);
          }
        }
        ({ files, tasks } = keys.size ? await this.fetchFiles([...keys]) : { files: [], tasks: new Map() });
        files = files.filter((v) => v.project === project);
      } else {
        const raw = await this.search(mirrorJql({ project }), (count) => onProgress?.({ phase: "search", done: count, total: 0 }), max);
        searched = raw.length;
        truncated = raw.length >= max;
        const all = raw.map((i) => toView(i, map));
        files = all.filter((v) => !v.isSubtask);
        tasks = new Map();
        for (const v of all) {
          if (v.isSubtask && v.parent) tasks.set(v.parent.key, [...(tasks.get(v.parent.key) || []), v]);
        }
      }
    }

    const state = await this.loadState(project);
    const result: PullResult = { project, ...(board ? { board } : {}), written: [], unchanged: 0, skippedDirty: [], conflicts: [], removed: [], total: files.length };
    if (truncated) {
      result.truncated = true;
      result.searched = searched;
    }
    // Hoy la bajada no borra ficheros de issues ausentes; si se añade una limpieza, debe omitirse con `truncated`
    // (un resultado parcial no prueba que un issue ya no exista).
    onProgress?.({ phase: "write", done: 0, total: files.length });
    for (const view of files) {
      const r = await this.writeIssueFile(state, view, tasks.get(view.key) || [], map, false);
      const e = state.issues[view.key];
      if (board && e && !e.parent) e.boards = [...new Set([...(e.boards || []), board])].sort((a, b) => a - b);
      if (r === "written") result.written.push(view.key);
      else if (r === "unchanged") result.unchanged++;
      else {
        result.skippedDirty.push(view.key);
        if (r === "conflict") result.conflicts.push(view.key);
      }
      onProgress?.({ phase: "write", done: result.written.length + result.unchanged + result.skippedDirty.length, total: files.length });
    }
    if (board) {
      // Pertenencia fiable: lo que ya no está en el tablero deja de contar como suyo
      const seen = new Set(files.map((v) => v.key));
      for (const [k, e] of Object.entries(state.issues)) {
        if (!e.parent && e.boards?.includes(board) && !seen.has(k)) {
          e.boards = e.boards.filter((b) => b !== board);
          if (!e.boards.length) delete e.boards;
        }
      }
    }
    state.lastPull = new Date().toISOString();
    if (board) {
      const prev = (state.boards || []).find((b) => b.id === board);
      const reg: MirroredBoard = { id: board, ...(input.boardName || prev?.name ? { name: input.boardName || prev?.name } : {}), project, pulledAt: state.lastPull };
      state.boards = [...(state.boards || []).filter((b) => b.id !== board), reg].sort((a, b) => a.id - b.id);
    }
    await this.saveState(state);
    return result;
  }

  private async isDirty(entry: SyncEntry | undefined): Promise<boolean> {
    if (!entry?.fileHash) return false;
    const text = await this.readText(entry.file);
    return text !== null && hashText(text) !== entry.fileHash;
  }

  private async writeIssueFile(
    state: SyncState,
    view: IssueView,
    tasks: IssueView[],
    map: FieldMap,
    force: boolean
  ): Promise<"written" | "unchanged" | "dirty" | "conflict"> {
    const entry = state.issues[view.key];
    if (!force && entry && (await this.isDirty(entry))) {
      const taskEntries = Object.entries(state.issues).filter(([, e]) => e.parent === view.key);
      const remoteChanged =
        entry.remoteUpdated !== view.updated ||
        tasks.some((t) => state.issues[t.key]?.remoteUpdated !== t.updated) ||
        taskEntries.some(([k]) => !tasks.some((t) => t.key === k));
      if (remoteChanged) {
        entry.conflict = true;
        return "conflict";
      }
      return "dirty";
    }

    const rel = filePath(view);
    const text = renderFile(view, tasks, map);
    const previous = entry ? await this.readText(entry.file) : null;
    if (entry && entry.file !== rel && previous !== null) await this.removeFile(entry.file);
    const current = await this.readText(rel);
    const unchanged = current === text && entry?.file === rel;
    if (!unchanged) await this.writeText(rel, text);

    for (const [k, e] of Object.entries(state.issues)) if (e.parent === view.key) delete state.issues[k];
    state.issues[view.key] = {
      file: rel,
      remoteUpdated: view.updated,
      base: hashFields(canonicalFields(view, map)),
      fileHash: hashText(text),
      lossy: view.lossy.length ? view.lossy : undefined,
      ...(entry?.boards?.length ? { boards: entry.boards } : {}),
      meta: {
        type: view.type,
        status: view.status,
        ...(view.assignee ? { assignee: view.assignee.name, assigneeId: view.assignee.accountId } : {}),
        ...(view.reporter ? { reporter: view.reporter.name, reporterId: view.reporter.accountId } : {}),
      },
    };
    for (const t of tasks) {
      state.issues[t.key] = {
        file: rel,
        parent: view.key,
        remoteUpdated: t.updated,
        base: hashFields(canonicalFields(t, map, true)),
        lossy: t.lossy.length ? t.lossy : undefined,
      };
    }
    return unchanged ? "unchanged" : "written";
  }

  // ── Árbol y ficheros ───────────────────────────────────────────────────────

  async projects(): Promise<string[]> {
    await this.ensureRoot();
    const entries = await fs.readdir(this.root, { withFileTypes: true });
    return entries.filter((e) => e.isDirectory() && PROJECT_RE.test(e.name)).map((e) => e.name).sort();
  }

  async tree(project: string): Promise<TreeNode[]> {
    const state = await this.loadState(project);
    const byFile = new Map<string, SyncEntry & { key: string }>();
    for (const [key, e] of Object.entries(state.issues)) if (!e.parent) byFile.set(e.file, { ...e, key });
    const conflictFiles = new Set(Object.values(state.issues).filter((e) => e.conflict).map((e) => e.file));
    const sourceCache = new Map<string, string[]>();
    const walk = async (rel: string): Promise<TreeNode[]> => {
      const entries = await fs.readdir(this.abs(rel), { withFileTypes: true }).catch(() => []);
      const nodes: TreeNode[] = [];
      for (const e of entries) {
        if (e.name.startsWith(".")) continue;
        const p = `${rel}/${e.name}`;
        if (e.isDirectory()) {
          const children = await walk(p);
          nodes.push({
            name: e.name,
            path: p,
            type: "dir",
            key: /^([A-Za-z][A-Za-z0-9_]*-\d+)\s/.exec(e.name)?.[1],
            dirty: children.some((c) => c.dirty),
            conflict: children.some((c) => c.conflict),
            children,
          });
        } else if (e.name.endsWith(".md")) {
          const entry = byFile.get(p);
          const text = await this.readText(p);
          if (!entry && text !== null && e.name.startsWith(`${DRAFT_KEY}-`)) {
            const doc = parseFile(text);
            if (isDraft(doc)) {
              const dm = draftMeta(doc);
              const boards = this.draftBoards(state, dm.parent, dm.board);
              const links = dm.links.map((l) => l.key);
              const srcIssues = dm.source ? await this.sourceIssues(dm.source, sourceCache) : [];
              nodes.push({
                name: e.name.replace(/\.md$/, ""),
                path: p,
                type: "file",
                title: doc.summary,
                issueType: dm.type,
                status: "Borrador",
                draft: true,
                dirty: true,
                conflict: false,
                ...(boards ? { boards } : {}),
                ...(dm.parent ? { parent: dm.parent } : {}),
                ...(links.length ? { links } : {}),
                ...(dm.source ? { source: dm.source } : {}),
                origins: draftOrigins(dm.parent, links, srcIssues),
              });
              continue;
            }
          }
          const title = text ? /^#\s+[A-Za-z][A-Za-z0-9_]*-\d+\s+·\s+(.+)$/m.exec(text)?.[1]?.trim() : undefined;
          // Ficheros bajados antes de guardar `meta` en .sync.json: se recupera del front-matter
          const m = entry?.meta ?? (text ? frontMatterMeta(text) : undefined);
          nodes.push({
            ...(m
              ? { issueType: m.type, status: m.status, assignee: m.assignee, assigneeId: m.assigneeId, reporter: m.reporter, reporterId: m.reporterId }
              : {}),
            ...(entry?.boards ? { boards: entry.boards } : {}),
            name: e.name.replace(/\.md$/, ""),
            path: p,
            type: "file",
            title,
            key: entry?.key ?? /^([A-Za-z][A-Za-z0-9_]*-\d+)\s/.exec(e.name)?.[1],
            dirty: !entry || (text !== null && hashText(text) !== entry.fileHash),
            conflict: conflictFiles.has(p),
          });
        }
      }
      // Ficheros (épicas) primero y su carpeta justo después; _sin-epica al final
      const sortKey = (n: TreeNode) => (n.name === "_sin-epica" ? "~" : `${n.name}${n.type === "file" ? "" : " /"}`);
      return nodes.sort((a, b) => sortKey(a).localeCompare(sortKey(b), "es", { numeric: true }));
    };
    return inheritDraftOrigins(nestEpics(await walk(project)));
  }

  /** `issues` del change.json del cambio de generación (solo si se conoce la raíz de Atalaya). */
  private async sourceIssues(source: string, cache: Map<string, string[]>): Promise<string[]> {
    if (!this.opts.atalayaRoot || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(source)) return [];
    let v = cache.get(source);
    if (!v) {
      try {
        const c = JSON.parse(await fs.readFile(path.join(this.opts.atalayaRoot, "changes", source, "change.json"), "utf8"));
        v = Array.isArray(c?.issues) ? c.issues.filter((k: unknown) => typeof k === "string") : [];
      } catch {
        v = [];
      }
      cache.set(source, v!);
    }
    return v!;
  }

  async read(rel: string): Promise<{ path: string; text: string; key?: string; dirty: boolean; conflict: boolean }> {
    if (!rel.endsWith(".md")) throw new MirrorError("Solo ficheros .md del espejo", "BAD_PATH");
    const text = await this.readText(rel);
    if (text === null) throw new MirrorError(`No existe ${rel}`, "NOT_FOUND");
    const project = rel.split("/")[0];
    const state = await this.loadState(project);
    const found = Object.entries(state.issues).find(([, e]) => e.file === rel && !e.parent);
    return {
      path: rel,
      text,
      key: found?.[0],
      dirty: !found || hashText(text) !== found[1].fileHash,
      conflict: Object.values(state.issues).some((e) => e.file === rel && e.conflict),
    };
  }

  async write(rel: string, text: string): Promise<void> {
    if (!rel.endsWith(".md")) throw new MirrorError("Solo ficheros .md del espejo", "BAD_PATH");
    if ((await this.readText(rel)) === null) throw new MirrorError(`No existe ${rel} (baja antes el issue)`, "NOT_FOUND");
    await this.writeText(rel, text.replace(/\r\n/g, "\n"));
  }

  /** Busca el fichero de un issue (épica, historia o tarea) por clave. */
  async locate(key: string): Promise<{ project: string; file: string; fileKey: string } | null> {
    const k = key.toUpperCase();
    const project = k.split("-")[0];
    const state = await this.loadState(project);
    const e = state.issues[k];
    return e ? { project, file: e.file, fileKey: e.parent ?? k } : null;
  }

  async dirtyFiles(project: string): Promise<string[]> {
    const state = await this.loadState(project);
    const out: string[] = [];
    for (const e of Object.values(state.issues)) if (!e.parent && (await this.isDirty(e))) out.push(e.file);
    out.push(...(await this.draftFiles(project)));
    return [...new Set(out)].sort();
  }

  /** Ficheros borrador (`NUEVA-*.md` con `key: NUEVA`) de un proyecto. */
  async draftFiles(project: string): Promise<string[]> {
    const state = await this.loadState(project);
    const known = new Set(Object.values(state.issues).map((e) => e.file));
    const out: string[] = [];
    const walk = async (rel: string) => {
      const entries = await fs.readdir(this.abs(rel), { withFileTypes: true }).catch(() => []);
      for (const e of entries) {
        if (e.name.startsWith(".")) continue;
        const p = `${rel}/${e.name}`;
        if (e.isDirectory()) await walk(p);
        else if (e.name.startsWith(`${DRAFT_KEY}-`) && e.name.endsWith(".md") && !known.has(p)) {
          const text = await this.readText(p);
          if (text !== null && isDraft(parseFile(text))) out.push(p);
        }
      }
    };
    await walk(project);
    return out.sort();
  }

  /** Tableros de un borrador: los de su padre o, si no tiene, el tablero destino del front-matter. */
  private draftBoards(state: SyncState, parent: string, board: string): number[] | undefined {
    const fromParent = parent ? state.issues[parent]?.boards : undefined;
    if (fromParent?.length) return fromParent;
    const n = Number(board);
    return Number.isInteger(n) && n > 0 ? [n] : undefined;
  }

  /** Tableros bajados de todos los proyectos del espejo (registro de .sync.json; los antiguos se reconstruyen sin nombre). */
  async mirroredBoards(): Promise<MirroredBoard[]> {
    const out: MirroredBoard[] = [];
    for (const project of await this.projects()) {
      const state = await this.loadState(project);
      const reg = new Map((state.boards || []).map((b) => [b.id, b]));
      for (const e of Object.values(state.issues)) for (const id of e.boards || []) if (!reg.has(id)) reg.set(id, { id, project });
      out.push(...reg.values());
    }
    return out.sort((a, b) => a.project.localeCompare(b.project) || a.id - b.id);
  }

  // ── Preview ────────────────────────────────────────────────────────────────

  private async resolveUser(label: string, warnings: string[], key: string): Promise<string | null | undefined> {
    const value = label.trim();
    if (!value) return null;
    const m = /\(([^()]+)\)\s*$/.exec(value);
    if (m) return m[1].trim();
    const users = await this.jira.searchUsers(value, 10);
    const exact = users.filter((u) => normName(u.displayName) === normName(value));
    const pick = exact.length === 1 ? exact[0] : users.length === 1 ? users[0] : undefined;
    if (!pick) {
      warnings.push(`${key}: no se encuentra un único usuario «${value}»; el asignado no se sube (usa «Nombre (accountId)»).`);
      return undefined;
    }
    return pick.accountId;
  }

  private toJiraValue(field: string, value: string, map: FieldMap, local: Fields): Record<string, unknown> {
    const rich = (md: string) => (md ? markdownToAdf(md) : null);
    switch (field) {
      case "summary":
        return { summary: value };
      case "description":
      case "acceptance":
        if (map.acceptance) {
          return field === "description"
            ? { description: rich(value) }
            : { [map.acceptance.id]: map.acceptance.rich ? rich(value) : value || null };
        }
        return { description: rich(joinAcceptance(local.description, local.acceptance)) };
      case "storyPoints": {
        if (!value) return { [map.storyPoints]: null };
        const n = Number(value.replace(",", "."));
        if (!Number.isFinite(n)) throw new MirrorError(`Story points no numérico: «${value}»`, "BAD_VALUE");
        return { [map.storyPoints]: n };
      }
      case "labels":
        return { labels: parseLabels(value) };
      case "priority":
        return value ? { priority: { name: value } } : {};
      default:
        if (field.startsWith("fn:")) {
          const fn = map.functional.find((f) => `fn:${f.id}` === field)!;
          return { [fn.id]: fn.rich ? rich(value) : value || null };
        }
        return {};
    }
  }

  /** Calcula el plan de subida de unos ficheros (por defecto, los modificados de los proyectos indicados). */
  async preview(input: { paths?: string[]; project?: string; projects?: string[] }): Promise<Plan> {
    const map = await this.fieldMap();
    let files = input.paths?.length ? input.paths : [];
    if (!files.length) {
      const projects = input.project ? [input.project] : input.projects || [];
      for (const p of projects) files.push(...(await this.dirtyFiles(p.toUpperCase())));
    }
    files = [...new Set(files)];
    const plan: Plan = {
      planId: randomUUID(), createdAt: Date.now(), ops: [], conflicts: [], warnings: [], files, fileHashes: {}, keepFiles: [],
    };
    const states = new Map<string, SyncState>();

    for (const rel of files) {
      const project = rel.split("/")[0];
      if (!states.has(project)) states.set(project, await this.loadState(project));
      const state = states.get(project)!;
      const text = await this.readText(rel);
      if (text === null) {
        plan.warnings.push(`${rel}: no existe.`);
        continue;
      }
      const doc = parseFile(text);
      if (isDraft(doc)) {
        await this.previewDraft(plan, rel, project, doc, text, map);
        continue;
      }
      const entry = state.issues[doc.key];
      if (!doc.key || !entry || entry.parent) {
        plan.warnings.push(`${rel}: no corresponde a un issue bajado (front-matter «key»); baja antes el issue.`);
        continue;
      }
      if (entry.file !== rel) {
        plan.warnings.push(`${rel}: la clave ${doc.key} pertenece a otro fichero (${entry.file}).`);
        continue;
      }

      const taskKeys = Object.entries(state.issues).filter(([, e]) => e.parent === doc.key).map(([k]) => k);
      const remote = new Map((await this.byKeys([doc.key, ...taskKeys])).map((i) => [i.key, toView(i, map)]));
      const fileView = remote.get(doc.key);
      if (!fileView) {
        plan.warnings.push(`${doc.key}: ya no existe en Jira (o no tienes acceso).`);
        continue;
      }

      plan.fileHashes[rel] = hashText(text);
      const warningsBefore = plan.warnings.length;
      const { fields: local, unknownSections } = localFields(doc, map);
      for (const s of unknownSections) plan.warnings.push(`${doc.key}: la sección «${s}» no corresponde a ningún campo; se conserva en local y no se sube.`);
      if (fileView.isEpic && doc.hasTasks && doc.tasks.length) plan.warnings.push(`${doc.key}: las épicas no tienen tareas en el espejo; la sección «Tareas» se ignora.`);

      await this.diffIssue(plan, state, {
        key: doc.key, file: rel, fileKey: doc.key, project, local, view: fileView, map, asTask: false,
      });

      if (!fileView.isEpic) {
        const seen = new Set<string>();
        for (const task of doc.tasks) {
          if (task.isNew) {
            if (!task.summary) {
              plan.warnings.push(`${doc.key}: hay una «### NUEVA:» sin título; se ignora.`);
              continue;
            }
            const op: PlanOp = {
              kind: "create", file: rel, fileKey: doc.key, project, conflict: false, summary: task.summary,
              changes: [{ field: "summary", label: "Título", from: "", to: task.summary }],
              payload: {},
            };
            const tf = localTaskFields(task);
            if (tf.description) {
              op.changes.push({ field: "description", label: "Descripción", from: "", to: tf.description });
              op.payload.description = markdownToAdf(tf.description);
            }
            if (tf.assignee) {
              const id = await this.resolveUser(tf.assignee, plan.warnings, `NUEVA «${task.summary}»`);
              if (id) {
                op.changes.push({ field: "assignee", label: "Asignado", from: "", to: tf.assignee });
                op.assignee = id;
              }
            }
            plan.ops.push(op);
            continue;
          }
          const key = task.key!;
          seen.add(key);
          const tEntry = state.issues[key];
          const tView = remote.get(key);
          if (!tEntry || tEntry.parent !== doc.key || !tView) {
            plan.warnings.push(`${doc.key}: la tarea ${key} no es una subtarea bajada de esta historia; se ignora.`);
            continue;
          }
          await this.diffIssue(plan, state, {
            key, file: rel, fileKey: doc.key, project, local: localTaskFields(task), view: tView, map, asTask: true,
          });
        }
        for (const k of taskKeys) {
          if (!seen.has(k)) plan.warnings.push(`${doc.key}: se ha quitado la tarea ${k} del fichero; no se borra en Jira (fuera de alcance).`);
        }
      }
      if (plan.warnings.length > warningsBefore) plan.keepFiles.push(rel);
    }

    // Borradores: épicas primero; los que cuelgan de otro borrador del plan, al final
    const rank = (o: PlanOp) => (o.kind !== "createIssue" ? 0 : o.parentRef ? 3 : isEpicType({ name: o.type }) ? 1 : 2);
    plan.ops = plan.ops.map((o, i) => [o, i] as const).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([o]) => o);
    for (const state of states.values()) await this.saveState(state);
    this.prunePlans();
    this.plans.set(plan.planId, plan);
    return plan;
  }

  /** Op `createIssue` de un fichero borrador; cualquier campo/valor no resoluble → aviso y el borrador no se crea. */
  private async previewDraft(plan: Plan, rel: string, project: string, doc: ReturnType<typeof parseFile>, text: string, map: FieldMap): Promise<void> {
    const id = `${rel} (borrador)`;
    const skip = (msg: string) => {
      plan.warnings.push(`${id}: ${msg}; el borrador no se crea.`);
      plan.keepFiles.push(rel);
    };
    const dm = draftMeta(doc);
    if (!dm.type) return skip("falta «type» en el front-matter");
    if (!doc.summary) return skip("falta el título (`# NUEVA · <título>`)");
    if (doc.hasTasks) return skip("un borrador no admite la sección «Tareas» (no se generan subtareas)");
    if (dm.badLinks.length) return skip(`enlaces no válidos (${dm.badLinks.join(", ")}; usa <tipo>:<clave>)`);
    let parent: string | undefined;
    let parentRef: string | undefined;
    if (dm.parent) {
      if (KEY_RE.test(dm.parent)) parent = dm.parent;
      else if (dm.parent.toUpperCase().startsWith(`${DRAFT_KEY}-`)) parentRef = dm.parent;
      else return skip(`padre no válido «${dm.parent}»`);
    }
    let meta: JiraCreateMeta | undefined;
    if (this.jira.getCreateMeta) {
      try {
        meta = await this.jira.getCreateMeta(project, dm.type);
      } catch (error) {
        if ((error as { code?: string }).code === "SESSION_EXPIRED") throw error;
        return skip((error as Error).message.split("\n")[0]);
      }
      if (meta.subtask) return skip(`«${dm.type}» es un tipo de subtarea (no se generan subtareas)`);
    }
    const all = await this.jira.getFields();
    const payload: Record<string, unknown> = {};
    const changes: PlanChange[] = [
      { field: "ro:type", label: "Tipo", from: "", to: dm.type },
      { field: "summary", label: "Título", from: "", to: doc.summary },
    ];
    if (parent || parentRef) changes.push({ field: "ro:parent", label: "Padre", from: "", to: parent || `${parentRef} (borrador del mismo plan)` });
    for (const [name, value] of Object.entries(dm.fields)) {
      const f = all.find((x) => x.id === name) || all.find((x) => normName(x.name) === normName(name));
      const mf = meta ? meta.fields.find((x) => (f && x.fieldId === f.id) || normName(x.name) === normName(name) || x.fieldId === name) : undefined;
      if (!f && !mf) return skip(`el campo «${name}» no existe en Jira`);
      if (meta && !mf) return skip(`el campo «${name}» no se puede informar al crear «${dm.type}» en ${project}`);
      const fieldId = mf?.fieldId || f!.id;
      const schema = mf?.schema || f?.schema;
      let v: unknown = value;
      if (mf?.allowedValues?.length) {
        const av = mf.allowedValues.find((a) => [a.value, a.name, a.id].some((x) => x !== undefined && normName(String(x)) === normName(value)));
        if (!av) return skip(`valor «${value}» no permitido en «${name}» (permitidos: ${mf.allowedValues.map((a) => a.value ?? a.name ?? a.id).join(", ")})`);
        v = av.value !== undefined ? { value: av.value } : av.name !== undefined ? { name: av.name } : { id: av.id };
      } else if (schema?.type === "number") {
        const n = Number(String(value).replace(",", "."));
        if (!Number.isFinite(n)) return skip(`«${name}» debe ser numérico («${value}»)`);
        v = n;
      } else if (schema?.custom?.endsWith(":textarea")) v = value ? markdownToAdf(value) : null;
      payload[fieldId] = schema?.type === "array" && !Array.isArray(v) ? [v] : v;
      changes.push({ field: `field:${fieldId}`, label: name, from: "", to: value });
    }
    // Descripción: descripción + secciones extra (p.ej. «Preguntas abiertas»); criterios según el sitio
    const { fields: local, unknownSections } = localFields(doc, map);
    const extra = doc.sections.filter((s) => unknownSections.includes(s.name)).map((s) => `## ${s.name}\n\n${s.body}`.trim());
    const description = [local.description, ...extra].filter(Boolean).join("\n\n");
    if (map.acceptance) {
      if (description) payload.description = markdownToAdf(description);
      if (local.acceptance) payload[map.acceptance.id] = map.acceptance.rich ? markdownToAdf(local.acceptance) : local.acceptance;
    } else {
      const d = joinAcceptance(description, local.acceptance);
      if (d) payload.description = markdownToAdf(d);
    }
    if (description) changes.push({ field: "description", label: "Descripción", from: "", to: description });
    if (local.acceptance) changes.push({ field: "acceptance", label: "Criterios de aceptación", from: "", to: local.acceptance });
    if (dm.labels.length) {
      payload.labels = dm.labels;
      changes.push({ field: "labels", label: "Etiquetas", from: "", to: dm.labels.join(", ") });
    }
    if (dm.links.length) changes.push({ field: "links", label: "Enlaces", from: "", to: dm.links.map((l) => `${l.type} → ${l.key}`).join(", ") });
    plan.fileHashes[rel] = hashText(text);
    plan.ops.push({
      kind: "createIssue", file: rel, fileKey: DRAFT_KEY, project, conflict: false, summary: doc.summary, changes, payload,
      type: dm.type, ...(parent ? { parent } : {}), ...(parentRef ? { parentRef } : {}), links: dm.links, ...(dm.board ? { board: dm.board } : {}),
    });
  }

  /**
   * Fija la épica padre (campo `parent`) de un borrador de tipo Épica antes de subirlo. Valida el formato de la clave
   * y, si Jira responde, que exista y sea una Épica; escribe `parent: <clave>` en el front-matter (no toca Jira).
   * Si Jira no deja consultar la clave (error distinto de sesión), se guarda igual y se devuelve un aviso.
   */
  async setDraftParent(rel: string, parentKey: string): Promise<{ file: string; parent: string; summary?: string; warning?: string }> {
    const key = String(parentKey || "").trim().toUpperCase();
    if (!KEY_RE.test(key)) throw new MirrorError(`Clave de épica no válida «${parentKey}» (formato PROYECTO-123)`, "BAD_REQUEST");
    const text = await this.readText(rel);
    if (text === null) throw new MirrorError(`No existe el fichero ${rel}`, "NOT_FOUND");
    const doc = parseFile(text);
    if (doc.key !== DRAFT_KEY) throw new MirrorError(`${rel} no es un borrador (key: NUEVA)`, "BAD_REQUEST");
    const dm = draftMeta(doc);
    if (!isEpicType({ name: dm.type })) throw new MirrorError(`${rel} no es un borrador de tipo Épica`, "BAD_REQUEST");
    if (dm.parent) throw new MirrorError(`${rel} ya tiene padre (${dm.parent})`, "BAD_REQUEST");
    let summary: string | undefined;
    let warning: string | undefined;
    try {
      const found = await this.jira.searchIssues(`key = ${key}`, 1, ["summary", "issuetype"]);
      const issue = found.find((i) => i.key.toUpperCase() === key);
      if (!issue) throw new MirrorError(`La épica ${key} no existe en Jira (o no tienes acceso)`, "NOT_FOUND");
      const f = issue.fields as Record<string, unknown>;
      const it = (f.issuetype || {}) as { name?: string };
      if (!isEpicType({ name: it.name || "" })) throw new MirrorError(`${key} no es una Épica (es «${it.name || "?"}»)`, "BAD_REQUEST");
      summary = typeof f.summary === "string" ? f.summary : undefined;
    } catch (error) {
      if (error instanceof MirrorError || (error as { code?: string }).code === "SESSION_EXPIRED") throw error;
      // Jira responde 400 a JQL con una clave inexistente
      if (/does not exist|no existe|not exist/i.test((error as Error).message)) throw new MirrorError(`La épica ${key} no existe en Jira (o no tienes acceso)`, "NOT_FOUND");
      warning = `No se pudo comprobar ${key} en Jira (${(error as Error).message.split("\n")[0]}); se guarda igualmente`;
    }
    const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
    if (!fm) throw new MirrorError(`${rel} no tiene front-matter`, "BAD_REQUEST");
    const lines = fm[1].split(/\r?\n/);
    const i = lines.findIndex((l) => /^parent\s*:/.test(l));
    if (i >= 0) lines[i] = `parent: ${key}`;
    else {
      const t = lines.findIndex((l) => /^type\s*:/.test(l));
      lines.splice(t >= 0 ? t + 1 : lines.length, 0, `parent: ${key}`);
    }
    const out = text.slice(0, fm.index) + `---\n${lines.join("\n")}\n---` + text.slice(fm.index + fm[0].length);
    await this.writeText(rel, out);
    return { file: rel, parent: key, ...(summary ? { summary } : {}), ...(warning ? { warning } : {}) };
  }

  /** Crea en Jira un borrador del plan, lo enlaza y reescribe el fichero con la clave real en su ruta canónica. */
  private async applyDraft(op: PlanOp, parentKey: string | undefined, map: FieldMap): Promise<{ key: string; linkErrors: string[] }> {
    const created = await this.jira.createIssue({
      project: { key: op.project },
      issuetype: { name: op.type },
      summary: op.summary,
      ...op.payload,
      ...(parentKey ? { parent: { key: parentKey } } : {}),
    });
    const linkErrors: string[] = [];
    for (const l of op.links || []) {
      try {
        if (!this.jira.createIssueLink) throw new Error("el cliente no permite enlazar");
        await this.jira.createIssueLink(l.type, created.key, l.key);
      } catch (error) {
        if ((error as { code?: string }).code === "SESSION_EXPIRED") throw error;
        linkErrors.push(`enlace ${l.type} → ${l.key}: ${(error as Error).message.split("\n")[0]}`);
      }
    }
    const state = await this.loadState(op.project);
    let view: IssueView | undefined;
    try {
      view = (await this.fetchFiles([created.key])).files[0];
    } catch {
      /* se reescribe solo la clave */
    }
    if (view) {
      await this.writeIssueFile(state, view, [], map, true);
      const e = state.issues[view.key];
      const boards = this.draftBoards(state, parentKey || "", op.board || "");
      if (e && boards) e.boards = [...new Set([...(e.boards || []), ...boards])].sort((a, b) => a - b);
      if (e && e.file !== op.file) await this.removeFile(op.file);
      await this.saveState(state);
    } else {
      const text = (await this.readText(op.file)) ?? "";
      await this.writeText(op.file, text.replace(/^key:\s*NUEVA\s*$/m, `key: ${created.key}`).replace(/^#\s+NUEVA\s*·/m, `# ${created.key} ·`));
    }
    return { key: created.key, linkErrors };
  }

  private async diffIssue(
    plan: Plan,
    state: SyncState,
    a: { key: string; file: string; fileKey: string; project: string; local: Fields; view: IssueView; map: FieldMap; asTask: boolean }
  ): Promise<void> {
    const entry = state.issues[a.key];
    entry.conflict = false; // se recalcula con el estado actual de Jira
    const remote = canonicalFields(a.view, a.map, a.asTask);
    const changed = Object.keys(a.local).filter((f) => hashText(a.local[f]) !== entry.base[f]);
    const readonly = changed.filter((f) => f.startsWith("ro:"));
    for (const f of readonly) {
      plan.warnings.push(`${a.key}: «${fieldLabel(f, a.map)}» es de solo lectura${f === "ro:status" ? " (usa una transición)" : ""}; no se sube.`);
    }
    let editable = changed.filter((f) => !f.startsWith("ro:"));
    const lossy = new Set(entry.lossy || []);
    for (const f of editable.filter((f) => lossy.has(f))) {
      plan.warnings.push(`${a.key}: «${fieldLabel(f, a.map)}» tiene contenido que Markdown no representa (imágenes, paneles, menciones…); no se sube para no perderlo.`);
    }
    editable = editable.filter((f) => !lossy.has(f));
    if (editable.length === 0) return;

    const remoteChanged = editable.filter((f) => hashText(remote[f]) !== entry.base[f]);
    const conflict = a.view.updated !== entry.remoteUpdated && remoteChanged.length > 0;
    if (conflict) {
      plan.conflicts.push(a.key);
      entry.conflict = true;
    }

    const op: PlanOp = { kind: "update", key: a.key, file: a.file, fileKey: a.fileKey, project: a.project, conflict, changes: [], payload: {}, remoteUpdated: a.view.updated };
    for (const f of editable) {
      // Si local y remoto ya coinciden no hay nada que subir
      if (a.local[f] === remote[f]) continue;
      op.changes.push({ field: f, label: fieldLabel(f, a.map), from: remote[f], to: a.local[f] });
      if (f === "assignee") {
        const id = await this.resolveUser(a.local[f], plan.warnings, a.key);
        if (id !== undefined) op.assignee = id;
        else op.changes.pop();
        continue;
      }
      try {
        Object.assign(op.payload, this.toJiraValue(f, a.local[f], a.map, a.local));
      } catch (error) {
        plan.warnings.push(`${a.key}: ${(error as Error).message}; no se sube.`);
        op.changes.pop();
      }
    }
    if (op.changes.length) plan.ops.push(op);
  }

  private prunePlans(): void {
    const now = Date.now();
    for (const [id, p] of this.plans) if (now - p.createdAt > PLAN_TTL_MS) this.plans.delete(id);
  }

  getPlan(planId: string): Plan | undefined {
    this.prunePlans();
    return this.plans.get(planId);
  }

  // ── Apply ──────────────────────────────────────────────────────────────────

  /** Ejecuta un plan confirmado. Solo issues sin conflicto; continúa issue a issue y reporta el resultado de cada uno. */
  async apply(planId: string): Promise<{
    applied: Array<{ key: string; kind: string; fields: string[] }>;
    created: Array<{ key: string; summary: string; parent: string }>;
    skipped: Array<{ key: string; reason: string }>;
    errors: Array<{ key: string; error: string; code?: string }>;
  }> {
    const plan = this.getPlan(planId);
    if (!plan) throw new MirrorError("El plan no existe o ha caducado (10 min): vuelve a previsualizar.", "PLAN_EXPIRED");
    this.plans.delete(planId);
    const map = await this.fieldMap();
    const result = {
      applied: [] as Array<{ key: string; kind: string; fields: string[] }>,
      created: [] as Array<{ key: string; summary: string; parent: string }>,
      skipped: [] as Array<{ key: string; reason: string }>,
      errors: [] as Array<{ key: string; error: string; code?: string }>,
    };
    const fileOk = new Map<string, boolean>();
    const okKeys = new Map<string, Set<string>>();
    let sessionLost = false;

    // Ficheros editados entre la previsualización y la confirmación: no se regeneran (no perder cambios locales)
    const changedFiles = new Set<string>();
    for (const file of new Set(plan.ops.map((o) => o.file))) {
      const text = await this.readText(file);
      if (text === null || hashText(text) !== plan.fileHashes[file]) changedFiles.add(file);
    }

    // Recomprueba conflictos: el issue pudo cambiar en Jira tras la previsualización
    const updateKeys = plan.ops.filter((o) => o.kind === "update" && !o.conflict).map((o) => o.key!);
    const current = new Map<string, string>();
    if (updateKeys.length) {
      try {
        for (const i of await this.byKeys(updateKeys)) current.set(i.key, String((i.fields as Record<string, unknown>).updated ?? ""));
      } catch (error) {
        const code = (error as { code?: string }).code;
        if (code === "SESSION_EXPIRED") sessionLost = true;
        else throw error;
      }
    }

    const draftKeys = new Map<string, string>();
    for (const op of plan.ops) {
      const id = op.key ?? `NUEVA «${op.summary}»`;
      if (op.kind === "createIssue") {
        if (sessionLost) {
          result.skipped.push({ key: id, reason: "Sesión de Jira caducada" });
          continue;
        }
        if (changedFiles.has(op.file)) {
          result.skipped.push({ key: id, reason: "El borrador cambió tras la previsualización (vuelve a previsualizar)" });
          continue;
        }
        const parentKey = op.parent || (op.parentRef ? draftKeys.get(op.parentRef.toLowerCase()) : undefined);
        if (op.parentRef && !parentKey) {
          result.skipped.push({ key: id, reason: `Su padre ${op.parentRef} (borrador) no se ha creado` });
          continue;
        }
        try {
          const r = await this.applyDraft(op, parentKey, map);
          draftKeys.set(op.file.split("/").pop()!.replace(/\.md$/, "").toLowerCase(), r.key);
          result.created.push({ key: r.key, summary: op.summary!, parent: parentKey || "" });
          for (const e of r.linkErrors) result.errors.push({ key: r.key, error: e });
        } catch (error) {
          const code = (error as { code?: string }).code;
          if (code === "SESSION_EXPIRED") sessionLost = true;
          const msg = (error as Error).message;
          result.errors.push({
            key: id,
            error: parentKey && code !== "SESSION_EXPIRED" ? `Jira no ha creado «${op.summary}» como hija de ${parentKey}: ${readableJiraError(msg)}` : msg,
            code,
          });
        }
        continue;
      }
      if (op.conflict) {
        result.skipped.push({ key: id, reason: "Conflicto: cambió en Jira desde la última bajada" });
        fileOk.set(op.file, false);
        continue;
      }
      if (sessionLost) {
        result.skipped.push({ key: id, reason: "Sesión de Jira caducada" });
        fileOk.set(op.file, false);
        continue;
      }
      if (op.kind === "update" && current.get(op.key!) !== op.remoteUpdated) {
        result.skipped.push({ key: id, reason: "Conflicto: cambió en Jira tras la previsualización (vuelve a previsualizar)" });
        fileOk.set(op.file, false);
        continue;
      }
      try {
        if (op.kind === "update") {
          if (Object.keys(op.payload).length) await this.jira.updateIssue(op.key!, op.payload);
          if (op.assignee !== undefined) await this.jira.assignIssue(op.key!, op.assignee);
          result.applied.push({ key: op.key!, kind: "update", fields: op.changes.map((c) => c.label) });
          okKeys.set(op.file, new Set([...(okKeys.get(op.file) || []), op.key!]));
        } else {
          let type = this.subtaskTypes.get(op.project);
          if (!type) {
            type = await this.jira.getSubtaskIssueType(op.project);
            this.subtaskTypes.set(op.project, type);
          }
          const created = await this.jira.createIssue({
            project: { key: op.project },
            issuetype: { name: type },
            parent: { key: op.fileKey },
            summary: op.summary,
            ...op.payload,
            ...(op.assignee ? { assignee: { accountId: op.assignee } } : {}),
          });
          result.created.push({ key: created.key, summary: op.summary!, parent: op.fileKey });
          okKeys.set(op.file, new Set([...(okKeys.get(op.file) || []), created.key]));
          // Reescribe la cabecera «### NUEVA: …» con la clave creada
          const text = await this.readText(op.file);
          if (text !== null) {
            const esc = op.summary!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            const re = new RegExp(`^###\\s+NUEVA:\\s*${esc}(?=\\s|$)`, "m");
            await this.writeText(op.file, text.replace(re, `### ${created.key} · ${op.summary}`));
          }
        }
        if (!fileOk.has(op.file)) fileOk.set(op.file, true);
      } catch (error) {
        const code = (error as { code?: string }).code;
        if (code === "SESSION_EXPIRED") sessionLost = true;
        result.errors.push({ key: id, error: (error as Error).message, code });
        fileOk.set(op.file, false);
      }
    }

    // Refresca el estado con lo que hay ahora en Jira. El .md solo se regenera si todo se aplicó, el fichero no
    // cambió desde la previsualización y no tenía contenido que no se sube; si no, solo se actualiza .sync.json.
    for (const [file, ok] of fileOk) {
      const fileKey = plan.ops.find((o) => o.file === file)!.fileKey;
      const project = file.split("/")[0];
      const state = await this.loadState(project);
      try {
        const done = okKeys.get(file) || new Set<string>();
        if (done.size === 0 && !ok) continue;
        const { files, tasks } = await this.fetchFiles([fileKey]);
        const view = files[0];
        if (!view) continue;
        if (ok && !changedFiles.has(file) && !plan.keepFiles.includes(file)) {
          await this.writeIssueFile(state, view, tasks.get(fileKey) || [], map, true);
        } else {
          const all = [view, ...(tasks.get(fileKey) || [])];
          for (const v of all) {
            if (!done.has(v.key)) continue;
            state.issues[v.key] = {
              ...(state.issues[v.key] || { file, parent: v.key === fileKey ? undefined : fileKey }),
              remoteUpdated: v.updated,
              base: hashFields(canonicalFields(v, map, v.key !== fileKey)),
              conflict: false,
            };
          }
        }
        await this.saveState(state);
      } catch (error) {
        result.errors.push({ key: fileKey, error: `No se pudo refrescar el espejo: ${(error as Error).message}` });
      }
    }
    return result;
  }

  // ── Conflictos ─────────────────────────────────────────────────────────────

  async diff(key: string): Promise<{ key: string; path: string; local: string; remote: string; conflict: boolean }> {
    const loc = await this.locate(key);
    if (!loc) throw new MirrorError(`${key} no está en el espejo`, "NOT_FOUND");
    const map = await this.fieldMap();
    const { files, tasks } = await this.fetchFiles([loc.fileKey]);
    if (!files[0]) throw new MirrorError(`${loc.fileKey} ya no existe en Jira`, "NOT_FOUND");
    const state = await this.loadState(loc.project);
    return {
      key: loc.fileKey,
      path: loc.file,
      local: (await this.readText(loc.file)) ?? "",
      remote: renderFile(files[0], tasks.get(loc.fileKey) || [], map),
      conflict: Object.values(state.issues).some((e) => e.file === loc.file && e.conflict),
    };
  }

  /** local = mantener el fichero (la próxima subida pisa Jira); remote = tomar Jira (sobrescribe el fichero). */
  async resolve(key: string, choice: "local" | "remote"): Promise<{ key: string; path: string; choice: string }> {
    const loc = await this.locate(key);
    if (!loc) throw new MirrorError(`${key} no está en el espejo`, "NOT_FOUND");
    const map = await this.fieldMap();
    const { files, tasks } = await this.fetchFiles([loc.fileKey]);
    const view = files[0];
    if (!view) throw new MirrorError(`${loc.fileKey} ya no existe en Jira`, "NOT_FOUND");
    const state = await this.loadState(loc.project);
    const taskViews = tasks.get(loc.fileKey) || [];
    if (choice === "remote") {
      await this.writeIssueFile(state, view, taskViews, map, true);
    } else {
      for (const v of [view, ...taskViews]) {
        const e = state.issues[v.key];
        if (!e) continue;
        e.remoteUpdated = v.updated;
        e.base = hashFields(canonicalFields(v, map, v.key !== loc.fileKey));
        e.conflict = false;
      }
    }
    await this.saveState(state);
    return { key: loc.fileKey, path: state.issues[loc.fileKey]?.file ?? loc.file, choice };
  }
}

export function formatPlan(plan: Plan): string {
  const lines = [`Plan ${plan.planId} — ${plan.ops.length} operación(es), ${plan.conflicts.length} conflicto(s)`];
  for (const op of plan.ops) {
    const head =
      op.kind === "createIssue"
        ? `+ Crear ${op.type}${op.parent || op.parentRef ? ` hija de ${op.parent || op.parentRef}` : ""}: «${op.summary}»`
        : op.kind === "create"
          ? `+ Crear subtarea de ${op.fileKey}: «${op.summary}»`
          : `~ ${op.key}`;
    lines.push(`${head}${op.conflict ? "  ⚠ CONFLICTO (no se subirá)" : ""}  [${op.file}]`);
    for (const c of op.changes) {
      const short = (s: string) => (s.length > 160 ? s.slice(0, 157) + "…" : s).replace(/\n/g, "⏎");
      lines.push(`    ${c.label}: «${short(c.from)}» → «${short(c.to)}»`);
    }
  }
  if (plan.warnings.length) lines.push("Avisos:", ...plan.warnings.map((w) => `  - ${w}`));
  return lines.join("\n");
}
