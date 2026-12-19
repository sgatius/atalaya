import { mkdir, writeFile } from "fs/promises";
import { basename, join, resolve } from "path";
import { Config, requireBaseUrl } from "./config.js";
import { attachmentsDir } from "./mirror/index.js";
import { markdownToAdf } from "./markdown-to-adf.js";

// Fields needed to render issue lists (see formatIssueSummary).
// duedate is a built-in field. The story points field ID is appended dynamically
// from config (default: customfield_10016). Jira ignores unknown field IDs safely.
const SUMMARY_FIELDS_BASE =
  "summary,status,priority,issuetype,assignee,reporter,labels,created,updated,parent,subtasks,duedate";

const PAGE_SIZE = 100;
const MAX_INLINE_TEXT_BYTES = 100 * 1024;
const SESSION_CHECK_INTERVAL_MS = 5 * 60 * 1000;

// Accent-insensitive names of the fields that hold functional information
const DEFAULT_FUNCTIONAL_FIELDS = [
  "acceptance criteria",
  "criterios de aceptacion",
  "criterio de aceptacion",
  "functional description",
  "descripcion funcional",
];

// Well-known story points field names (accent-insensitive, lowercase)
const STORY_POINTS_NAMES = new Set([
  "story points",
  "story point estimate",
  "puntos de historia",
  "puntos historia",
  "estimacion",
  "story_points",
]);

function normalizeFieldName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .trim()
    .toLowerCase();
}

export function displayName(user?: JiraUser | null): string {
  return user?.displayName || "Desconocido";
}

// ─── Types ────────────────────────────────────────────────────────────────────

export interface JiraUser {
  accountId: string;
  displayName: string;
  emailAddress?: string;
}

export interface JiraAttachment {
  id: string;
  filename: string;
  mimeType: string;
  size: number;
  created: string;
  author?: JiraUser | null;
  content: string; // download URL
}

export interface JiraAttachmentDownloadResult {
  id: string;
  filename: string;
  mimeType: string;
  size: number;
  created: string;
  author?: JiraUser | null;
  sourceUrl: string;
  downloadedSize?: number;
  contentType?: string;
  savedPath?: string;
  textContent?: string; // Only for small text files
  error?: string;
}

export interface JiraComment {
  id: string;
  author?: JiraUser | null;
  body: string; // Plain text (we convert ADF to text)
  created: string;
  updated: string;
}

export interface JiraIssue {
  key: string;
  id: string;
  self: string;
  names?: Record<string, string>; // Field id -> field name (expand=names)
  fields: {
    summary: string;
    description: unknown;
    status: { name: string; statusCategory: { name: string } };
    priority?: { name: string; iconUrl: string };
    issuetype: { name: string; subtask: boolean };
    assignee?: JiraUser;
    reporter?: JiraUser;
    labels: string[];
    created: string;
    updated: string;
    duedate?: string | null;
    parent?: { key: string; fields: { summary: string; issuetype: { name: string } } };
    subtasks?: Array<{
      key: string;
      fields: { summary: string; status: { name: string }; priority?: { name: string }; issuetype: { name: string } };
    }>;
    attachment?: JiraAttachment[];
    comment?: { comments: JiraComment[]; total: number };
    epic?: { key: string; name: string };
    // Agile fields
    [key: string]: unknown;
  };
}

export interface JiraSprint {
  id: number;
  name: string;
  state: string;
  startDate?: string;
  endDate?: string;
}

export interface JiraProject {
  id: string;
  key: string;
  name: string;
  projectTypeKey?: string;
}

export interface JiraBoard {
  id: number;
  name: string;
  type: string;
}

export interface JiraBoardConfiguration {
  id: number;
  name?: string;
  columnConfig?: { columns: { name: string; statuses: { id: string }[] }[] };
}

export interface JiraTransition {
  id: string;
  name: string;
  to: { name: string; id?: string };
  fields?: Record<string, { required?: boolean; name?: string; hasDefaultValue?: boolean }>;
}

export interface JiraField {
  id: string;
  name: string;
  schema?: { type?: string; custom?: string };
}

export interface JiraEditMeta {
  fields: Record<string, { name: string; required?: boolean; schema?: { type?: string; items?: string; system?: string; custom?: string }; allowedValues?: Array<{ id: string; name?: string; value?: string; disabled?: boolean }>; operations?: string[] }>;
}

export interface JiraCreateMeta {
  issueTypeId: string;
  issueType: string;
  subtask: boolean;
  fields: Array<{ fieldId: string; name: string; required: boolean; hasDefaultValue?: boolean; schema?: { type?: string; custom?: string; items?: string }; allowedValues?: Array<{ id?: string; name?: string; value?: string; disabled?: boolean }> }>;
}

export interface JiraIssueType {
  id: string;
  name: string;
  /** Nombre original (inglés) de los tipos estándar cuando el sitio está traducido: «Épica» → «Epic» */
  untranslatedName?: string;
  subtask: boolean;
  hierarchyLevel?: number;
}

export interface JiraLinkType {
  id: string;
  name: string;
  inward: string;
  outward: string;
}

export interface CreateIssueInput {
  projectKey: string;
  issueType: string;
  summary: string;
  descriptionMarkdown?: string;
  parentKey?: string;
  labels?: string[];
  priority?: string;
  assigneeAccountId?: string;
  customFields?: Record<string, unknown>;
}

// ─── Client ───────────────────────────────────────────────────────────────────

export class JiraClient {
  private baseUrl: string;
  private cookie: string;
  private headers: Record<string, string>;
  private functionalFields: Set<string>;
  private summaryFields: string;
  private spField: string;
  private hasToken: boolean;
  private sessionCheckedAt = 0;
  private onSessionExpired?: () => Promise<string>;

  constructor(config: Config) {
    this.hasToken = Boolean(config.sessionToken);
    this.baseUrl = config.jiraBaseUrl.replace(/\/+$/, "");
    this.functionalFields = new Set(
      DEFAULT_FUNCTIONAL_FIELDS.map(normalizeFieldName)
    );
    this.summaryFields = `${SUMMARY_FIELDS_BASE},${config.storyPointsField}`;
    this.spField = config.storyPointsField;
    this.cookie = `tenant.session.token=${config.sessionToken}`;
    this.headers = {
      Cookie: this.cookie,
      Accept: "application/json",
      "Content-Type": "application/json",
      "User-Agent": "atalaya-jira/1.0",
    };
  }

  updateToken(token: string): void {
    this.cookie = `tenant.session.token=${token}`;
    this.headers["Cookie"] = this.cookie;
    this.hasToken = Boolean(token);
    this.sessionCheckedAt = 0;
  }

  // The handler starts the login and returns the message to show to the user
  setSessionExpiredHandler(handler: () => Promise<string>): void {
    this.onSessionExpired = handler;
  }

  // ── Session ───────────────────────────────────────────────────────────────

  // An expired cookie can behave as an anonymous user (404s, empty searches)
  // instead of a 401, so the session is checked explicitly against /myself.
  async isSessionValid(): Promise<boolean> {
    requireBaseUrl(this.baseUrl);
    if (!this.hasToken) return false;

    const resp = await fetch(`${this.baseUrl}/rest/api/3/myself`, {
      headers: this.headers,
    });

    if (resp.status === 401 || resp.status === 403) return false;
    if (!resp.ok) {
      throw new Error(`Jira API error: ${resp.status} ${resp.statusText} - /rest/api/3/myself`);
    }

    try {
      const user = JSON.parse(await resp.text()) as { accountId?: string };
      return Boolean(user.accountId);
    } catch {
      return false; // HTML login page
    }
  }

  private async sessionExpiredError(): Promise<Error> {
    this.sessionCheckedAt = 0;
    const error = new Error(
      this.onSessionExpired
        ? await this.onSessionExpired()
        : "La sesión de Jira no es válida o ha caducado. Renuévala con: npm run login"
    );
    (error as Error & { code?: string }).code = "SESSION_EXPIRED";
    return error;
  }

  private async ensureSession(): Promise<void> {
    if (Date.now() - this.sessionCheckedAt < SESSION_CHECK_INTERVAL_MS) return;

    if (!(await this.isSessionValid())) throw await this.sessionExpiredError();
    this.sessionCheckedAt = Date.now();
  }

  // ── Generic fetch helper ──────────────────────────────────────────────────

  private async request<T>(path: string, options?: RequestInit): Promise<T> {
    requireBaseUrl(this.baseUrl);
    await this.ensureSession();

    const url = path.startsWith("http") ? path : `${this.baseUrl}${path}`;
    const headers: Record<string, string> = { ...this.headers, ...(options?.headers as Record<string, string>) };
    // multipart: fetch pone el Content-Type con el boundary
    if (options?.body instanceof FormData) delete headers["Content-Type"];
    const resp = await fetch(url, { ...options, headers });

    if (resp.status === 401) throw await this.sessionExpiredError();

    // These can also mean the session expired since the last check
    if (
      [400, 403, 404].includes(resp.status) &&
      !(await this.isSessionValid())
    ) {
      throw await this.sessionExpiredError();
    }

    if (!resp.ok) {
      const body = await resp.text().catch(() => "");
      throw new Error(
        `Jira API error: ${resp.status} ${resp.statusText} - ${url}\n${body}`
      );
    }

    const text = await resp.text();
    if (!text) return undefined as T;

    try {
      return JSON.parse(text) as T;
    } catch {
      // An expired session can answer with the HTML login page instead of JSON
      if (!(await this.isSessionValid())) throw await this.sessionExpiredError();
      throw new Error(`Jira no devolvió JSON (${url}).`);
    }
  }

  private issuePath(issueKey: string): string {
    if (!/^[A-Za-z][A-Za-z0-9_]*-\d+$/.test(issueKey)) {
      throw new Error(`Clave de issue no válida: "${issueKey}". Formato esperado: PROJ-123`);
    }
    return `/rest/api/3/issue/${encodeURIComponent(issueKey)}`;
  }

  // Agile endpoints paginate with startAt and isLast
  private async getAllAgileValues<T>(path: string): Promise<T[]> {
    const separator = path.includes("?") ? "&" : "?";
    const values: T[] = [];

    while (true) {
      const data = await this.request<{ values: T[]; isLast?: boolean }>(
        `${path}${separator}startAt=${values.length}&maxResults=50`
      );
      values.push(...data.values);
      if (data.isLast !== false || data.values.length === 0) return values;
    }
  }

  // ── Projects ──────────────────────────────────────────────────────────────

  /** Proyectos que ve el usuario (project/search, paginado, ordenado por nombre). */
  async getProjects(query?: string, max = 1000): Promise<JiraProject[]> {
    const out: JiraProject[] = [];
    while (out.length < max) {
      const params = new URLSearchParams({ startAt: String(out.length), maxResults: "50", orderBy: "name" });
      if (query) params.set("query", query);
      const data = await this.request<{ values?: JiraProject[]; isLast?: boolean }>(
        `/rest/api/3/project/search?${params}`
      );
      const values = data?.values ?? [];
      out.push(...values.map((p) => ({ id: p.id, key: p.key, name: p.name, projectTypeKey: p.projectTypeKey })));
      if (data?.isLast !== false || values.length === 0) break;
    }
    return out.slice(0, max);
  }

  // ── Boards ────────────────────────────────────────────────────────────────

  async getBoards(name?: string, projectKeyOrId?: string): Promise<JiraBoard[]> {
    const params = new URLSearchParams();
    if (name) params.set("name", name);
    if (projectKeyOrId) params.set("projectKeyOrId", projectKeyOrId);
    const query = params.toString();
    return this.getAllAgileValues<JiraBoard>(`/rest/agile/1.0/board${query ? `?${query}` : ""}`);
  }

  async getBoard(boardId: number): Promise<JiraBoard> {
    return this.request<JiraBoard>(`/rest/agile/1.0/board/${boardId}`);
  }

  /** Columnas del board (kanban o scrum) con los ids de estado que agrupa cada una. */
  async getBoardConfiguration(boardId: number): Promise<JiraBoardConfiguration> {
    return this.request<JiraBoardConfiguration>(`/rest/agile/1.0/board/${boardId}/configuration`);
  }

  /** Issues del board (respeta el filtro del board), con JQL adicional opcional. */
  async getBoardIssuesJql(boardId: number, jql = "", maxResults = 500): Promise<JiraIssue[]> {
    let all: JiraIssue[] = [];
    while (all.length < maxResults) {
      const params = new URLSearchParams({
        startAt: String(all.length),
        maxResults: String(Math.min(maxResults - all.length, 50)),
        fields: this.summaryFields,
      });
      if (jql) params.set("jql", jql);
      const data = await this.request<{ issues: JiraIssue[]; total: number }>(
        `/rest/agile/1.0/board/${boardId}/issue?${params.toString()}`
      );
      all = all.concat(data.issues);
      if (data.issues.length === 0 || all.length >= data.total) break;
    }
    return all.slice(0, maxResults);
  }

  // ── Sprints ───────────────────────────────────────────────────────────────

  async getBoardSprints(
    boardId: number,
    state: "active" | "future" | "closed" = "active"
  ): Promise<JiraSprint[]> {
    return this.getAllAgileValues<JiraSprint>(
      `/rest/agile/1.0/board/${boardId}/sprint?state=${state}`
    );
  }

  async getSprintIssues(sprintId: number, maxResults = 200): Promise<JiraIssue[]> {
    let allIssues: JiraIssue[] = [];

    while (allIssues.length < maxResults) {
      const params = new URLSearchParams({
        startAt: String(allIssues.length),
        maxResults: String(Math.min(maxResults - allIssues.length, 50)),
        fields: this.summaryFields,
      });

      const data = await this.request<{ issues: JiraIssue[]; total: number }>(
        `/rest/agile/1.0/sprint/${sprintId}/issue?${params.toString()}`
      );

      allIssues = allIssues.concat(data.issues);

      if (data.issues.length === 0 || allIssues.length >= data.total) break;
    }

    return allIssues;
  }

  // ── Board Issues (filtered) ───────────────────────────────────────────────

  async getBoardIssues(
    boardId: number,
    options: {
      excludeStatuses?: string[];
      epicKeys?: string[];
      maxResults?: number;
    } = {}
  ): Promise<JiraIssue[]> {
    const { excludeStatuses = ["Done", "In Review"], epicKeys, maxResults = 100 } = options;

    // Build JQL
    const jqlParts: string[] = [];

    if (excludeStatuses.length > 0) {
      const statusList = excludeStatuses.map((s) => `"${s}"`).join(", ");
      jqlParts.push(`status NOT IN (${statusList})`);
    }

    if (epicKeys && epicKeys.length > 0) {
      const epicList = epicKeys.map((k) => `"${k}"`).join(", ");
      jqlParts.push(`parent IN (${epicList})`);
    }

    const jql = jqlParts.length > 0 ? jqlParts.join(" AND ") : "";

    let allIssues: JiraIssue[] = [];
    let startAt = 0;

    while (true) {
      const params = new URLSearchParams({
        jql,
        startAt: String(startAt),
        maxResults: String(Math.min(maxResults - allIssues.length, 50)),
        fields: this.summaryFields,
      });

      const data = await this.request<{
        issues: JiraIssue[];
        total: number;
      }>(`/rest/agile/1.0/board/${boardId}/issue?${params.toString()}`);

      allIssues = allIssues.concat(data.issues);

      if (
        data.issues.length === 0 ||
        allIssues.length >= data.total ||
        allIssues.length >= maxResults
      ) {
        break;
      }
      startAt = allIssues.length;
    }

    return allIssues.slice(0, maxResults);
  }

  // ── Single Issue with full detail ─────────────────────────────────────────

  async getIssue(issueKey: string): Promise<JiraIssue> {
    const issue = await this.request<JiraIssue>(
      `${this.issuePath(issueKey)}?expand=names&fields=*all`
    );

    // The issue payload only embeds the first page of comments
    const embedded = issue.fields.comment;
    if (embedded && embedded.total > embedded.comments.length) {
      const comments = await this.getIssueComments(issueKey);
      issue.fields.comment = { comments, total: comments.length };
    }

    return issue;
  }

  // Custom fields such as acceptance criteria, whose ids change per Jira site
  getFunctionalFields(issue: JiraIssue): Array<{ name: string; text: string }> {
    const result: Array<{ name: string; text: string }> = [];

    for (const [fieldId, name] of Object.entries(issue.names || {})) {
      if (!this.functionalFields.has(normalizeFieldName(name))) continue;

      const text = this.fieldValueToText(issue.fields[fieldId]).trim();
      if (text) result.push({ name, text });
    }

    return result;
  }

  private fieldValueToText(value: unknown): string {
    if (value === null || value === undefined) return "";
    if (typeof value !== "object") return String(value);
    if (Array.isArray(value)) {
      return value.map((item) => this.fieldValueToText(item)).join("\n");
    }

    const field = value as Record<string, unknown>;
    if (field["type"] === "doc") return this.adfToText(field);
    return String(field["value"] ?? field["name"] ?? JSON.stringify(field));
  }

  // ── Issue comments ────────────────────────────────────────────────────────

  async getIssueComments(
    issueKey: string
  ): Promise<JiraComment[]> {
    const comments: JiraComment[] = [];

    while (true) {
      const data = await this.request<{
        comments: Array<{
          id: string;
          author?: JiraUser | null;
          body: unknown;
          created: string;
          updated: string;
        }>;
        total: number;
      }>(
        `${this.issuePath(issueKey)}/comment?startAt=${comments.length}&maxResults=${PAGE_SIZE}`
      );

      comments.push(
        ...data.comments.map((c) => ({
          id: c.id,
          author: c.author,
          body: this.adfToText(c.body),
          created: c.created,
          updated: c.updated,
        }))
      );

      if (data.comments.length === 0 || comments.length >= data.total) {
        return comments;
      }
    }
  }

  // ── Issue attachments ─────────────────────────────────────────────────────

  async getIssueAttachments(issueKey: string): Promise<JiraAttachment[]> {
    const issue = await this.request<JiraIssue>(
      `${this.issuePath(issueKey)}?fields=attachment`
    );
    return issue.fields.attachment || [];
  }

  // Saves attachments to disk: returning them inline would flood the model context
  async getIssueAttachmentContents(
    issueKey: string,
    options: {
      maxSizeMB?: number;
      attachmentIds?: string[];
      outputDir?: string;
    } = {}
  ): Promise<{
    issueKey: string;
    total: number;
    outputDir: string;
    downloaded: JiraAttachmentDownloadResult[];
    failed: JiraAttachmentDownloadResult[];
  }> {
    const allAttachments = await this.getIssueAttachments(issueKey);
    const attachments = options.attachmentIds
      ? allAttachments.filter((att) => options.attachmentIds!.includes(att.id))
      : allAttachments;
    const maxSizeBytes = Math.max(1, options.maxSizeMB ?? 20) * 1024 * 1024;
    const outputDir = resolve(options.outputDir || attachmentsDir(issueKey));

    const downloaded: JiraAttachmentDownloadResult[] = [];
    const failed: JiraAttachmentDownloadResult[] = [];
    const usedNames = new Set<string>();

    for (const att of attachments) {
      const baseResult: JiraAttachmentDownloadResult = {
        id: att.id,
        filename: att.filename,
        mimeType: att.mimeType,
        size: att.size,
        created: att.created,
        author: att.author,
        sourceUrl: att.content,
      };

      if (att.size > maxSizeBytes) {
        failed.push({
          ...baseResult,
          error: `Adjunto demasiado grande (${att.size} bytes). Límite: ${maxSizeBytes} bytes.`,
        });
        continue;
      }

      try {
        const { data, contentType } = await this.downloadAttachment(att.content);
        const normalizedType = contentType?.toLowerCase() || att.mimeType.toLowerCase();

        let safeName = this.safeFilename(att.filename, att.id);
        if (usedNames.has(safeName.toLowerCase())) safeName = `${att.id}-${safeName}`;
        usedNames.add(safeName.toLowerCase());

        const savedPath = join(outputDir, safeName);
        await mkdir(outputDir, { recursive: true });
        await writeFile(savedPath, data);

        downloaded.push({
          ...baseResult,
          downloadedSize: data.length,
          contentType: contentType || att.mimeType,
          savedPath,
          textContent:
            this.isTextLike(normalizedType, att.filename) && data.length <= MAX_INLINE_TEXT_BYTES
              ? new TextDecoder("utf-8").decode(data)
              : undefined,
        });
      } catch (error) {
        failed.push({
          ...baseResult,
          error: (error as Error).message,
        });
      }
    }

    return {
      issueKey,
      total: attachments.length,
      outputDir,
      downloaded,
      failed,
    };
  }

  private safeFilename(filename: string, attachmentId: string): string {
    const name = basename(filename.replace(/\\/g, "/"))
      .replace(/[<>:"|?*\x00-\x1f]/g, "_")
      .replace(/[. ]+$/, "");
    return name || `attachment-${attachmentId}`;
  }

  // ── Create issue ──────────────────────────────────────────────────────────

  buildCreateIssueFields(input: CreateIssueInput, resolvedMarkdownFields: Record<string, unknown>): Record<string, unknown> {
    const fields: Record<string, unknown> = {
      ...input.customFields,
      ...resolvedMarkdownFields,
      project: { key: input.projectKey },
      issuetype: { name: input.issueType },
      summary: input.summary,
    };

    if (input.descriptionMarkdown) {
      fields["description"] = markdownToAdf(input.descriptionMarkdown);
    }
    if (input.parentKey) {
      this.issuePath(input.parentKey); // Rejects malformed keys
      fields["parent"] = { key: input.parentKey };
    }
    if (input.labels) fields["labels"] = input.labels;
    if (input.priority) fields["priority"] = { name: input.priority };
    if (input.assigneeAccountId) fields["assignee"] = { accountId: input.assigneeAccountId };

    return fields;
  }

  // Accepts a field id or name. Rich text fields need ADF, single line fields a string
  async resolveMarkdownFields(
    markdownFields: Record<string, string> = {}
  ): Promise<Record<string, unknown>> {
    const entries = Object.entries(markdownFields);
    if (entries.length === 0) return {};

    const allFields = await this.request<JiraField[]>("/rest/api/3/field");
    const resolved: Record<string, unknown> = {};

    for (const [fieldRef, markdown] of entries) {
      const matches = allFields.filter(
        (field) =>
          field.id === fieldRef ||
          normalizeFieldName(field.name) === normalizeFieldName(fieldRef)
      );

      if (matches.length !== 1) {
        const detail =
          matches.length === 0
            ? "no existe"
            : `es ambiguo (${matches.map((field) => field.id).join(", ")}); usa el id`;
        throw new Error(`El campo "${fieldRef}" ${detail}.`);
      }

      const field = matches[0];
      if (field.schema?.type !== "string") {
        throw new Error(
          `El campo "${fieldRef}" (${field.id}) no es de texto; indícalo en customFields.`
        );
      }

      const isRichText =
        field.id === "description" ||
        field.id === "environment" ||
        field.schema.custom?.endsWith(":textarea");
      resolved[field.id] = isRichText ? markdownToAdf(markdown) : markdown;
    }

    return resolved;
  }

  async createIssue(
    fields: Record<string, unknown>
  ): Promise<{ id: string; key: string; url: string }> {
    const created = await this.request<{ id: string; key: string }>("/rest/api/3/issue", {
      method: "POST",
      headers: { "X-Atlassian-Token": "no-check" },
      body: JSON.stringify({ fields }),
    });

    return {
      id: created.id,
      key: created.key,
      url: `${this.baseUrl}/browse/${created.key}`,
    };
  }

  // ── Transitions ───────────────────────────────────────────────────────────

  async getIssueTransitions(issueKey: string): Promise<JiraTransition[]> {
    const data = await this.request<{ transitions: JiraTransition[] }>(
      `${this.issuePath(issueKey)}/transitions?expand=transitions.fields`
    );
    return data.transitions;
  }

  // Accepts the transition id, the transition name or the target status name
  async transitionIssue(
    issueKey: string,
    transitionRef: string,
    fields?: Record<string, unknown>
  ): Promise<{ transition: string; status: string }> {
    const transitions = await this.getIssueTransitions(issueKey);
    const ref = normalizeFieldName(transitionRef);

    let matches = transitions.filter((t) => t.id === transitionRef);
    if (matches.length === 0) {
      matches = transitions.filter(
        (t) => normalizeFieldName(t.name) === ref || normalizeFieldName(t.to.name) === ref
      );
    }

    if (matches.length !== 1) {
      const available = transitions
        .map((t) => `"${t.name}" (id ${t.id}) -> ${t.to.name}`)
        .join("; ");
      const problem =
        matches.length === 0 ? "no está disponible" : "es ambigua, usa el id";
      throw new Error(
        `La transición "${transitionRef}" ${problem} para ${issueKey}. Disponibles: ${available || "ninguna"}`
      );
    }

    await this.request<void>(`${this.issuePath(issueKey)}/transitions`, {
      method: "POST",
      headers: { "X-Atlassian-Token": "no-check" },
      body: JSON.stringify({
        transition: { id: matches[0].id },
        ...(fields ? { fields } : {}),
      }),
    });

    // Report the status Jira actually has, not the one we asked for
    const issue = await this.request<JiraIssue>(`${this.issuePath(issueKey)}?fields=status`);
    return { transition: matches[0].name, status: issue.fields.status.name };
  }

  // ── Add comment ──────────────────────────────────────────────────────────

  async addComment(
    issueKey: string,
    bodyMarkdown: string
  ): Promise<{ id: string; created: string }> {
    const data = await this.request<{ id: string; created: string }>(
      `${this.issuePath(issueKey)}/comment`,
      {
        method: "POST",
        headers: { "X-Atlassian-Token": "no-check" },
        body: JSON.stringify({ body: markdownToAdf(bodyMarkdown) }),
      }
    );
    return data;
  }

  // ── Update issue fields ───────────────────────────────────────────────────

  async updateIssue(
    issueKey: string,
    fields: Record<string, unknown>
  ): Promise<void> {
    await this.request<void>(this.issuePath(issueKey), {
      method: "PUT",
      headers: { "X-Atlassian-Token": "no-check" },
      body: JSON.stringify({ fields }),
    });
  }

  // ── Assign issue ─────────────────────────────────────────────────────────

  async assignIssue(issueKey: string, accountId: string | null): Promise<void> {
    await this.request<void>(`${this.issuePath(issueKey)}/assignee`, {
      method: "PUT",
      headers: { "X-Atlassian-Token": "no-check" },
      body: JSON.stringify({ accountId }),
    });
  }

  // ── Search users ──────────────────────────────────────────────────────────

  async searchUsers(query: string, maxResults = 20): Promise<JiraUser[]> {
    const params = new URLSearchParams({
      query,
      maxResults: String(maxResults),
    });
    return this.request<JiraUser[]>(`/rest/api/3/user/search?${params.toString()}`);
  }

  /** Usuarios asignables de un proyecto (paginado, tope `max`). */
  async getAssignableUsers(projectKey: string, max = 1000): Promise<JiraUser[]> {
    const out: JiraUser[] = [];
    while (out.length < max) {
      const size = Math.min(100, max - out.length);
      const params = new URLSearchParams({ project: projectKey, startAt: String(out.length), maxResults: String(size) });
      const page = await this.request<JiraUser[]>(`/rest/api/3/user/assignable/search?${params.toString()}`);
      out.push(...(page || []));
      if (!page || page.length < size) break;
    }
    return out.slice(0, max);
  }

  // ── Search via JQL ────────────────────────────────────────────────────────

  async searchIssues(
    jql: string,
    maxResults = 50,
    fields?: string[],
    onPage?: (count: number) => void
  ): Promise<JiraIssue[]> {
    let allIssues: JiraIssue[] = [];
    let nextPageToken: string | undefined;

    do {
      const params = new URLSearchParams({
        jql,
        maxResults: String(Math.min(maxResults - allIssues.length, PAGE_SIZE)),
        fields: fields && fields.length > 0 ? fields.join(",") : this.summaryFields,
      });
      if (nextPageToken) params.set("nextPageToken", nextPageToken);

      const data = await this.request<{ issues: JiraIssue[]; nextPageToken?: string }>(
        `/rest/api/3/search/jql?${params.toString()}`
      );

      allIssues = allIssues.concat(data.issues);
      onPage?.(allIssues.length);
      nextPageToken = data.nextPageToken;
    } while (nextPageToken && allIssues.length < maxResults);

    return allIssues;
  }

  // ── Mirror helpers (épicas, hijas, campos por nombre) ──────────────────────

  private fieldsCache?: JiraField[];

  /** Todos los campos del sitio (cacheados en memoria del proceso). */
  async getFields(): Promise<JiraField[]> {
    if (!this.fieldsCache) {
      this.fieldsCache = await this.request<JiraField[]>("/rest/api/3/field");
    }
    return this.fieldsCache;
  }

  /** Busca un campo por id o por nombre (sin acentos ni mayúsculas). */
  async findField(ref: string): Promise<JiraField | undefined> {
    const all = await this.getFields();
    const norm = normalizeFieldName(ref);
    return all.find((f) => f.id === ref) || all.find((f) => normalizeFieldName(f.name) === norm);
  }

  /** Hijos directos (por `parent`) de una épica o historia. */
  async getChildren(parentKey: string, fields?: string[], maxResults = 1000): Promise<JiraIssue[]> {
    this.issuePath(parentKey);
    return this.searchIssues(`parent = ${parentKey} ORDER BY key ASC`, maxResults, fields);
  }

  /** Épicas de un proyecto. */
  async getEpics(projectKey: string, fields?: string[], maxResults = 1000): Promise<JiraIssue[]> {
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(projectKey)) throw new Error(`Proyecto no válido: ${projectKey}`);
    return this.searchIssues(`project = ${projectKey} AND issuetype = Epic ORDER BY key ASC`, maxResults, fields);
  }

  /** Tipos de issue que se pueden crear en un proyecto (createmeta/{proyecto}/issuetypes). */
  async getIssueTypes(projectKey: string): Promise<JiraIssueType[]> {
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(projectKey)) throw new Error(`Proyecto no válido: ${projectKey}`);
    const data = await this.request<{ issueTypes?: any[]; values?: any[] }>(
      `/rest/api/3/issue/createmeta/${encodeURIComponent(projectKey)}/issuetypes?maxResults=200`
    );
    return (data.issueTypes || data.values || []).map((t) => ({
      id: String(t.id),
      name: String(t.name),
      ...(t.untranslatedName ? { untranslatedName: String(t.untranslatedName) } : {}),
      subtask: Boolean(t.subtask),
      ...(typeof t.hierarchyLevel === "number" ? { hierarchyLevel: t.hierarchyLevel } : {}),
    }));
  }

  /** Etiquetas del sitio (todas, hasta `max`). */
  async getLabels(max = 5000): Promise<string[]> {
    const out: string[] = [];
    while (out.length < max) {
      const data = await this.request<{ values?: string[]; isLast?: boolean }>(`/rest/api/3/label?startAt=${out.length}&maxResults=1000`);
      const page = data.values || [];
      out.push(...page);
      if (!page.length || data.isLast !== false) break;
    }
    return out;
  }

  /** Componentes de un proyecto. */
  async getProjectComponents(projectKey: string): Promise<Array<{ name: string }>> {
    return this.request<Array<{ name: string }>>(`/rest/api/3/project/${encodeURIComponent(projectKey)}/components`);
  }

  /** Componentes de cualquier proyecto cuyo nombre contenga `query`. */
  async findComponents(query: string): Promise<Array<{ name: string }>> {
    const params = new URLSearchParams({ query, maxResults: "100" });
    const data = await this.request<{ values?: Array<{ name: string }> }>(`/rest/api/3/component?${params}`);
    return data.values || [];
  }

  /** Versiones de un proyecto. */
  async getProjectVersions(projectKey: string): Promise<Array<{ name: string; released?: boolean; archived?: boolean }>> {
    return this.request(`/rest/api/3/project/${encodeURIComponent(projectKey)}/versions`);
  }

  /** Nombre del tipo de subtarea del proyecto (el primero con subtask=true). */
  async getSubtaskIssueType(projectKey: string): Promise<string> {
    const data = await this.request<{
      issueTypes?: Array<{ name: string; subtask: boolean }>;
      values?: Array<{ name: string; subtask: boolean }>;
    }>(`/rest/api/3/issue/createmeta/${encodeURIComponent(projectKey)}/issuetypes`);
    const types = data.issueTypes || data.values || [];
    const sub = types.find((t) => t.subtask);
    if (!sub) throw new Error(`El proyecto ${projectKey} no tiene tipo de subtarea.`);
    return sub.name;
  }

  /**
   * Metadatos de creación de un tipo de issue en un proyecto (campos con nombre, obligatoriedad y valores permitidos).
   * `/rest/api/3/issue/createmeta/{project}/issuetypes` → id del tipo → `/issuetypes/{id}` (paginado).
   */
  async getCreateMeta(projectKey: string, issueType: string): Promise<JiraCreateMeta> {
    const base = `/rest/api/3/issue/createmeta/${encodeURIComponent(projectKey)}/issuetypes`;
    const data = await this.request<{ issueTypes?: Array<{ id: string; name: string; subtask?: boolean }>; values?: Array<{ id: string; name: string; subtask?: boolean }> }>(base);
    const types = data.issueTypes || data.values || [];
    const norm = (s: string) => normalizeFieldName(s);
    const t = types.find((x) => x.id === issueType) || types.find((x) => norm(x.name) === norm(issueType));
    if (!t) throw new Error(`El proyecto ${projectKey} no tiene el tipo de issue «${issueType}» (tipos: ${types.map((x) => x.name).join(", ")}).`);
    const fields: JiraCreateMeta["fields"] = [];
    for (let startAt = 0, guard = 0; guard < 20; guard++) {
      const page = await this.request<{ fields?: any[]; values?: any[]; total?: number; isLast?: boolean }>(`${base}/${encodeURIComponent(t.id)}?startAt=${startAt}&maxResults=100`);
      const list = page.fields || page.values || [];
      for (const f of list) {
        fields.push({
          fieldId: String(f.fieldId ?? f.key ?? ""),
          name: String(f.name ?? ""),
          required: Boolean(f.required),
          ...(f.hasDefaultValue !== undefined ? { hasDefaultValue: Boolean(f.hasDefaultValue) } : {}),
          schema: f.schema,
          ...(Array.isArray(f.allowedValues) ? { allowedValues: f.allowedValues.map((v: any) => ({ id: v.id != null ? String(v.id) : undefined, name: v.name, value: v.value, ...(v.disabled ? { disabled: true } : {}) })) } : {}),
        });
      }
      startAt += list.length;
      if (!list.length || page.isLast === true || (page.total === undefined ? page.isLast !== false : startAt >= page.total)) break;
    }
    return { issueTypeId: t.id, issueType: t.name, subtask: Boolean(t.subtask), fields };
  }

  browseUrl(issueKey: string): string {
    return `${this.baseUrl}/browse/${issueKey}`;
  }

  get jiraBaseUrl(): string {
    return this.baseUrl;
  }

  // ── Subtask details ───────────────────────────────────────────────────────

  async getSubtasks(issueKey: string): Promise<JiraIssue[]> {
    const parent = await this.getIssue(issueKey);
    const subtaskKeys = (parent.fields.subtasks || []).map((s) => s.key);

    if (subtaskKeys.length === 0) return [];

    const results = await Promise.all(
      subtaskKeys.map((key) => this.getIssue(key))
    );
    return results;
  }

  // ── Gestión (2.4.0): editmeta, sprints, rank, filtros, enlaces, adjuntos, remote links ──

  /** Campos editables de la issue con sus valores permitidos (GET editmeta). */
  async getEditMeta(issueKey: string): Promise<JiraEditMeta> {
    return this.request<JiraEditMeta>(`${this.issuePath(issueKey)}/editmeta`);
  }

  get storyPointsFieldId(): string {
    return this.spField;
  }

  /** Mueve issues a un sprint (máx. 50 por llamada en Jira; se trocea). */
  async moveIssuesToSprint(sprintId: number, issueKeys: string[]): Promise<void> {
    issueKeys.forEach((k) => this.issuePath(k));
    for (let i = 0; i < issueKeys.length; i += 50) {
      await this.request<void>(`/rest/agile/1.0/sprint/${sprintId}/issue`, {
        method: "POST",
        body: JSON.stringify({ issues: issueKeys.slice(i, i + 50) }),
      });
    }
  }

  /** Saca issues de cualquier sprint y las devuelve al backlog. */
  async moveIssuesToBacklog(issueKeys: string[]): Promise<void> {
    issueKeys.forEach((k) => this.issuePath(k));
    for (let i = 0; i < issueKeys.length; i += 50) {
      await this.request<void>(`/rest/agile/1.0/backlog/issue`, {
        method: "POST",
        body: JSON.stringify({ issues: issueKeys.slice(i, i + 50) }),
      });
    }
  }

  /** Reordena (rank) issues antes o después de otra. */
  async rankIssues(issueKeys: string[], target: { before?: string; after?: string }): Promise<void> {
    issueKeys.forEach((k) => this.issuePath(k));
    const ref = target.before ?? target.after;
    if (!ref) throw new Error("Indica before o after");
    this.issuePath(ref);
    await this.request<void>(`/rest/agile/1.0/issue/rank`, {
      method: "PUT",
      body: JSON.stringify({
        issues: issueKeys,
        ...(target.before ? { rankBeforeIssue: target.before } : { rankAfterIssue: target.after }),
      }),
    });
  }

  /** Filtros favoritos del usuario. */
  async getFavouriteFilters(): Promise<Array<{ id: string; name: string; jql: string; viewUrl?: string }>> {
    const data = await this.request<Array<{ id: string; name: string; jql: string; viewUrl?: string }>>(
      `/rest/api/3/filter/favourite`
    );
    return (data || []).map((f) => ({ id: String(f.id), name: f.name, jql: f.jql, viewUrl: f.viewUrl }));
  }

  async getIssueLinkTypes(): Promise<JiraLinkType[]> {
    const data = await this.request<{ issueLinkTypes: JiraLinkType[] }>(`/rest/api/3/issueLinkType`);
    return data.issueLinkTypes || [];
  }

  /** Crea un enlace: outward «<type.outward>» inward (p. ej. A blocks B → outward=A, inward=B). */
  async createIssueLink(typeName: string, outwardKey: string, inwardKey: string): Promise<void> {
    this.issuePath(outwardKey);
    this.issuePath(inwardKey);
    await this.request<void>(`/rest/api/3/issueLink`, {
      method: "POST",
      body: JSON.stringify({ type: { name: typeName }, outwardIssue: { key: outwardKey }, inwardIssue: { key: inwardKey } }),
    });
  }

  async deleteIssueLink(linkId: string): Promise<void> {
    if (!/^\d+$/.test(linkId)) throw new Error(`Id de enlace no válido: ${linkId}`);
    await this.request<void>(`/rest/api/3/issueLink/${linkId}`, { method: "DELETE" });
  }

  /** Sube un adjunto (multipart). */
  async addAttachment(issueKey: string, filename: string, data: Uint8Array, mimeType = "application/octet-stream"): Promise<JiraAttachment[]> {
    const form = new FormData();
    form.append("file", new Blob([data as BlobPart], { type: mimeType }), basename(filename.replace(/\\/g, "/")) || "adjunto");
    return this.request<JiraAttachment[]>(`${this.issuePath(issueKey)}/attachments`, {
      method: "POST",
      headers: { "X-Atlassian-Token": "no-check" },
      body: form,
    });
  }

  /** Añade un remote link (enlace web) a la issue; globalId evita duplicados. */
  async addRemoteLink(issueKey: string, link: { url: string; title: string; globalId?: string; summary?: string }): Promise<{ id: number }> {
    return this.request<{ id: number }>(`${this.issuePath(issueKey)}/remotelink`, {
      method: "POST",
      body: JSON.stringify({
        ...(link.globalId ? { globalId: link.globalId } : {}),
        object: { url: link.url, title: link.title, ...(link.summary ? { summary: link.summary } : {}) },
      }),
    });
  }

  // ── ADF (Atlassian Document Format) to plain text converter ───────────────

  private async downloadAttachment(
    url: string
  ): Promise<{ data: Uint8Array; contentType: string | null }> {
    const resp = await fetch(url, {
      method: "GET",
      headers: {
        Cookie: this.cookie,
        Accept: "*/*",
        "User-Agent": this.headers["User-Agent"],
      },
      redirect: "follow",
    });

    if (!resp.ok) {
      const body = await resp.text().catch(() => "");
      throw new Error(
        `Error descargando adjunto: ${resp.status} ${resp.statusText}. ${body.slice(0, 500)}`
      );
    }

    const buffer = new Uint8Array(await resp.arrayBuffer());
    return {
      data: buffer,
      contentType: resp.headers.get("content-type"),
    };
  }

  private isTextLike(contentType: string, filename: string): boolean {
    if (contentType.startsWith("text/")) return true;
    if (contentType.includes("json") || contentType.includes("xml")) return true;

    const lowerName = filename.toLowerCase();
    return (
      lowerName.endsWith(".avsc") ||
      lowerName.endsWith(".txt") ||
      lowerName.endsWith(".md") ||
      lowerName.endsWith(".yaml") ||
      lowerName.endsWith(".yml") ||
      lowerName.endsWith(".csv")
    );
  }

  adfToText(adf: unknown): string {
    if (!adf || typeof adf !== "object") return String(adf ?? "");

    // Use a Record type to avoid TypeScript narrowing issues
    const node = adf as Record<string, unknown>;
    const type = node["type"] as string | undefined;
    const text = node["text"] as string | undefined;
    const content = node["content"] as unknown[] | undefined;
    const children: unknown[] = Array.isArray(content) ? content : [];

    const attrs = (node["attrs"] || {}) as Record<string, unknown>;

    if (type === "text") {
      const marks = (node["marks"] || []) as Array<{
        type?: string;
        attrs?: { href?: string };
      }>;
      const link = marks.find((mark) => mark.type === "link")?.attrs?.href;
      return link ? `[${text || ""}](${link})` : text || "";
    }

    if (type === "hardBreak") return "\n";
    if (type === "rule") return "---\n";
    if (type === "mention" || type === "status") return String(attrs["text"] ?? "");
    if (type === "emoji") return String(attrs["text"] ?? attrs["shortName"] ?? "");

    if (type === "date") {
      const timestamp = new Date(Number(attrs["timestamp"]));
      return isNaN(timestamp.getTime()) ? "" : timestamp.toISOString().slice(0, 10);
    }

    if (type === "paragraph") {
      return children.map((child) => this.adfToText(child)).join("") + "\n";
    }

    if (type === "blockquote") {
      const inner = children.map((child) => this.adfToText(child)).join("");
      return inner.trimEnd().replace(/^/gm, "> ") + "\n";
    }

    if (type === "bulletList" || type === "orderedList" || type === "taskList") {
      const start = Number(attrs["order"]) || 1;
      return (
        children
          .map((item, i) => {
            const itemNode = item as Record<string, unknown>;
            const itemContent = itemNode["content"];
            const itemChildren = Array.isArray(itemContent)
              ? itemContent
              : [];
            const itemText = itemChildren
              .map((c) => this.adfToText(c))
              .join("")
              .trimEnd()
              .replace(/\n/g, "\n  ");
            if (type === "taskList") {
              const state = (itemNode["attrs"] as { state?: string } | undefined)?.state;
              return `- [${state === "DONE" ? "x" : " "}] ${itemText}`;
            }
            const prefix = type === "orderedList" ? `${start + i}. ` : "- ";
            return prefix + itemText;
          })
          .join("\n") + "\n"
      );
    }

    if (type === "heading") {
      const inner = children.map((child) => this.adfToText(child)).join("");
      const level = Number(attrs["level"]) || 1;
      return "#".repeat(level) + " " + inner + "\n";
    }

    if (type === "codeBlock") {
      const inner = children.map((child) => this.adfToText(child)).join("");
      return "```\n" + inner + "\n```\n";
    }

    if (type === "table") {
      return this.adfTableToText({ content: children });
    }

    if (type === "inlineCard" || type === "blockCard" || type === "embedCard") {
      return String(attrs["url"] ?? "");
    }

    if (type === "media" || type === "mediaInline") {
      return `[adjunto: ${String(attrs["alt"] ?? attrs["id"] ?? "sin nombre")}]\n`;
    }

    // Generic: recurse into children
    if (children.length > 0) {
      return children.map((child) => this.adfToText(child)).join("");
    }

    return "";
  }

  private adfTableToText(table: { content?: unknown[] }): string {
    if (!table.content) return "";
    const rows = table.content as Array<{ content?: unknown[] }>;
    return (
      rows
        .map((row) => {
          const cells = (row.content || []) as Array<{ content?: unknown[] }>;
          return (
            "| " +
            cells
              .map((cell) =>
                (cell.content || [])
                  .map((c) => this.adfToText(c))
                  .join("")
                  .trim()
                  .replace(/\s*\n\s*/g, " ")
              )
              .join(" | ") +
            " |"
          );
        })
        .join("\n") + "\n"
    );
  }

  // ── Utility: format issue for display ─────────────────────────────────────

  formatIssue(issue: JiraIssue, includeComments = true): string {
    const f = issue.fields;
    const lines: string[] = [];

    lines.push(`## ${issue.key}: ${f.summary}`);
    lines.push("");
    lines.push(`- **Type:** ${f.issuetype.name}`);
    lines.push(`- **Status:** ${f.status.name}`);
    lines.push(`- **Priority:** ${f.priority?.name || "None"}`);
    lines.push(`- **Assignee:** ${f.assignee?.displayName || "Unassigned"}`);
    lines.push(`- **Reporter:** ${f.reporter?.displayName || "Unknown"}`);
    if (f.labels.length > 0) {
      lines.push(`- **Labels:** ${f.labels.join(", ")}`);
    }
    lines.push(`- **Created:** ${f.created}`);
    lines.push(`- **Updated:** ${f.updated}`);
    if (f.duedate) {
      lines.push(`- **Due date:** ${f.duedate}`);
    }

    // Story points: auto-detect via expand=names (available when getIssue is used)
    if (issue.names) {
      for (const [fieldId, name] of Object.entries(issue.names)) {
        if (STORY_POINTS_NAMES.has(normalizeFieldName(name))) {
          const val = f[fieldId];
          if (val !== null && val !== undefined) {
            lines.push(`- **${name}:** ${val}`);
          }
        }
      }
    }

    if (f.parent) {
      lines.push(
        `- **Parent:** ${f.parent.key} (${f.parent.fields.summary})`
      );
    }

    // Description
    if (f.description) {
      lines.push("");
      lines.push("### Description");
      lines.push(this.adfToText(f.description));
    }

    // Functional custom fields
    for (const field of this.getFunctionalFields(issue)) {
      lines.push("");
      lines.push(`### ${field.name}`);
      lines.push(field.text);
    }

    // Subtasks
    if (f.subtasks && f.subtasks.length > 0) {
      lines.push("");
      lines.push("### Subtasks");
      for (const sub of f.subtasks) {
        lines.push(
          `- **${sub.key}**: ${sub.fields.summary} [${sub.fields.status.name}] (${sub.fields.priority?.name || "None"})`
        );
      }
    }

    // Attachments
    if (f.attachment && f.attachment.length > 0) {
      lines.push("");
      lines.push("### Attachments");
      for (const att of f.attachment) {
        lines.push(
          `- **${att.filename}** (${att.mimeType}, ${(att.size / 1024).toFixed(1)} KB) - id ${att.id} - by ${displayName(att.author)} on ${att.created}`
        );
      }
    }

    // Comments
    if (includeComments && f.comment && f.comment.comments.length > 0) {
      lines.push("");
      lines.push("### Comments");
      for (const c of f.comment.comments) {
        lines.push(`\n**${displayName(c.author)}** (${c.created}):`);
        const body = typeof c.body === "string" ? c.body : this.adfToText(c.body);
        lines.push(body);
      }
    }

    return lines.join("\n");
  }

  formatIssueSummary(issue: JiraIssue): string {
    const f = issue.fields;
    const subtaskCount = f.subtasks?.length || 0;
    const subtaskInfo = subtaskCount > 0 ? ` (${subtaskCount} subtasks)` : "";
    const due = f.duedate ? ` | due ${f.duedate}` : "";
    return `**${issue.key}** | ${f.issuetype.name} | ${f.status.name} | ${f.priority?.name || "-"} | ${f.assignee?.displayName || "Unassigned"} | ${f.summary}${subtaskInfo}${due}`;
  }
}
