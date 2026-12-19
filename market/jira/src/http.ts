// Pantalla del plugin (--ui): HTTP local en 127.0.0.1:$ATALAYA_UI_PORT, sin dependencias, sirve web/ y la API
// de changes/CHG-20261108-quiero-que-ampliemos-el-plugin-d/contracts/jira-ui-api.md.
import http from "node:http";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { adfToMarkdown } from "./adf-to-markdown.js";
import { markdownToAdf } from "./markdown-to-adf.js";
import type { JiraClient, JiraIssue } from "./jira-client.js";
import { sectionIndex, toView } from "./mirror/format.js";
import { personClause } from "./jql.js";
import { Mirror, MirrorError, type PullProgress, type PullResult } from "./mirror/sync.js";
import { randomUUID } from "node:crypto";
import {
  allLinkedChanges,
  buildEditFields,
  createChangeFromIssue,
  editableSummary,
  GestionError,
  linkedChanges,
  epicChildren,
  atalayaCliCreate,
  recentChanges,
  type ChangeCreator,
} from "./gestion.js";
import { checkChangeId, checkIssueKey, docChangesOf, DocError, findProposal, listDrafts, listProposals, mirrorRel, pendingIndex, readDocChange } from "./doc-tools.js";
import { cloneRule, deleteRule, discardDraft, listRules, publishRule, readRule, RuleError, saveRule } from "./rules.js";

interface PullJob {
  id: string;
  project: string;
  key?: string;
  board?: number;
  state: "running" | "done" | "error";
  progress: PullProgress;
  startedAt: string;
  result?: PullResult;
  error?: { error: string; code: string };
}

export type UiJira = Pick<
  JiraClient,
  | "isSessionValid"
  | "getProjects"
  | "getBoards"
  | "getBoardSprints"
  | "getBoard"
  | "getBoardConfiguration"
  | "getBoardIssuesJql"
  | "getSprintIssues"
  | "getIssue"
  | "getIssueComments"
  | "getIssueTransitions"
  | "transitionIssue"
  | "assignIssue"
  | "addComment"
  | "updateIssue"
  | "createIssue"
  | "searchIssues"
  | "searchUsers"
  | "getAssignableUsers"
  | "browseUrl"
  | "getEditMeta"
  | "moveIssuesToSprint"
  | "moveIssuesToBacklog"
  | "rankIssues"
  | "getFavouriteFilters"
  | "getIssueLinkTypes"
  | "createIssueLink"
  | "deleteIssueLink"
  | "addAttachment"
  | "addRemoteLink"
> & Partial<Pick<JiraClient, "getIssueAttachmentContents">>;

export interface UiDeps {
  jira: UiJira;
  mirror: Mirror;
  baseUrl: string;
  session?: { handleSessionExpired(): Promise<string>; status(): { loginInProgress: boolean; lastError?: string } };
  webDir?: string;
  /** Raíz de Atalaya (para crear/consultar cambios en changes/) */
  atalayaRoot?: string;
  storyPointsField?: string;
  /** Inyectable en pruebas; por defecto `node <atalayaRoot>/bin/atalaya change new` */
  createChange?: ChangeCreator;
  /** URL del dashboard de Atalaya (cambios documentales); por defecto env ATALAYA_DASHBOARD_URL (la inyecta plugin-ui) */
  dashboardUrl?: string;
}

const WEB_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "web");
const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json",
};
const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors http://localhost:* http://127.0.0.1:*";
const MAX_JSON = 5 * 1024 * 1024;
const BACKLOG_FIELDS = ["summary", "status", "priority", "issuetype", "assignee", "reporter", "labels", "created", "updated", "parent", "subtasks", "duedate"];
const KEY_RE = /^[A-Za-z][A-Za-z0-9_]*-\d+$/;
const PROJECT_RE = /^[A-Za-z][A-Za-z0-9_]*$/;

class HttpError extends Error {
  constructor(public status: number, message: string, public code = "BAD_REQUEST", public extra?: Record<string, unknown>) {
    super(message);
  }
}

function send(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

async function readBody(req: http.IncomingMessage, limit = MAX_JSON): Promise<any> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > limit) throw new HttpError(413, "Cuerpo demasiado grande");
    chunks.push(c as Buffer);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError(400, "JSON no válido");
  }
}

const jqlString = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

/** ¿El texto parece JQL? (operador de comparación, palabra clave JQL o función) */
export function looksLikeJql(s: string): boolean {
  return (
    /(!=|<=|>=|!~|[=~<>])/.test(s) ||
    /\b(AND|OR|ORDER\s+BY|NOT\s+IN|IN|IS(\s+NOT)?\s+EMPTY|WAS|CHANGED)\b/.test(s) ||
    /\b[a-zA-Z]+\(\)/.test(s)
  );
}

/** Extrae los mensajes legibles de un error de Jira (errorMessages / errors) sin URL ni cuerpo crudo. */
export function jiraMessages(message: string): string[] {
  const nl = message.indexOf("\n");
  if (nl < 0) return [];
  try {
    const body = JSON.parse(message.slice(nl + 1));
    return [...(body.errorMessages || []), ...Object.values(body.errors || {})].map(String).filter(Boolean);
  } catch {
    return [];
  }
}

/** Convierte un error de la API de Jira en un HttpError legible (deja pasar sesión caducada y otros). */
function jiraFriendly(err: unknown, context: string): unknown {
  const e = err as Error & { code?: string };
  const message = e?.message || "";
  const m = /^Jira API error: (\d+)/.exec(message);
  if (!m || e.code === "SESSION_EXPIRED") return err;
  const status = Number(m[1]);
  const msgs = jiraMessages(message);
  const detail = msgs.length ? msgs.join(" · ") : `Jira respondió ${status}`;
  return new HttpError(status === 404 ? 404 : 400, `${context}. ${detail}`.slice(0, 600), status === 400 ? "JIRA_QUERY" : "JIRA_ERROR");
}

function checkKey(key: string): string {
  if (!KEY_RE.test(key)) throw new HttpError(400, `Clave no válida: ${key}`);
  return key.toUpperCase();
}

function errorResponse(err: unknown): { status: number; body: { error: string; code: string } } {
  const e = err as Error & { code?: string; status?: number };
  if (err instanceof HttpError) return { status: err.status, body: { error: err.message, code: err.code, ...(err.extra || {}) } };
  if (err instanceof RuleError) return { status: err.status, body: { error: err.message, code: err.status === 404 ? "NOT_FOUND" : err.status === 409 ? "CONFLICT" : "BAD_REQUEST" } };
  if (err instanceof DocError) return { status: err.status, body: { error: err.message, code: err.status === 404 ? "NOT_FOUND" : "BAD_REQUEST" } };
  if (err instanceof GestionError) {
    const status = { CONFLICT: 409, NO_ATALAYA: 501, ATALAYA_CLI: 500 }[err.code] ?? 400;
    return { status, body: { error: err.message, code: err.code } };
  }
  if (e?.code === "SESSION_EXPIRED") return { status: 401, body: { error: e.message, code: "SESSION_EXPIRED" } };
  if (err instanceof MirrorError) {
    const status = { NOT_FOUND: 404, PLAN_EXPIRED: 409, CONFLICT: 409 }[err.code] ?? 400;
    return { status, body: { error: err.message, code: err.code } };
  }
  const message = e?.message || String(err);
  if (/^Jira API error/.test(message)) {
    // Nunca el cuerpo crudo: solo los mensajes de Jira
    const msgs = jiraMessages(message);
    const head = message.split("\n")[0].replace(/ - \S+$/, "");
    return { status: 502, body: { error: (msgs.length ? `${head}: ${msgs.join(" · ")}` : head).slice(0, 600), code: "JIRA_ERROR" } };
  }
  return { status: 500, body: { error: message, code: "ERROR" } };
}

export function createUiServer(deps: UiDeps): http.Server {
  const webDir = deps.webDir ?? WEB_DIR;
  const uiConfigFile = () => deps.mirror.abs(".ui-config.json");

  const asProject = (v: unknown) => {
    const p = typeof v === "string" ? v.trim().toUpperCase() : "";
    return PROJECT_RE.test(p) ? p : undefined;
  };

  async function readRaw(): Promise<Record<string, any>> {
    try {
      return JSON.parse(await fs.readFile(uiConfigFile(), "utf8"));
    } catch {
      return {};
    }
  }

  async function writeRaw(patch: Record<string, unknown>) {
    const raw = await readRaw();
    await deps.mirror.ensureRoot();
    await fs.writeFile(uiConfigFile(), JSON.stringify({ ...raw, ...patch }, null, 2));
  }

  function localFilters(raw: Record<string, any>): Array<{ name: string; jql: string }> {
    return (Array.isArray(raw.filters) ? raw.filters : [])
      .filter((f: any) => f && typeof f.name === "string" && typeof f.jql === "string" && f.name.trim() && f.jql.trim())
      .map((f: any) => ({ name: f.name.trim().slice(0, 100), jql: f.jql.trim().slice(0, 4000) }))
      .slice(0, 100);
  }

  // Estado local de la pantalla (.ui-config.json del espejo): último proyecto, último board por proyecto y favoritos.
  // Los proyectos ya no se configuran: el selector se alimenta de Jira (GET /api/projects).
  async function readUiState(): Promise<{ project?: string; boards: Record<string, number>; favorites: string[] }> {
    const saved = await readRaw();
    const boards: Record<string, number> = {};
    if (saved.boards && typeof saved.boards === "object") {
      for (const [k, v] of Object.entries(saved.boards)) if (asProject(k) && Number.isInteger(v) && (v as number) > 0) boards[k.toUpperCase()] = v as number;
    }
    const project = asProject(saved.project);
    // Compatibilidad 2.1.0: board suelto del proyecto activo
    if (project && typeof saved.board === "number" && !boards[project]) boards[project] = saved.board;
    const favorites = Array.isArray(saved.favorites) ? [...new Set(saved.favorites.map(asProject).filter(Boolean) as string[])] : [];
    return { project, boards, favorites };
  }

  async function loadUiConfig() {
    const st = await readUiState();
    return {
      project: st.project ?? null,
      board: st.project ? st.boards[st.project] ?? null : null,
      boards: st.boards,
      favorites: st.favorites,
      mirrorDir: deps.mirror.root,
      baseUrl: deps.baseUrl,
    };
  }

  async function saveUiConfig(body: any) {
    const st = await readUiState();
    if (body.project !== undefined) st.project = asProject(body.project) ?? st.project;
    if (Array.isArray(body.favorites)) st.favorites = [...new Set(body.favorites.map(asProject).filter(Boolean) as string[])];
    const board = Number(body.board);
    if (body.board !== undefined && st.project) {
      if (Number.isInteger(board) && board > 0) st.boards[st.project] = board;
      else if (body.board === null) delete st.boards[st.project];
    }
    await writeRaw({ project: st.project, boards: st.boards, favorites: st.favorites, board: undefined });
    return loadUiConfig();
  }

  // Usuarios asignables por proyecto (filtros de persona), con caché para no multiplicar llamadas a Jira
  const PEOPLE_TTL_MS = 30 * 60 * 1000;
  const peopleCache = new Map<string, { at: number; users: Array<{ accountId: string; displayName: string }> }>();

  // Bajadas asíncronas con progreso (proyectos grandes): una por proyecto a la vez
  const jobs = new Map<string, PullJob>();
  function startPull(project: string | undefined, key: string | undefined, board?: number, boardName?: string): PullJob {
    const running = [...jobs.values()].find((j) => j.state === "running" && j.project === (project ?? "") && j.key === key && j.board === board);
    if (running) return running;
    const job: PullJob = { id: randomUUID(), project: project ?? "", key, board, state: "running", progress: { phase: "search", done: 0, total: 0 }, startedAt: new Date().toISOString() };
    jobs.set(job.id, job);
    // Conserva solo los 20 últimos trabajos
    for (const id of [...jobs.keys()].slice(0, Math.max(0, jobs.size - 20))) if (jobs.get(id)?.state !== "running") jobs.delete(id);
    deps.mirror
      .pull({ project, key, board, boardName }, (p) => (job.progress = p))
      .then((r) => {
        job.result = r;
        job.project = r.project;
        job.state = "done";
      })
      .catch((e) => {
        job.error = errorResponse(e).body;
        job.state = "error";
      });
    return job;
  }

  async function summarize(issues: JiraIssue[]) {
    const map = await deps.mirror.fieldMap();
    return issues.map((i) => {
      const v = toView(i, map);
      const f = i.fields as Record<string, any>;
      return {
        key: v.key,
        summary: v.summary,
        type: v.type,
        isEpic: v.isEpic,
        isSubtask: v.isSubtask,
        status: v.status,
        statusCategory: String(f.status?.statusCategory?.key ?? ""),
        statusId: String(f.status?.id ?? ""),
        assignee: v.assignee,
        reporter: v.reporter ?? null,
        priority: v.priority,
        parent: v.parent,
        storyPoints: v.storyPoints,
        labels: v.labels,
        sprint: v.sprint,
        updated: v.updated,
      };
    });
  }

  async function backlog(q: URLSearchParams) {
    let jql = (q.get("jql") || "").trim();
    let textRaw = (q.get("text") || "").trim();
    // El campo JQL con una clave o texto libre (sin operadores JQL) se interpreta como búsqueda de texto
    if (jql && q.get("mode") !== "jql" && !looksLikeJql(jql)) {
      textRaw = jql;
      jql = "";
    }
    // Modo JQL explícito, o el texto parece JQL (operador/función JQL): se usa tal cual
    if (!jql && textRaw && (q.get("mode") === "jql" || looksLikeJql(textRaw))) jql = textRaw;
    if (!jql && KEY_RE.test(textRaw)) {
      // Una clave concreta: se busca solo esa issue (aunque sea de otro proyecto o esté cerrada)
      jql = `key = ${textRaw.toUpperCase()}`;
    }
    if (!jql) {
      const project = (q.get("project") || "").toUpperCase();
      if (!PROJECT_RE.test(project)) throw new HttpError(400, "Falta project o jql");
      const parts = [`project = ${project}`];
      const type = q.get("type");
      if (type) parts.push(`issuetype = ${jqlString(type)}`);
      const status = q.get("status");
      if (status === "open") parts.push("statusCategory != Done");
      else if (status) parts.push(`status = ${jqlString(status)}`);
      const assignee = q.get("assignee");
      const reporter = q.get("reporter");
      try {
        const a = personClause("assignee", assignee);
        const r = personClause("reporter", reporter === "none" ? "" : reporter);
        if (a) parts.push(a);
        if (r) parts.push(r);
      } catch (e) {
        throw new HttpError(400, (e as Error).message);
      }
      const epic = q.get("epic");
      if (epic) parts.push(`parent = ${checkKey(epic)}`);
      const sprint = q.get("sprint");
      if (sprint === "open") parts.push("sprint in openSprints()");
      else if (sprint === "backlog") parts.push("sprint is EMPTY");
      else if (sprint && /^\d+$/.test(sprint)) parts.push(`sprint = ${sprint}`);
      const text = textRaw;
      if (text) parts.push(`text ~ ${jqlString(text.replace(/[+\-&|!(){}[\]^~*?:\\/"]/g, " ").trim() || text)}`);
      if (q.get("subtasks") !== "1") parts.push("issuetype not in subTaskIssueTypes()");
      jql = `${parts.join(" AND ")} ORDER BY Rank ASC`;
    }
    const max = Math.min(Number(q.get("max")) || 200, 1000);
    try {
      // Campos de resumen + sprint (para agrupar el backlog por sprint en la pantalla)
      const map = await deps.mirror.fieldMap();
      const fields = [...BACKLOG_FIELDS, map.storyPoints, ...(map.sprint ? [map.sprint] : [])];
      return { jql, issues: await summarize(await deps.jira.searchIssues(jql, max, fields)) };
    } catch (e) {
      throw jiraFriendly(e, `La consulta JQL no es válida: ${jql}`);
    }
  }

  async function sprintBoard(boardId: number) {
    let board: { id: number; name: string; type: string } | undefined;
    try {
      board = await deps.jira.getBoard(boardId);
    } catch (e) {
      throw jiraFriendly(e, `No se pudo leer el tablero ${boardId}`);
    }
    const type = String(board?.type || "").toLowerCase();
    if (type === "kanban") return kanbanBoard(boardId, board);
    let sprints;
    try {
      sprints = await deps.jira.getBoardSprints(boardId, "active");
    } catch (e) {
      // Boards que no admiten sprints (kanban mal tipado, etc.): se muestran como kanban
      if (/does not support sprints/i.test((e as Error)?.message || "")) return kanbanBoard(boardId, board);
      throw jiraFriendly(e, `No se pudieron leer los sprints del tablero ${boardId}`);
    }
    const sprint = sprints[0];
    if (!sprint) {
      return { boardType: "scrum", board, sprint: null, sprints: [], columns: [], message: "El tablero no tiene ningún sprint activo. Inicia un sprint en Jira o consulta el backlog." };
    }
    const issues = await summarize(await deps.jira.getSprintIssues(sprint.id, 500));
    return { boardType: "scrum", board, sprint, sprints, columns: await columnsFor(boardId, issues) };
  }

  async function kanbanBoard(boardId: number, board?: { id: number; name: string; type: string }) {
    let issues;
    try {
      issues = await summarize(await deps.jira.getBoardIssuesJql(boardId, "", 500));
    } catch (e) {
      throw jiraFriendly(e, `No se pudieron leer las issues del tablero ${boardId}`);
    }
    return { boardType: "kanban", board, sprint: null, sprints: [], columns: await columnsFor(boardId, issues) };
  }

  /** Agrupa por las columnas configuradas del board; si no hay configuración, por estado. */
  async function columnsFor(boardId: number, issues: Awaited<ReturnType<typeof summarize>>) {
    let config;
    try {
      config = await deps.jira.getBoardConfiguration(boardId);
    } catch {
      config = undefined;
    }
    const cols = config?.columnConfig?.columns ?? [];
    if (cols.length) {
      const out = cols.map((c) => ({ status: c.name, category: "", statusIds: c.statuses.map((s) => String(s.id)), issues: [] as typeof issues }));
      for (const i of issues) {
        const col = out.find((c) => c.statusIds.includes(i.statusId));
        if (col) col.issues.push(i);
      }
      for (const c of out) c.category = c.issues[0]?.statusCategory ?? "";
      return out;
    }
    const order: Record<string, number> = { new: 0, indeterminate: 1, done: 2 };
    const columns = new Map<string, { status: string; category: string; issues: typeof issues }>();
    for (const i of issues) {
      if (!columns.has(i.status)) columns.set(i.status, { status: i.status, category: i.statusCategory, issues: [] });
      columns.get(i.status)!.issues.push(i);
    }
    return [...columns.values()].sort((a, b) => (order[a.category] ?? 1) - (order[b.category] ?? 1) || a.status.localeCompare(b.status));
  }

  async function issueDetail(key: string) {
    const issue = await deps.jira.getIssue(key);
    const map = await deps.mirror.fieldMap();
    const v = toView(issue, map);
    const f = issue.fields as Record<string, any>;
    const description = adfToMarkdown(f.description);
    return {
      ...(await summarize([issue]))[0],
      url: deps.jira.browseUrl(key),
      description: description.markdown,
      descriptionLossy: description.lossy,
      acceptance: v.text.acceptance,
      sprint: v.sprint,
      reporter: f.reporter ? { name: f.reporter.displayName, accountId: f.reporter.accountId } : null,
      subtasks: (f.subtasks || []).map((s: any) => ({ key: s.key, summary: s.fields?.summary, status: s.fields?.status?.name })),
      ...(await (async () => {
        const c = await epicChildren(deps.jira, issue); // nunca lanza; undefined si no es épica o falla
        return c ? { children: c.items, ...(c.truncated ? { childrenTruncated: true } : {}) } : {};
      })()),
      comments: (f.comment?.comments || []).map((c: any) => ({
        id: c.id,
        author: c.author?.displayName ?? "",
        created: c.created,
        body: typeof c.body === "string" ? c.body : adfToMarkdown(c.body).markdown,
      })),
      mirror: await deps.mirror.locate(key),
      components: (f.components || []).map((c: any) => c.name),
      fixVersions: (f.fixVersions || []).map((c: any) => c.name),
      links: (f.issuelinks || []).map((l: any) => {
        const other = l.outwardIssue ?? l.inwardIssue;
        return {
          id: String(l.id),
          type: l.type?.name ?? "",
          relation: l.outwardIssue ? l.type?.outward ?? "" : l.type?.inward ?? "",
          key: other?.key ?? "",
          summary: other?.fields?.summary ?? "",
          status: other?.fields?.status?.name ?? "",
        };
      }),
      attachments: (f.attachment || []).map((a: any) => ({ id: a.id, filename: a.filename, size: a.size, mimeType: a.mimeType })),
      atalayaChanges: deps.atalayaRoot ? await linkedChanges(deps.atalayaRoot, key) : [],
      docChanges: deps.atalayaRoot ? await docChangesOf(deps.atalayaRoot, key) : [],
    };
  }

  const root = () => {
    if (!deps.atalayaRoot) throw new HttpError(501, "Raíz de Atalaya desconocida: arranca la pantalla con --atalaya-root", "NO_ATALAYA");
    return deps.atalayaRoot;
  };
  const spField = () => deps.storyPointsField || "customfield_10016";
  const keysOf = (v: unknown): string[] => {
    if (!Array.isArray(v) || !v.length) throw new HttpError(400, "Faltan keys");
    if (v.length > 200) throw new HttpError(400, "Máximo 200 issues por operación");
    return v.map((k) => checkKey(String(k)));
  };

  async function boardSprints(boardId: number) {
    const board = await deps.jira.getBoard(boardId).catch((e) => {
      throw jiraFriendly(e, `No se pudo leer el tablero ${boardId}`);
    });
    if (String(board?.type).toLowerCase() === "kanban") return { boardType: "kanban", sprints: [] };
    try {
      const [active, future] = await Promise.all([deps.jira.getBoardSprints(boardId, "active"), deps.jira.getBoardSprints(boardId, "future")]);
      return { boardType: "scrum", sprints: [...active, ...future].map((s) => ({ id: s.id, name: s.name, state: s.state, startDate: s.startDate, endDate: s.endDate })) };
    } catch (e) {
      if (/does not support sprints/i.test((e as Error)?.message || "")) return { boardType: "kanban", sprints: [] };
      throw jiraFriendly(e, `No se pudieron leer los sprints del tablero ${boardId}`);
    }
  }

  async function notifications() {
    const raw = await readRaw();
    const now = new Date().toISOString();
    const since = typeof raw.lastSeen === "string" && !isNaN(new Date(raw.lastSeen).getTime()) ? raw.lastSeen : undefined;
    if (!since) {
      await writeRaw({ lastSeen: now });
      return { since: now, jql: "", issues: [], firstVisit: true };
    }
    try {
      return await recentChanges(deps.jira, deps.atalayaRoot || "/nonexistent-atalaya-root", since, 50);
    } catch (e) {
      throw jiraFriendly(e, "No se pudieron consultar las novedades");
    }
  }

  function dashboardBase(): string {
    const u = deps.dashboardUrl ?? process.env.ATALAYA_DASHBOARD_URL;
    if (!u) throw new HttpError(503, "Dashboard de Atalaya no disponible: abre esta pantalla desde el dashboard (falta ATALAYA_DASHBOARD_URL)", "NO_DASHBOARD");
    return u.replace(/\/+$/, "");
  }

  /** Proxy al dashboard: propaga estado y cuerpo (p.ej. 409 {conflict:true}). */
  async function dashboard(method: string, p: string, body: unknown): Promise<unknown> {
    const base = dashboardBase();
    let res: Response;
    try {
      res = await fetch(base + p, { method, headers: { "Content-Type": "application/json", "X-Atalaya": "1" }, body: JSON.stringify(body ?? {}) });
    } catch (e) {
      throw new HttpError(502, `No se pudo contactar con el dashboard: ${(e as Error).message}`, "NO_DASHBOARD");
    }
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const { error, ...extra } = data;
      throw new HttpError(res.status, String(error || `Dashboard respondió ${res.status}`), res.status === 409 ? "CONFLICT" : "DASHBOARD", extra);
    }
    return data;
  }

  async function aiChange(body: { keys?: unknown; prompt?: unknown; title?: unknown; intent?: unknown; rule?: unknown; board?: unknown; projects?: unknown }) {
    const keys = Array.isArray(body.keys) ? [...new Set(body.keys.map((k) => checkIssueKey(String(k))))] : [];
    if (!keys.length || keys.length > 50) throw new HttpError(400, "Indica entre 1 y 50 issues");
    const prompt = String(body.prompt || "").trim();
    const generate = body.intent === "generate";
    let gen: Record<string, unknown> = {};
    if (generate) {
      // «Generar con Atalaya»: regla global (config/jira/rules); el dashboard valida modo, proyectos y elige el agente
      const ruleId = String(body.rule || "");
      if (!ruleId) throw new HttpError(400, "Elige una regla de generación");
      const rule = await readRule(root(), ruleId).catch((e) => {
        throw new HttpError(e instanceof RuleError && e.status === 404 ? 400 : (e as RuleError).status || 400, (e as Error).message);
      });
      const board = String(body.board || rule.board || "").trim();
      if (board && !/^\d+$/.test(board)) throw new HttpError(400, "board no válido");
      const projects = Array.isArray(body.projects) ? body.projects.map(String) : [];
      if (rule.generator === "analisis-tecnico" && !projects.length) throw new HttpError(400, "Elige los proyectos que analizarán los agentes");
      gen = { intent: "generate", rule: rule.id, generator: rule.generator, ...(board ? { board } : {}), ...(projects.length ? { projects } : {}) };
    } else if (!prompt) throw new HttpError(400, "Escribe qué quieres que haga la IA");
    dashboardBase();
    // Las issues que no estén en el espejo se bajan antes de lanzar la ejecución.
    for (const key of keys) if (!(await deps.mirror.locate(key))) await deps.mirror.pull({ key });
    const r = (await dashboard("POST", "/api/doc-changes", { source: "jira", issues: keys, prompt, ...gen, ...(body.title ? { title: String(body.title) } : {}) })) as { change: string; sessionID: string | null; prompt?: string };
    return { change: r.change, sessionID: r.sessionID ?? null, runsHash: `#/runs/chg:${r.change}`, ...(r.prompt ? { prompt: r.prompt } : {}) };
  }

  async function aiChangeView(id: string) {
    const c = await readDocChange(root(), id);
    const proposals = (await listProposals(root(), id)).map(({ key, status, summary }) => ({ key, status, summary }));
    const gen = c.intent === "generate" ? { intent: "generate", rule: c.rule, board: c.board ?? null, projects: c.projects || [], drafts: await listDrafts(root(), id) } : {};
    return { change: id, state: c.state, title: c.title || "", issues: c.issues || [], runsHash: `#/runs/chg:${id}`, proposals, ...gen };
  }

  async function route(req: http.IncomingMessage, url: URL): Promise<unknown> {
    const q = url.searchParams;
    const method = req.method || "GET";
    const p = url.pathname;

    switch (`${method} ${p}`) {
      case "GET /api/session": {
        let valid = false;
        let error: string | undefined;
        try {
          valid = await deps.jira.isSessionValid();
        } catch (e) {
          error = (e as Error).message.split("\n")[0];
        }
        return { valid, baseUrl: deps.baseUrl, ...(deps.session?.status() ?? { loginInProgress: false }), ...(error ? { error } : {}) };
      }
      case "POST /api/login":
        if (!deps.session) throw new HttpError(501, "Login no disponible");
        return { message: await deps.session.handleSessionExpired(), ...deps.session.status() };
      case "GET /api/config":
        return loadUiConfig();
      case "PUT /api/config":
        return saveUiConfig(await readBody(req));
      case "GET /api/projects": {
        const query = (q.get("q") || "").trim().slice(0, 100);
        return { projects: await deps.jira.getProjects(query || undefined) };
      }
      case "GET /api/boards": {
        const project = (q.get("project") || "").toUpperCase();
        return { boards: await deps.jira.getBoards(undefined, PROJECT_RE.test(project) ? project : undefined) };
      }
      case "GET /api/tree": {
        const project = (q.get("project") || "").toUpperCase();
        if (!PROJECT_RE.test(project)) throw new HttpError(400, "Falta project");
        const tree = await deps.mirror.tree(project);
        const pulling = [...jobs.values()].find((j) => j.state === "running" && j.project === project && !j.key);
        return { project, root: deps.mirror.root, tree, empty: tree.length === 0, pulling: pulling ? { jobId: pulling.id, progress: pulling.progress } : null };
      }
      case "GET /api/file": {
        const f = await deps.mirror.read(q.get("path") || "");
        return { ...f, sections: sectionIndex(f.text) };
      }
      case "PUT /api/file": {
        const body = await readBody(req);
        const rel = q.get("path") || String(body.path || "");
        await deps.mirror.write(rel, String(body.text ?? ""));
        const f = await deps.mirror.read(rel);
        return { path: f.path, dirty: f.dirty, conflict: f.conflict, sections: sectionIndex(f.text) };
      }
      case "POST /api/pull": {
        const body = await readBody(req);
        const project = body.project ? String(body.project).toUpperCase() : undefined;
        const key = body.key ? String(body.key) : undefined;
        if (!key && !asProject(project)) throw new HttpError(400, "Elige un proyecto: la bajada del espejo es siempre de un proyecto (o de una clave)");
        let board: number | undefined;
        if (!key && body.board !== undefined && body.board !== null && body.board !== "") {
          board = Number(body.board);
          if (!Number.isInteger(board) || board <= 0) throw new HttpError(400, "board no válido");
        }
        const boardName = board && body.boardName ? String(body.boardName).slice(0, 120) : undefined;
        if (body.async) {
          const job = startPull(project, key, board, boardName);
          return { jobId: job.id, state: job.state, progress: job.progress };
        }
        return deps.mirror.pull({ project, key, board, boardName });
      }
      case "POST /api/push/preview": {
        const body = await readBody(req);
        const plan = await deps.mirror.preview({
          paths: Array.isArray(body.paths) ? body.paths.map(String) : undefined,
          project: body.project ? String(body.project).toUpperCase() : undefined,
        });
        // payload contiene el ADF ya preparado: no hace falta en el navegador
        return { ...plan, ops: plan.ops.map(({ payload: _payload, ...op }) => op) };
      }
      case "POST /api/draft/parent": {
        const body = await readBody(req);
        if (!body.path || !body.parent) throw new HttpError(400, "Faltan path y parent");
        return deps.mirror.setDraftParent(String(body.path), String(body.parent));
      }
      case "POST /api/push/apply": {
        const body = await readBody(req);
        if (!body.planId) throw new HttpError(400, "Falta planId (previsualiza antes)");
        return deps.mirror.apply(String(body.planId));
      }
      case "GET /api/diff":
        return deps.mirror.diff(checkKey(q.get("key") || ""));
      case "POST /api/resolve": {
        const body = await readBody(req);
        if (body.choice !== "local" && body.choice !== "remote") throw new HttpError(400, "choice debe ser local o remote");
        return deps.mirror.resolve(checkKey(String(body.key || "")), body.choice);
      }
      case "GET /api/backlog":
        return backlog(q);
      case "GET /api/people": {
        const project = (q.get("project") || "").toUpperCase();
        if (!PROJECT_RE.test(project)) throw new HttpError(400, "Falta project");
        const hit = peopleCache.get(project);
        if (hit && Date.now() - hit.at < PEOPLE_TTL_MS && q.get("refresh") !== "1") return { project, users: hit.users, cached: true };
        let users;
        try {
          users = (await deps.jira.getAssignableUsers(project, 1000))
            .filter((u) => u.accountId)
            .map((u) => ({ accountId: u.accountId, displayName: u.displayName }))
            .sort((a, b) => a.displayName.localeCompare(b.displayName, "es"));
        } catch (e) {
          throw jiraFriendly(e, `No se pudieron leer los usuarios asignables de ${project}`);
        }
        peopleCache.set(project, { at: Date.now(), users });
        return { project, users, cached: false };
      }
      case "GET /api/users":
        return { users: (await deps.jira.searchUsers(q.get("q") || "", 20)).map((u) => ({ accountId: u.accountId, displayName: u.displayName })) };
      case "POST /api/issue": {
        const body = await readBody(req);
        const project = String(body.project || "").toUpperCase();
        if (!PROJECT_RE.test(project) || !body.type || !String(body.summary || "").trim()) {
          throw new HttpError(400, "Faltan proyecto, tipo o título");
        }
        const fields: Record<string, unknown> = {
          project: { key: project },
          issuetype: { name: String(body.type) },
          summary: String(body.summary).trim().slice(0, 255),
        };
        if (body.description) fields.description = markdownToAdf(String(body.description));
        if (body.parent) fields.parent = { key: checkKey(String(body.parent)) };
        if (body.assignee) fields.assignee = { accountId: String(body.assignee) };
        return deps.jira.createIssue(fields);
      }
      case "GET /api/linktypes":
        return { types: await deps.jira.getIssueLinkTypes() };
      case "GET /api/filters": {
        const raw = await readRaw();
        let favourites: Array<{ id: string; name: string; jql: string }> = [];
        let error: string | undefined;
        try {
          favourites = (await deps.jira.getFavouriteFilters()).map(({ id, name, jql }) => ({ id, name, jql }));
        } catch (e) {
          if ((e as Error & { code?: string }).code === "SESSION_EXPIRED") throw e;
          error = "No se pudieron leer los filtros favoritos de Jira";
        }
        return { favourites, local: localFilters(raw), ...(error ? { error } : {}) };
      }
      case "PUT /api/filters": {
        const body = await readBody(req);
        if (!Array.isArray(body.local)) throw new HttpError(400, "Falta local[]");
        const local = localFilters({ filters: body.local });
        await writeRaw({ filters: local });
        return { local };
      }
      case "GET /api/notifications":
        return notifications();
      case "POST /api/notifications/seen": {
        const lastSeen = new Date().toISOString();
        await writeRaw({ lastSeen });
        return { lastSeen };
      }
      case "GET /api/changes":
        return { changes: await allLinkedChanges(root()) };
      case "POST /api/sprint/move": {
        const body = await readBody(req);
        const keys = keysOf(body.keys);
        if (body.sprintId === null || body.sprintId === "backlog") {
          await deps.jira.moveIssuesToBacklog(keys);
          return { keys, sprintId: null };
        }
        const sprintId = Number(body.sprintId);
        if (!Number.isInteger(sprintId) || sprintId <= 0) throw new HttpError(400, "sprintId no válido");
        await deps.jira.moveIssuesToSprint(sprintId, keys);
        return { keys, sprintId };
      }
      case "POST /api/rank": {
        const body = await readBody(req);
        const keys = keysOf(body.keys);
        const before = body.before ? checkKey(String(body.before)) : undefined;
        const after = body.after ? checkKey(String(body.after)) : undefined;
        if (!before === !after) throw new HttpError(400, "Indica before o after (uno de los dos)");
        if (keys.includes((before || after)!)) throw new HttpError(400, "La issue de referencia no puede estar entre las movidas");
        await deps.jira.rankIssues(keys, { before, after });
        return { keys, before: before ?? null, after: after ?? null };
      }
    }

    // ─── Cambios documentales con IA (2.6.0): contracts/doc-change.md ───
    if (method === "POST" && p === "/api/ai-change") return aiChange(await readBody(req));
    if (method === "GET" && p === "/api/proposals") return pendingIndex(root());
    // ─── Reglas de generación globales (config/jira/rules): contracts/jira-rules.md ───
    if (p === "/api/rules") {
      const id = q.get("id");
      if (method === "GET") return id ? readRule(root(), id) : listRules(root());
      if (method === "PUT") return { rule: await saveRule(root(), await readBody(req)) };
      if (method === "DELETE") {
        if (!id) throw new HttpError(400, "Indica el id de la regla");
        return deleteRule(root(), id);
      }
    }
    if (method === "POST" && /^\/api\/rules\/(publish|discard|clone)$/.test(p)) {
      const body = (await readBody(req)) as { id?: unknown; name?: unknown };
      const id = String(body?.id ?? "");
      const action = p.slice("/api/rules/".length);
      if (action === "publish") return { rule: await publishRule(root(), id) };
      if (action === "discard") return { rule: await discardDraft(root(), id) };
      return { rule: await cloneRule(root(), id, String(body?.name ?? "")) };
    }
    if (method === "GET" && p === "/api/atalaya/projects") {
      // Proyectos enlazados en Atalaya (selector del generador analisis-tecnico) y modo de la máquina (code|functional)
      const r = root();
      const reg = JSON.parse(await fs.readFile(path.join(r, "projects", "registry.json"), "utf8").catch(() => "{}"));
      const local = JSON.parse(await fs.readFile(path.join(r, "atalaya.settings.local.json"), "utf8").catch(() => "{}"));
      const projects = (Array.isArray(reg?.projects) ? reg.projects : [])
        .filter((x: any) => x && typeof x.id === "string")
        .map((x: any) => ({ id: String(x.id), asset: String(x.asset ?? ""), layer: String(x.layer ?? "") }));
      // Sin proyectos de código registrados (Atalaya): no se ofrece el análisis técnico
      return { mode: local?.mode === "functional" || !projects.length ? "functional" : "code", projects };
    }
    if (method === "GET" && p === "/api/mirror/boards") return { boards: await deps.mirror.mirroredBoards() };
    const aiMatch = /^\/api\/ai-change\/([^/]+)(?:\/(approve-all|reject-all|close|cancel))?$/.exec(p);
    if (aiMatch) {
      const id = checkChangeId(decodeURIComponent(aiMatch[1]));
      if (method === "GET" && !aiMatch[2]) return aiChangeView(id);
      if (method === "POST" && aiMatch[2]) return dashboard("POST", `/api/doc-changes/${encodeURIComponent(id)}/${aiMatch[2]}`, {});
    }
    const propMatch = /^\/api\/issue\/([^/]+)\/proposal(?:\/(approve|reject))?$/.exec(p);
    if (propMatch) {
      const key = checkIssueKey(decodeURIComponent(propMatch[1]));
      if (method === "GET" && !propMatch[2]) {
        const found = await findProposal(root(), key);
        if (!found) throw new HttpError(404, `Sin propuesta pendiente para ${key}`, "NOT_FOUND");
        let current = "";
        try {
          current = (await deps.mirror.read(mirrorRel(found.proposal.file))).text;
        } catch {
          /* el .md ya no existe: diff contra vacío */
        }
        return { change: found.change, proposal: found.proposal, current };
      }
      if (method === "POST" && propMatch[2]) {
        const body = await readBody(req);
        const id = checkChangeId(String(body.change || ""));
        return dashboard("POST", `/api/doc-changes/${encodeURIComponent(id)}/proposals/${encodeURIComponent(key)}/${propMatch[2]}`, { force: body.force === true });
      }
    }

    const jobMatch = /^\/api\/pull\/([0-9a-f-]{36})$/.exec(p);
    if (jobMatch && method === "GET") {
      const job = jobs.get(jobMatch[1]);
      if (!job) throw new HttpError(404, "Bajada no encontrada", "NOT_FOUND");
      return job;
    }

    const sprintMatch = /^\/api\/board\/(\d+)\/sprint$/.exec(p);
    if (sprintMatch && method === "GET") return sprintBoard(Number(sprintMatch[1]));

    const sprintsMatch = /^\/api\/board\/(\d+)\/sprints$/.exec(p);
    if (sprintsMatch && method === "GET") return boardSprints(Number(sprintsMatch[1]));

    const linkMatch = /^\/api\/link\/(\d+)$/.exec(p);
    if (linkMatch && method === "DELETE") {
      await deps.jira.deleteIssueLink(linkMatch[1]);
      return { deleted: linkMatch[1] };
    }

    const issueMatch = /^\/api\/issue\/([^/]+)(?:\/(transitions|comments|transition|assign|comment|editmeta|fields|changes|atalaya-change|remotelink|link|attachment))?$/.exec(p);
    if (issueMatch) {
      const key = checkKey(decodeURIComponent(issueMatch[1]));
      const sub = issueMatch[2];
      if (method === "GET" && !sub) return issueDetail(key);
      if (method === "GET" && sub === "editmeta") return { key, editable: editableSummary(await deps.jira.getEditMeta(key), spField()) };
      if (method === "PUT" && sub === "fields") {
        const body = await readBody(req);
        const input: Record<string, unknown> = {};
        for (const k of ["priority", "labels", "storyPoints", "components", "fixVersions"]) if (body[k] !== undefined) input[k] = body[k];
        for (const k of ["labels", "components", "fixVersions"]) if (input[k] !== undefined && !Array.isArray(input[k])) throw new HttpError(400, `${k} debe ser una lista`);
        if (input.storyPoints !== undefined && input.storyPoints !== null) input.storyPoints = Number(input.storyPoints);
        const plan = buildEditFields(await deps.jira.getEditMeta(key), input, spField());
        if (!plan.changes.length) throw new HttpError(400, "Nada que actualizar");
        try {
          await deps.jira.updateIssue(key, plan.fields);
        } catch (e) {
          throw jiraFriendly(e, `Jira rechazó la edición de ${key}`);
        }
        return { key, changes: plan.changes };
      }
      if (method === "GET" && sub === "changes") return { key, changes: await linkedChanges(root(), key) };
      if (method === "POST" && sub === "atalaya-change") {
        const body = await readBody(req);
        return createChangeFromIssue(
          deps.jira,
          root(),
          { key, id: body.id ? String(body.id) : undefined, title: body.title ? String(body.title) : undefined, notes: body.notes ? String(body.notes) : undefined, attachments: body.attachments !== false },
          deps.createChange ?? atalayaCliCreate
        );
      }
      if (method === "POST" && sub === "remotelink") {
        const body = await readBody(req);
        const url = String(body.url || "");
        if (!/^https?:\/\/[^\s]+$/.test(url)) throw new HttpError(400, "URL no válida (http/https)");
        const title = String(body.title || "").trim().slice(0, 255);
        if (!title) throw new HttpError(400, "Falta title");
        return deps.jira.addRemoteLink(key, { url, title, globalId: body.globalId ? String(body.globalId).slice(0, 255) : undefined });
      }
      if (method === "POST" && sub === "link") {
        const body = await readBody(req);
        const target = checkKey(String(body.target || ""));
        if (!body.type) throw new HttpError(400, "Falta type");
        if (target === key) throw new HttpError(400, "No se puede enlazar una issue consigo misma");
        const inward = body.direction === "inward";
        try {
          await deps.jira.createIssueLink(String(body.type), inward ? target : key, inward ? key : target);
        } catch (e) {
          throw jiraFriendly(e, "Jira rechazó el enlace");
        }
        return { key, target, type: String(body.type), direction: inward ? "inward" : "outward" };
      }
      if (method === "POST" && sub === "attachment") {
        const body = await readBody(req, 30 * 1024 * 1024);
        const filename = String(body.filename || "").trim();
        if (!filename) throw new HttpError(400, "Falta filename");
        const data = Buffer.from(String(body.contentBase64 || ""), "base64");
        if (!data.length) throw new HttpError(400, "Fichero vacío");
        const r = await deps.jira.addAttachment(key, filename, data, String(body.mimeType || "application/octet-stream"));
        return { key, attachments: (r || []).map((a) => ({ id: a.id, filename: a.filename, size: a.size })) };
      }
      if (method === "GET" && sub === "transitions") return { transitions: await deps.jira.getIssueTransitions(key) };
      if (method === "GET" && sub === "comments") return { comments: await deps.jira.getIssueComments(key) };
      if (method === "PUT" && !sub) {
        const body = await readBody(req);
        const fields: Record<string, unknown> = {};
        if (typeof body.summary === "string" && body.summary.trim()) fields.summary = body.summary.trim().slice(0, 255);
        if (typeof body.description === "string") fields.description = markdownToAdf(body.description);
        if (!Object.keys(fields).length) throw new HttpError(400, "Nada que actualizar");
        await deps.jira.updateIssue(key, fields);
        return { key, updated: Object.keys(fields) };
      }
      if (method === "POST" && sub === "transition") {
        const body = await readBody(req);
        if (!body.transition) throw new HttpError(400, "Falta transition");
        return deps.jira.transitionIssue(key, String(body.transition));
      }
      if (method === "POST" && sub === "assign") {
        const body = await readBody(req);
        await deps.jira.assignIssue(key, body.accountId ? String(body.accountId) : null);
        return { key, accountId: body.accountId ?? null };
      }
      if (method === "POST" && sub === "comment") {
        const body = await readBody(req);
        if (!String(body.body || "").trim()) throw new HttpError(400, "Comentario vacío");
        return deps.jira.addComment(key, String(body.body));
      }
    }
    throw new HttpError(404, "No encontrado", "NOT_FOUND");
  }

  async function serveStatic(urlPath: string, res: http.ServerResponse): Promise<void> {
    const rel = decodeURIComponent(urlPath === "/" ? "/index.html" : urlPath);
    let abs = path.resolve(webDir, "." + rel);
    if (!abs.startsWith(webDir + path.sep)) return send(res, 403, { error: "Prohibido" });
    let data: Buffer;
    try {
      data = await fs.readFile(abs);
    } catch {
      abs = path.join(webDir, "index.html");
      data = await fs.readFile(abs);
    }
    res.writeHead(200, {
      "Content-Type": MIME[path.extname(abs).toLowerCase()] || "application/octet-stream",
      "Content-Security-Policy": CSP,
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(data);
  }

  return http.createServer(async (req, res) => {
    try {
      // Anti DNS rebinding: solo se atiende por nombre local
      if (!/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(req.headers.host || "")) return send(res, 403, { error: "Host no permitido", code: "FORBIDDEN" });
      const url = new URL(req.url || "/", "http://localhost");
      if (!url.pathname.startsWith("/api/")) return await serveStatic(url.pathname, res);
      // Solo peticiones del propio origen: otras webs no pueden escribir en Jira a través del navegador
      const origin = req.headers.origin;
      if (origin && origin !== `http://${req.headers.host}`) return send(res, 403, { error: "Origen no permitido", code: "FORBIDDEN" });
      if (req.method !== "GET" && !String(req.headers["content-type"] || "").includes("application/json") && req.headers["content-length"] !== "0") {
        // Obliga a un preflight CORS para cualquier escritura (defensa adicional frente a formularios ajenos)
        if (req.headers["content-length"] || req.headers["transfer-encoding"]) return send(res, 415, { error: "Se espera JSON", code: "BAD_REQUEST" });
      }
      send(res, 200, await route(req, url));
    } catch (err) {
      const { status, body } = errorResponse(err);
      send(res, status, body);
    }
  });
}

export function startUi(deps: UiDeps, port: number): Promise<{ url: string; server: http.Server }> {
  return new Promise((resolve, reject) => {
    const server = createUiServer(deps);
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      const addr = server.address();
      const actual = typeof addr === "object" && addr ? addr.port : port;
      resolve({ url: `http://127.0.0.1:${actual}`, server });
    });
  });
}
