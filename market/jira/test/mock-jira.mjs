// Cliente de Jira simulado en memoria (sin red) para las pruebas del espejo y de la pantalla.
const EPIC = { name: "Epic", subtask: false, hierarchyLevel: 1 };
const STORY = { name: "Historia", subtask: false, hierarchyLevel: 0 };
const SUBTASK = { name: "Subtarea", subtask: true, hierarchyLevel: -1 };

const doc = (...content) => ({ version: 1, type: "doc", content });
const p = (...content) => ({ type: "paragraph", content });
const t = (text, marks) => (marks ? { type: "text", text, marks } : { type: "text", text });
const h = (level, text) => ({ type: "heading", attrs: { level }, content: [t(text)] });
const ul = (...items) => ({ type: "bulletList", content: items.map((i) => ({ type: "listItem", content: [p(t(i))] })) });

const users = [
  { accountId: "acc-ana", displayName: "Ana Pérez" },
  { accountId: "acc-luis", displayName: "Luis Gómez" },
];

export function fixtureIssues() {
  let n = 0;
  const ts = () => new Date(Date.UTC(2026, 10, 1, 10, 0, n++)).toISOString();
  const status = (name, key) => ({ name, statusCategory: { key, name } });
  const base = (key, type, summary, extra = {}) => ({
    key,
    id: String(1000 + Number(key.split("-")[1])),
    self: "",
    fields: {
      summary,
      description: null,
      status: status("Por hacer", "new"),
      issuetype: type,
      project: { key: key.split("-")[0] },
      labels: [],
      priority: { name: "Medium" },
      assignee: null,
      updated: ts(),
      customfield_10016: null,
      customfield_10020: null,
      ...extra,
    },
  });
  const epicParent = { key: "CORE-100", fields: { summary: "Épica de pagos: fase 1/2", issuetype: EPIC } };
  const storyParent = { key: "CORE-123", fields: { summary: "Pagar con tarjeta", issuetype: STORY } };
  return [
    base("CORE-100", EPIC, "Épica de pagos: fase 1/2", { description: doc(p(t("Objetivo de la épica."))) }),
    base("CORE-123", STORY, "Pagar con tarjeta", {
      parent: epicParent,
      assignee: users[0],
      labels: ["pagos", "web"],
      customfield_10016: 5,
      customfield_10020: [{ id: 42, name: "Sprint 42", state: "active" }],
      status: status("En curso", "indeterminate"),
      description: doc(
        p(t("Como "), t("cliente", [{ type: "strong" }]), t(" quiero pagar con "), t("tarjeta", [{ type: "em" }]), t(".")),
        h(2, "Contexto"),
        ul("Visa", "Mastercard"),
        { type: "codeBlock", attrs: { language: "json" }, content: [t('{"a": 1}')] },
        h(2, "Criterios de aceptación"),
        ul("Dado un pago válido, se confirma", "Dado un pago rechazado, se avisa")
      ),
    }),
    base("CORE-124", SUBTASK, "Backend del cobro", { parent: storyParent, assignee: users[1], description: doc(p(t("Endpoint POST /pagos"))) }),
    base("CORE-125", SUBTASK, "Pantalla de pago", { parent: storyParent }),
    base("CORE-130", STORY, "Historia con imagen", {
      parent: epicParent,
      description: doc(p(t("Mira la imagen:")), { type: "mediaSingle", content: [{ type: "media", attrs: { id: "x", alt: "captura.png" } }] }),
    }),
    base("CORE-456", STORY, "Historia huérfana", { description: doc(p(t("Sin épica."))) }),
  ];
}

export class MockJira {
  constructor(issues = fixtureIssues()) {
    this.issues = new Map(issues.map((i) => [i.key, structuredClone(i)]));
    this.calls = [];
    this.next = 900;
    this.clock = Date.UTC(2026, 10, 8, 9, 0, 0);
  }

  tick() {
    this.clock += 1000;
    return new Date(this.clock).toISOString();
  }

  /** Simula que la sesión caduca tras `n` escrituras */
  expireSessionAfter(n) {
    this.writesLeft = n;
  }

  checkSession() {
    if (this.writesLeft === undefined) return;
    if (this.writesLeft <= 0) {
      const e = new Error("La sesión de Jira no es válida o ha caducado");
      e.code = "SESSION_EXPIRED";
      throw e;
    }
    this.writesLeft--;
  }

  /** Simula un cambio hecho en Jira por otra persona */
  remoteEdit(key, fields) {
    const i = this.issues.get(key);
    Object.assign(i.fields, fields);
    i.fields.updated = this.tick();
  }

  enrich(issue) {
    const c = structuredClone(issue);
    c.fields.subtasks = [...this.issues.values()]
      .filter((x) => x.fields.parent?.key === issue.key && x.fields.issuetype.subtask)
      .map((x) => ({ key: x.key, fields: { summary: x.fields.summary, status: x.fields.status, issuetype: x.fields.issuetype } }));
    return c;
  }

  async searchIssues(jql) {
    this.calls.push(["search", jql]);
    const all = [...this.issues.values()];
    const list = (s) => s.split(",").map((x) => x.trim());
    let m;
    let out;
    if ((m = /key in \(([^)]*)\)/.exec(jql))) out = all.filter((i) => list(m[1]).includes(i.key));
    else if ((m = /parent in \(([^)]*)\)/.exec(jql))) out = all.filter((i) => list(m[1]).includes(i.fields.parent?.key));
    else if ((m = /parent = ([A-Z0-9_]+-\d+)/.exec(jql))) out = all.filter((i) => i.fields.parent?.key === m[1]);
    else if ((m = /key = ([A-Z0-9_]+-\d+)/.exec(jql))) out = all.filter((i) => i.key === m[1]);
    else if ((m = /project = ([A-Z0-9_]+)/.exec(jql))) out = all.filter((i) => i.fields.project.key === m[1]);
    else if (/^bad/.test(jql)) throw new Error(`Jira API error: 400 Bad Request - /rest/api/3/search/jql?jql=x\n{"errorMessages":["Error in the JQL Query: unexpected 'bad'"],"errors":{}}`);
    else out = [];
    if (/not in subTaskIssueTypes\(\)/.test(jql)) out = out.filter((i) => !i.fields.issuetype.subtask);
    return out.map((i) => this.enrich(i));
  }

  async getFields() {
    return [
      { id: "summary", name: "Resumen", schema: { type: "string" } },
      { id: "description", name: "Descripción", schema: { type: "string" } },
      { id: "customfield_10016", name: "Story point estimate", schema: { type: "number" } },
      { id: "customfield_10020", name: "Sprint", schema: { type: "array", custom: "com.pyxis.greenhopper.jira:gh-sprint" } },
      { id: "customfield_300", name: "Área", schema: { type: "option" } },
    ];
  }

  async updateIssue(key, fields) {
    this.checkSession();
    this.calls.push(["update", key, structuredClone(fields)]);
    const i = this.issues.get(key);
    if (!i) throw new Error(`Jira API error: 404 Not Found - ${key}`);
    for (const [k, v] of Object.entries(fields)) {
      if (k === "priority") i.fields.priority = v;
      else i.fields[k] = v;
    }
    i.fields.updated = this.tick();
  }

  async createIssue(fields) {
    this.calls.push(["create", structuredClone(fields)]);
    const key = `${fields.project.key}-${this.next++}`;
    const parent = this.issues.get(fields.parent?.key);
    this.issues.set(key, {
      key,
      id: key,
      self: "",
      fields: {
        summary: fields.summary,
        description: fields.description ?? null,
        status: { name: "Por hacer", statusCategory: { key: "new", name: "Por hacer" } },
        issuetype: fields.issuetype.name === "Subtarea" ? SUBTASK : { name: fields.issuetype.name, subtask: false, hierarchyLevel: 0 },
        project: fields.project,
        labels: fields.labels ?? [],
        ...(fields.customfield_300 ? { customfield_300: fields.customfield_300 } : {}),
        priority: { name: "Medium" },
        assignee: fields.assignee ? users.find((u) => u.accountId === fields.assignee.accountId) : null,
        parent: parent ? { key: parent.key, fields: { summary: parent.fields.summary, issuetype: parent.fields.issuetype } } : undefined,
        updated: this.tick(),
      },
    });
    return { id: key, key, url: `https://jira.example/browse/${key}` };
  }

  async assignIssue(key, accountId) {
    this.calls.push(["assign", key, accountId]);
    const i = this.issues.get(key);
    i.fields.assignee = accountId ? users.find((u) => u.accountId === accountId) ?? { accountId, displayName: accountId } : null;
    i.fields.updated = this.tick();
  }

  async searchUsers(q) {
    const s = q.toLowerCase();
    return users.filter((u) => u.displayName.toLowerCase().includes(s));
  }

  async getAssignableUsers(project) {
    this.calls.push(["search", `assignable ${project}`]);
    return project === "CORE" ? users : [];
  }

  async getCreateMeta(project, type) {
    this.calls.push(["search", `createmeta ${project} ${type}`]);
    const types = { epic: "10000", historia: "10001", story: "10001", subtarea: "10002" };
    const id = types[String(type).toLowerCase()];
    if (!id) throw new Error(`El proyecto ${project} no tiene el tipo de issue «${type}»`);
    return {
      issueTypeId: id,
      issueType: type,
      subtask: id === "10002",
      fields: [
        { fieldId: "summary", name: "Resumen", required: true },
        { fieldId: "description", name: "Descripción", required: false },
        { fieldId: "labels", name: "Etiquetas", required: false, schema: { type: "array", items: "string" } },
        { fieldId: "customfield_300", name: "Área", required: false, schema: { type: "option" }, allowedValues: [{ id: "1", value: "Ventas" }, { id: "2", value: "Vida" }] },
        { fieldId: "customfield_10016", name: "Story point estimate", required: false, schema: { type: "number" } },
      ],
    };
  }

  async getSubtaskIssueType() {
    return "Subtarea";
  }

  async isSessionValid() {
    return true;
  }

  async getProjects(query) {
    const all = [
      { id: "10001", key: "CORE", name: "Core" },
      { id: "10002", key: "OTRO", name: "Another" },
      { id: "10003", key: "PORT", name: "Portal" },
    ].sort((a, b) => a.name.localeCompare(b.name));
    const q = (query || "").toLowerCase();
    return all.filter((p) => !q || p.key.toLowerCase().includes(q) || p.name.toLowerCase().includes(q));
  }

  async getBoards(_name, project) {
    this.boardQueries = [...(this.boardQueries || []), project];
    const all = [
      { id: 7, name: "CORE board", type: "scrum", project: "CORE" },
      { id: 8, name: "OTRO kanban", type: "kanban", project: "OTRO" },
      { id: 9, name: "OTRO scrum", type: "scrum", project: "OTRO" },
      { id: 10, name: "Mal tipado", type: "scrum", project: "MALT" },
    ];
    return all.filter((b) => !project || b.project === project).map(({ project: _p, ...b }) => b);
  }

  async getBoard(id) {
    const b = (await this.getBoards()).find((x) => x.id === id);
    if (!b) throw new Error(`Jira API error: 404 Not Found - /rest/agile/1.0/board/${id}\n{"errorMessages":["El tablero no existe"]}`);
    return b;
  }

  async getBoardConfiguration(id) {
    if (id !== 8) throw new Error("Jira API error: 404 Not Found - conf");
    return {
      id,
      columnConfig: {
        columns: [
          { name: "Backlog", statuses: [{ id: "1" }] },
          { name: "Haciendo", statuses: [{ id: "3" }] },
          { name: "Hecho", statuses: [{ id: "10001" }] },
        ],
      },
    };
  }

  async getBoardIssuesJql(id, jql = "") {
    this.calls.push(["search", `board ${id}${jql ? ` ${jql}` : ""}`]);
    const st = { "CORE-123": { id: "3", name: "En curso", statusCategory: { key: "indeterminate" } } };
    const proj = /project = ([A-Z0-9_]+)/.exec(jql)?.[1];
    // El board 7 solo contiene la historia CORE-123 (para probar la bajada acotada a un tablero)
    const only = this.boardOnly?.[id];
    return [...this.issues.values()]
      .filter((i) => !i.fields.issuetype.subtask)
      .filter((i) => !proj || i.fields.project.key === proj)
      .filter((i) => !only || only.includes(i.key))
      .map((i) => {
        const c = this.enrich(i);
        c.fields.status = st[i.key] ?? { id: "1", name: "Por hacer", statusCategory: { key: "new" } };
        return c;
      });
  }

  async getBoardSprints(id, state = "active") {
    if (id === 8 || id === 10) throw new Error(`Jira API error: 400 Bad Request - /rest/agile/1.0/board/${id}/sprint?state=active\n{"errorMessages":["The board does not support sprints"],"errors":{}}`);
    if (id === 9) return [];
    if (state === "future") return [{ id: 43, name: "Sprint 43", state: "future" }];
    return [{ id: 42, name: "Sprint 42", state: "active" }];
  }

  // ── Gestión 2.4.0 ──
  async getEditMeta(key) {
    if (!this.issues.has(key)) throw new Error(`Jira API error: 404 Not Found - ${key}`);
    return {
      fields: {
        priority: { name: "Prioridad", allowedValues: [{ id: "1", name: "High" }, { id: "3", name: "Medium" }] },
        labels: { name: "Etiquetas" },
        customfield_10016: { name: "Story point estimate" },
        components: { name: "Componentes", allowedValues: [{ id: "100", name: "API" }, { id: "101", name: "Web" }] },
      },
    };
  }

  async moveIssuesToSprint(sprintId, keys) {
    this.calls.push(["sprint", sprintId, keys]);
  }

  async moveIssuesToBacklog(keys) {
    this.calls.push(["backlog", keys]);
  }

  async rankIssues(keys, target) {
    this.calls.push(["rank", keys, target]);
  }

  async getFavouriteFilters() {
    return [{ id: "500", name: "Mis abiertas", jql: "assignee = currentUser() AND statusCategory != Done" }];
  }

  async getIssueLinkTypes() {
    return [{ id: "1", name: "Blocks", inward: "is blocked by", outward: "blocks" }];
  }

  async createIssueLink(type, outward, inward) {
    this.calls.push(["link", type, outward, inward]);
  }

  async deleteIssueLink(id) {
    this.calls.push(["unlink", id]);
  }

  async addAttachment(key, filename, data) {
    this.calls.push(["attach", key, filename, Buffer.from(data).toString("utf8")]);
    return [{ id: "77", filename, size: data.length }];
  }

  async addRemoteLink(key, link) {
    this.calls.push(["remotelink", key, link]);
    return { id: 9 };
  }

  async getIssueAttachmentContents() {
    return { downloaded: [], failed: [] };
  }

  async getSprintIssues() {
    return [...this.issues.values()].filter((i) => i.fields.customfield_10020).map((i) => this.enrich(i));
  }

  async getIssue(key) {
    const i = this.issues.get(key);
    if (!i) throw new Error(`Jira API error: 404 Not Found - ${key}`);
    return { ...this.enrich(i), names: {} };
  }

  async getIssueComments() {
    return [{ id: "1", author: users[0], body: "Hola", created: "2026-11-01", updated: "2026-11-01" }];
  }

  async getIssueTransitions() {
    return [
      { id: "11", name: "Empezar", to: { name: "En curso" } },
      { id: "31", name: "Terminar", to: { name: "Hecho" } },
    ];
  }

  async transitionIssue(key, transition) {
    this.calls.push(["transition", key, transition]);
    return { transition, status: "En curso" };
  }

  async addComment(key, body) {
    this.calls.push(["comment", key, body]);
    return { id: "2", created: "2026-11-08" };
  }

  browseUrl(key) {
    return `https://jira.example/browse/${key}`;
  }

  writes() {
    return this.calls.filter((c) => c[0] !== "search");
  }
}
