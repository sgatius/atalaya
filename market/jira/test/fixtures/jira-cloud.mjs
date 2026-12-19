// Jira Cloud falso, en memoria y sin red, con respuestas que imitan la forma de las reales (REST v3 y Agile 1.0, según la
// documentación pública de Atlassian): sitio traducido al español, tipos con `untranslatedName` y `hierarchyLevel`,
// categorías de estado con nombre traducido, fechas con zona «+0100», createmeta paginado con `hasDefaultValue` y
// opciones deshabilitadas, búsqueda con `nextPageToken`, sprints paginados, tablero kanban sin sprints y errores 400 con
// `errorMessages` / `errors`. Solo devuelve los campos que se piden en `fields`, como Jira.
// Se usa sustituyendo globalThis.fetch: `globalThis.fetch = (u, o) => falso.fetch(u, o)`.

export const BASE = "https://ejemplo.atlassian.net";
const yo = { accountId: "712020:00000000-0000-0000-0000-000000000001", accountType: "atlassian", displayName: "Yo", active: true };
export const USUARIOS = [
  { self: `${BASE}/rest/api/3/user?accountId=712020:a1`, accountId: "712020:a1", accountType: "atlassian", displayName: "Ana Pérez", active: true, timeZone: "Europe/Madrid" },
  { self: `${BASE}/rest/api/3/user?accountId=712020:l2`, accountId: "712020:l2", accountType: "atlassian", displayName: "Luis Gómez", active: true, timeZone: "Europe/Madrid" },
];

const cat = {
  nuevo: { self: `${BASE}/rest/api/3/statuscategory/2`, id: 2, key: "new", colorName: "blue-gray", name: "Por hacer" },
  curso: { self: `${BASE}/rest/api/3/statuscategory/4`, id: 4, key: "indeterminate", colorName: "yellow", name: "En curso" },
  hecho: { self: `${BASE}/rest/api/3/statuscategory/3`, id: 3, key: "done", colorName: "green", name: "Listo" },
};
const estado = (id, name, statusCategory) => ({ self: `${BASE}/rest/api/3/status/${id}`, description: "", iconUrl: `${BASE}/images/icons/statuses/generic.png`, name, id, statusCategory });
export const ESTADOS = {
  porHacer: estado("10000", "Por hacer", cat.nuevo),
  enCurso: estado("3", "En curso", cat.curso),
  enRevision: estado("10010", "En revisión", cat.curso),
  finalizada: estado("10011", "Finalizada", cat.hecho),
  descartada: estado("10012", "Descartada", cat.hecho),
};

const tipo = (id, name, untranslatedName, subtask, hierarchyLevel) => ({
  self: `${BASE}/rest/api/3/issuetype/${id}`, id, description: "", iconUrl: `${BASE}/rest/api/2/universal_avatar/view/type/issuetype/avatar/10315`,
  name, untranslatedName, subtask, avatarId: 10315, hierarchyLevel,
});
export const TIPOS = [
  tipo("10000", "Épica", "Epic", false, 1),
  tipo("10001", "Historia", "Story", false, 0),
  tipo("10002", "Tarea", "Task", false, 0),
  tipo("10004", "Error", "Bug", false, 0),
  tipo("10005", "Historia de Soporte", "Historia de Soporte", false, 0),
  tipo("10003", "Subtarea", "Subtask", true, -1),
  tipo("10006", "Diseño", "Diseño", true, -1),
];
const T = Object.fromEntries(TIPOS.map((t) => [t.name, t]));

const prioridad = (id, name) => ({ self: `${BASE}/rest/api/3/priority/${id}`, iconUrl: `${BASE}/images/icons/priorities/${id}.svg`, name, id });
const PRIORIDADES = [prioridad("1", "Muy alta"), prioridad("2", "Alta"), prioridad("3", "Media"), prioridad("4", "Baja")];
const opcion = (id, value, extra = {}) => ({ self: `${BASE}/rest/api/3/customFieldOption/${id}`, value, id, disabled: false, ...extra });
const PRODUCTO = [opcion("10600", "Autos"), opcion("10601", "Hogar"), opcion("10602", "Vida", { disabled: true })];
const CANALES = [opcion("10700", "Web"), opcion("10701", "App")];
const UBICACION = [opcion("10800", "España", { children: [opcion("10810", "Madrid"), opcion("10811", "Barcelona")] })];
const COMPONENTES = [{ self: `${BASE}/rest/api/3/component/10100`, id: "10100", name: "Pagos" }, { self: `${BASE}/rest/api/3/component/10101`, id: "10101", name: "Pólizas" }];
const VERSIONES = [{ self: `${BASE}/rest/api/3/version/10200`, id: "10200", name: "R1 2027", archived: false, released: false, projectId: 10050 }];

const sprint = (id, state, startDate, endDate) => ({ id, self: `${BASE}/rest/agile/1.0/sprint/${id}`, state, name: `SEG Sprint ${id}`, ...(startDate ? { startDate, endDate } : {}), originBoardId: 7, goal: "" });
export const SPRINTS = [
  ...Array.from({ length: 8 }, (_, i) => sprint(30 + i, "closed", `2026-0${Math.floor(i / 2) + 6}-${i % 2 ? "15" : "01"}T07:00:00.000Z`, `2026-0${Math.floor(i / 2) + 6}-${i % 2 ? "29" : "14"}T16:00:00.000Z`)),
  sprint(38, "active", "2026-11-30T08:00:00.000Z", "2026-12-11T17:00:00.000Z"),
  sprint(39, "future"),
];

/** Campos del sitio (GET /rest/api/3/field), resumidos. */
export const CAMPOS = [
  { id: "summary", key: "summary", name: "Resumen", custom: false, schema: { type: "string", system: "summary" } },
  { id: "description", key: "description", name: "Descripción", custom: false, schema: { type: "string", system: "description" } },
  { id: "customfield_10016", key: "customfield_10016", name: "Story point estimate", custom: true, schema: { type: "number", custom: "com.pyxis.greenhopper.jira:jsw-story-points", customId: 10016 } },
  { id: "customfield_10020", key: "customfield_10020", name: "Sprint", custom: true, clauseNames: ["cf[10020]", "Sprint"], schema: { type: "array", items: "json", custom: "com.pyxis.greenhopper.jira:gh-sprint", customId: 10020 } },
  { id: "customfield_10500", key: "customfield_10500", name: "Producto", custom: true, schema: { type: "option", custom: "com.atlassian.jira.plugin.system.customfieldtypes:select", customId: 10500 } },
];

const doc = (...content) => ({ type: "doc", version: 1, content });
const p = (text) => ({ type: "paragraph", content: [{ type: "text", text }] });
const h2 = (text) => ({ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text }] });
const lista = (...xs) => ({ type: "bulletList", content: xs.map((x) => ({ type: "listItem", content: [p(x)] })) });

function issue(key, t, summary, status, extra = {}) {
  const id = String(10300 + Number(key.split("-")[1]));
  return {
    expand: "renderedFields,names,schema,operations,editmeta,changelog,versionedRepresentations",
    id, self: `${BASE}/rest/api/3/issue/${id}`, key,
    fields: {
      summary, issuetype: T[t], status, priority: PRIORIDADES[2], labels: [], assignee: null,
      reporter: USUARIOS[0], project: { self: `${BASE}/rest/api/3/project/10050`, id: "10050", key: "SEG", name: "Seguros", projectTypeKey: "software" },
      created: "2026-10-01T09:00:00.000+0200", updated: "2026-11-15T12:30:00.000+0100", resolutiondate: null, description: null,
      components: [], fixVersions: [], customfield_10016: null, customfield_10020: null, customfield_10500: null,
      comment: { comments: [], self: "", maxResults: 0, total: 0, startAt: 0 },
      ...extra,
    },
  };
}
const padreDe = (i) => ({ id: i.id, key: i.key, self: i.self, fields: { summary: i.fields.summary, status: i.fields.status, priority: i.fields.priority, issuetype: i.fields.issuetype } });

function datos() {
  const epica = issue("SEG-1", "Épica", "Renovación online de pólizas", ESTADOS.porHacer);
  const historia = issue("SEG-12", "Historia", "Pago con tarjeta en la renovación", ESTADOS.enCurso, {
    parent: padreDe(epica), assignee: USUARIOS[0], labels: ["web", "pagos"], priority: PRIORIDADES[1],
    customfield_10016: 5.0, customfield_10020: [SPRINTS[7], SPRINTS[8]].map(({ self: _s, ...s }) => ({ ...s, boardId: 7 })),
    components: [COMPONENTES[0]], fixVersions: [VERSIONES[0]], customfield_10500: PRODUCTO[0],
    created: "2026-11-03T10:15:30.123+0100", updated: "2026-12-01T16:40:02.517+0100",
    description: doc(p("Como cliente quiero pagar la renovación con tarjeta."), h2("Criterios de aceptación"), lista("Visa y Mastercard", "Aviso si se rechaza")),
  });
  return [
    epica,
    historia,
    issue("SEG-13", "Subtarea", "Validar el importe", ESTADOS.finalizada, { parent: padreDe(historia), assignee: USUARIOS[1], resolutiondate: "2026-11-20T12:00:00.000+0100" }),
    issue("SEG-14", "Historia", "Pago con monedero electrónico", ESTADOS.descartada, { parent: padreDe(epica), resolutiondate: "2026-11-10T09:00:00.000+0100" }),
    issue("SEG-20", "Error", "Fallo al pagar con una tarjeta caducada", ESTADOS.porHacer, { labels: ["pagos"] }),
    issue("SEG-21", "Historia de Soporte", "Consulta de un cliente sobre su recibo", ESTADOS.enRevision),
  ];
}

const COMENTARIOS = Array.from({ length: 3 }, (_, i) => ({
  self: `${BASE}/rest/api/3/issue/10312/comment/1000${i}`, id: `1000${i}`, author: USUARIOS[i % 2], updateAuthor: USUARIOS[i % 2],
  body: doc(p(`Comentario ${i + 1}`)), created: `2026-11-0${i + 4}T09:00:00.000+0100`, updated: `2026-11-0${i + 4}T09:00:00.000+0100`, jsdPublic: true,
}));

/** createmeta de un tipo: campos con la forma de GET /rest/api/3/issue/createmeta/{proyecto}/issuetypes/{id}. */
function camposCrear(t) {
  const c = (key, name, schema, extra = {}) => ({ required: false, schema, name, key, fieldId: key, hasDefaultValue: false, operations: ["set"], ...extra });
  const base = [
    c("issuetype", "Tipo de incidencia", { type: "issuetype", system: "issuetype" }, { required: true, allowedValues: [t] }),
    c("project", "Proyecto", { type: "project", system: "project" }, { required: true, allowedValues: [{ id: "10050", key: "SEG", name: "Seguros" }] }),
    c("summary", "Resumen", { type: "string", system: "summary" }, { required: true }),
    c("reporter", "Informador", { type: "user", system: "reporter" }, { required: true, hasDefaultValue: true, autoCompleteUrl: `${BASE}/rest/api/3/user/recommend?context=Reporter&issueKey=` }),
    c("description", "Descripción", { type: "string", system: "description" }),
    c("priority", "Prioridad", { type: "priority", system: "priority" }, { hasDefaultValue: true, allowedValues: PRIORIDADES }),
    c("labels", "Etiquetas", { type: "array", items: "string", system: "labels" }, { operations: ["add", "set", "remove"] }),
    c("assignee", "Persona asignada", { type: "user", system: "assignee" }),
    c("components", "Componentes", { type: "array", items: "component", system: "components" }, { operations: ["add", "set", "remove"], allowedValues: COMPONENTES }),
    c("fixVersions", "Versiones de corrección", { type: "array", items: "version", system: "fixVersions" }, { operations: ["set", "add", "remove"], allowedValues: VERSIONES }),
  ];
  const padre = (required) => c("parent", "Principal", { type: "issuelink", system: "parent" }, { required });
  const producto = (required) => c("customfield_10500", "Producto", { type: "option", custom: "com.atlassian.jira.plugin.system.customfieldtypes:select", customId: 10500 }, { required, allowedValues: PRODUCTO });
  const extra = {
    "10000": [producto(true)],
    "10001": [padre(false), producto(true),
      c("customfield_10016", "Story point estimate", { type: "number", custom: "com.pyxis.greenhopper.jira:jsw-story-points", customId: 10016 }),
      c("customfield_10020", "Sprint", { type: "array", items: "json", custom: "com.pyxis.greenhopper.jira:gh-sprint", customId: 10020 }),
      c("customfield_10501", "Canales", { type: "array", items: "option", custom: "com.atlassian.jira.plugin.system.customfieldtypes:multiselect", customId: 10501 }, { operations: ["add", "set", "remove"], allowedValues: CANALES }),
      c("customfield_10502", "Ubicación", { type: "option-with-child", custom: "com.atlassian.jira.plugin.system.customfieldtypes:cascadingselect", customId: 10502 }, { allowedValues: UBICACION }),
      c("customfield_10503", "Referencia", { type: "string", custom: "com.atlassian.jira.plugin.system.customfieldtypes:textfield", customId: 10503 })],
    "10002": [padre(false)],
    "10004": [padre(false), producto(false)],
    "10005": [padre(false), producto(false), c("customfield_10503", "Referencia", { type: "string", custom: "com.atlassian.jira.plugin.system.customfieldtypes:textfield", customId: 10503 }, { required: true })],
    "10003": [padre(true)],
    "10006": [padre(true)],
  }[t.id] ?? [];
  return [...base, ...extra];
}

/** editmeta de una issue (GET /rest/api/3/issue/{clave}/editmeta): lo que la pantalla de edición deja cambiar. */
function camposEditar() {
  const c = (key, name, schema, extra = {}) => ({ required: false, schema, name, key, operations: ["set"], ...extra });
  const f = [
    c("summary", "Resumen", { type: "string", system: "summary" }, { required: true }),
    c("description", "Descripción", { type: "string", system: "description" }),
    c("labels", "Etiquetas", { type: "array", items: "string", system: "labels" }, { operations: ["add", "set", "remove"] }),
    c("priority", "Prioridad", { type: "priority", system: "priority" }, { allowedValues: PRIORIDADES }),
    c("components", "Componentes", { type: "array", items: "component", system: "components" }, { allowedValues: COMPONENTES }),
    c("customfield_10500", "Producto", { type: "option", custom: "com.atlassian.jira.plugin.system.customfieldtypes:select", customId: 10500 }, { allowedValues: PRODUCTO }),
    c("customfield_10016", "Story point estimate", { type: "number", custom: "com.pyxis.greenhopper.jira:jsw-story-points", customId: 10016 }),
  ];
  return Object.fromEntries(f.map((x) => [x.key, x]));
}

const TRANSICIONES = [
  { id: "21", name: "Enviar a revisión", to: ESTADOS.enRevision, hasScreen: false, isGlobal: false, isInitial: false, isAvailable: true, isConditional: false, isLooped: false, fields: {} },
  {
    id: "31", name: "Finalizar", to: ESTADOS.finalizada, hasScreen: true, isGlobal: false, isInitial: false, isAvailable: true, isConditional: false, isLooped: false,
    fields: { resolution: { required: true, schema: { type: "resolution", system: "resolution" }, name: "Resolución", key: "resolution", hasDefaultValue: false, operations: ["set"], allowedValues: [{ id: "10000", name: "Hecho" }, { id: "10001", name: "No se hará" }] } },
  },
  { id: "41", name: "Descartar", to: ESTADOS.descartada, hasScreen: false, isGlobal: true, isInitial: false, isAvailable: true, isConditional: false, isLooped: false, fields: {} },
];

const TABLEROS = [
  { id: 7, self: `${BASE}/rest/agile/1.0/board/7`, name: "Tablero SEG", type: "scrum", location: { projectId: 10050, displayName: "Seguros (SEG)", projectName: "Seguros", projectKey: "SEG", projectTypeKey: "software", name: "Seguros (SEG)" } },
  { id: 8, self: `${BASE}/rest/agile/1.0/board/8`, name: "Soporte SEG", type: "kanban", location: { projectId: 10050, projectKey: "SEG", name: "Seguros (SEG)" } },
];

// ── JQL: solo lo que genera el adaptador (jqlDeAmbito / jqlDeFiltros) y lo que usa el cliente ──────────────

/** Parte una JQL por AND/OR de primer nivel (respetando paréntesis y comillas). */
function partir(jql, op) {
  const out = [];
  let prof = 0, comillas = false, ini = 0;
  for (let i = 0; i < jql.length; i++) {
    const ch = jql[i];
    if (ch === '"' && jql[i - 1] !== "\\") comillas = !comillas;
    if (comillas) continue;
    if (ch === "(") prof++;
    if (ch === ")") prof--;
    if (prof === 0 && jql.startsWith(` ${op} `, i)) { out.push(jql.slice(ini, i).trim()); ini = i + op.length + 2; i += op.length + 1; }
  }
  out.push(jql.slice(ini).trim());
  return out;
}
const valores = (s) => (s.match(/"((?:[^"\\]|\\.)*)"|[^,\s()]+/g) ?? []).map((x) => x.replace(/^"|"$/g, "").replace(/\\"/g, '"'));
const lleno = (s) => s.trim().replace(/^\((.*)\)$/s, "$1");

class JqlError extends Error {}

function predicado(clausula, todas) {
  const c = clausula.trim();
  if (/^NOT /.test(c)) { const q = predicado(c.slice(4), todas); return (i) => !q(i); }
  if (/^\(.*\)$/s.test(c)) return compilar(lleno(c), todas);
  let m;
  const enEpica = (eps) => (i) => eps.includes(i.key) || eps.includes(i.fields.parent?.key) || eps.includes(todas.find((x) => x.key === i.fields.parent?.key)?.fields.parent?.key);
  if ((m = /^project = (\w+)$/.exec(c))) return (i) => i.fields.project.key === m[1];
  if ((m = /^parentEpic in \((.*)\)$/.exec(c))) return enEpica(valores(m[1]));
  if ((m = /^parent = ([\w-]+)$/.exec(c))) return (i) => i.fields.parent?.key === m[1];
  if ((m = /^key = ([\w-]+)$/.exec(c))) return (i) => i.key === m[1];
  if ((m = /^labels in \((.*)\)$/.exec(c))) { const v = valores(m[1]); return (i) => i.fields.labels.some((l) => v.includes(l)); }
  if ((m = /^labels is EMPTY$/.exec(c))) return (i) => !i.fields.labels.length;
  if ((m = /^labels not in \((.*)\)$/.exec(c))) { const v = valores(m[1]); return (i) => i.fields.labels.length > 0 && !i.fields.labels.some((l) => v.includes(l)); }
  if ((m = /^component in \((.*)\)$/.exec(c))) { const v = valores(m[1]); return (i) => i.fields.components.some((x) => v.includes(x.name)); }
  if ((m = /^fixVersion in \((.*)\)$/.exec(c))) { const v = valores(m[1]); return (i) => i.fields.fixVersions.some((x) => v.includes(x.name)); }
  if ((m = /^filter = (\d+)$/.exec(c))) { if (m[1] !== "10040") throw new JqlError(`The value '${m[1]}' does not exist for the field 'filter'.`); return (i) => !i.fields.issuetype.subtask; }
  if ((m = /^updated >= "-(\d+)m"$/.exec(c))) { const desde = Date.now() - Number(m[1]) * 60000; return (i) => Date.parse(i.fields.updated) >= desde; }
  if (c === "statusCategory != Done") return (i) => i.fields.status.statusCategory.key !== "done";
  if (c === "statusCategory = Done") return (i) => i.fields.status.statusCategory.key === "done";
  if (c === 'statusCategory = "To Do"') return (i) => i.fields.status.statusCategory.key === "new";
  if (c === 'statusCategory = "In Progress"') return (i) => i.fields.status.statusCategory.key === "indeterminate";
  if ((m = /^issuetype in \(([\d,\s]+)\)$/.exec(c))) { const v = valores(m[1]); return (i) => v.includes(i.fields.issuetype.id); }
  if (c === "issuetype in subTaskIssueTypes()") return (i) => i.fields.issuetype.subtask;
  if (c === "issuetype in standardIssueTypes()") return (i) => !i.fields.issuetype.subtask;
  if ((m = /^issuetype = "(.*)"$/.exec(c))) return (i) => i.fields.issuetype.name === m[1];
  if ((m = /^text ~ "(.*)"$/.exec(c))) return (i) => i.fields.summary.toLowerCase().includes(m[1].toLowerCase());
  const campo = /^(\w+)/.exec(c)?.[1] ?? c;
  throw new JqlError(`Field '${campo}' does not exist or you do not have permission to view it.`);
}
function compilar(jql, todas) {
  const ors = partir(jql, "OR");
  if (ors.length > 1) { const ps = ors.map((x) => compilar(x, todas)); return (i) => ps.some((q) => q(i)); }
  const ps = partir(jql, "AND").map((x) => predicado(x, todas));
  return (i) => ps.every((q) => q(i));
}

// ── Servidor ─────────────────────────────────────────────────────────────────────────────────────────────

export class JiraCloudFalso {
  constructor({ paginaBusqueda = 2, paginaCrear = 4, paginaAgile = 3 } = {}) {
    this.issues = datos();
    this.peticiones = [];
    this.pagina = { busqueda: paginaBusqueda, crear: paginaCrear, agile: paginaAgile };
    this.siguiente = 101;
  }

  /** Peticiones que escriben (POST, PUT, DELETE). */
  escrituras() {
    return this.peticiones.filter((r) => r.metodo !== "GET");
  }

  /** Una issue con solo los campos pedidos (`fields` separado por comas; «*all» = todos). */
  recortar(i, campos) {
    const lista = String(campos ?? "*all").split(",").filter(Boolean);
    const fields = lista.includes("*all") ? i.fields : Object.fromEntries(lista.filter((k) => k in i.fields).map((k) => [k, i.fields[k]]));
    return { expand: i.expand, id: i.id, self: i.self, key: i.key, fields: structuredClone(fields) };
  }

  async fetch(entrada, opciones = {}) {
    const url = new URL(String(entrada));
    const metodo = (opciones.method || "GET").toUpperCase();
    const cuerpo = typeof opciones.body === "string" ? JSON.parse(opciones.body) : undefined;
    this.peticiones.push({ metodo, ruta: url.pathname, query: Object.fromEntries(url.searchParams), cuerpo });
    const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json;charset=UTF-8" } });
    const vacio = (status = 204) => new Response(null, { status });
    const error = (status, errorMessages = [], errors = {}) => json({ errorMessages, errors }, status);
    const q = url.searchParams;
    const r = url.pathname;
    let m;

    if (r === "/rest/api/3/myself") return json(yo);
    if (r === "/rest/api/3/field") return json(CAMPOS);
    if (r === "/rest/api/3/user/search") {
      const s = (q.get("query") || "").toLowerCase();
      return json(USUARIOS.filter((u) => u.displayName.toLowerCase().includes(s)));
    }

    if (r === "/rest/api/3/search/jql") {
      let pred;
      try { pred = compilar(q.get("jql").replace(/\s+ORDER BY[\s\S]*$/i, ""), this.issues); } catch (e) {
        if (e instanceof JqlError) return error(400, [e.message]);
        throw e;
      }
      const todas = this.issues.filter(pred);
      const desde = Number(q.get("nextPageToken") || 0);
      const n = Math.min(Number(q.get("maxResults") || 50), this.pagina.busqueda);
      const issues = todas.slice(desde, desde + n).map((i) => this.recortar(i, q.get("fields")));
      const fin = desde + issues.length >= todas.length;
      return json({ issues, ...(fin ? {} : { nextPageToken: String(desde + issues.length) }), isLast: fin });
    }

    if (r === "/rest/api/3/issue/createmeta/SEG/issuetypes") return json({ issueTypes: TIPOS, maxResults: 50, startAt: 0, total: TIPOS.length });
    if ((m = /^\/rest\/api\/3\/issue\/createmeta\/SEG\/issuetypes\/(\d+)$/.exec(r))) {
      const t = TIPOS.find((x) => x.id === m[1]);
      if (!t) return error(404, ["No se ha encontrado el tipo de incidencia."]);
      const todos = camposCrear(t);
      const desde = Number(q.get("startAt") || 0);
      const n = Math.min(Number(q.get("maxResults") || 50), this.pagina.crear);
      return json({ fields: todos.slice(desde, desde + n), maxResults: n, startAt: desde, total: todos.length });
    }
    if (/^\/rest\/api\/3\/issue\/createmeta\/\w+\/issuetypes/.test(r)) return error(404, ["No existe el proyecto o no tienes permiso para verlo."]);

    if (r === "/rest/api/3/issue" && metodo === "POST") {
      const f = cuerpo.fields;
      if (String(f.summary ?? "").length > 255) return error(400, [], { summary: "El resumen debe tener menos de 255 caracteres." });
      if (f.customfield_10500 && PRODUCTO.find((o) => o.id === f.customfield_10500.id)?.disabled !== false) return error(400, [], { customfield_10500: `Option id '${f.customfield_10500.id}' is not valid` });
      const key = `SEG-${this.siguiente++}`;
      return json({ id: String(10300 + this.siguiente), key, self: `${BASE}/rest/api/3/issue/${key}` }, 201);
    }

    if ((m = /^\/rest\/api\/3\/issue\/([\w-]+)(\/.*)?$/.exec(r))) {
      const i = this.issues.find((x) => x.key === m[1] || x.id === m[1]);
      if (!i) return error(404, ["La incidencia no existe o no tienes permiso para verla."]);
      const sub = m[2] ?? "";
      if (sub === "" && metodo === "GET") {
        const recortada = this.recortar(i, q.get("fields"));
        if (recortada.fields.comment) recortada.fields.comment = { comments: COMENTARIOS.slice(0, 1), self: "", maxResults: 1, total: COMENTARIOS.length, startAt: 0 };
        if (q.get("expand")?.includes("names")) recortada.names = Object.fromEntries(CAMPOS.map((c) => [c.id, c.name]));
        return json(recortada);
      }
      if (sub === "" && metodo === "PUT") {
        const f = cuerpo.fields ?? {};
        const meta = camposEditar();
        const fuera = Object.keys(f).find((k) => !meta[k]);
        if (fuera) return error(400, [], { [fuera]: `Field '${fuera}' cannot be set. It is not on the appropriate screen, or unknown.` });
        Object.assign(i.fields, f);
        return vacio();
      }
      if (sub === "/editmeta") return json({ fields: camposEditar() });
      if (sub === "/comment" && metodo === "GET") {
        const desde = Number(q.get("startAt") || 0);
        const n = Number(q.get("maxResults") || 50);
        return json({ startAt: desde, maxResults: n, total: COMENTARIOS.length, comments: COMENTARIOS.slice(desde, desde + n) });
      }
      if (sub === "/comment" && metodo === "POST") return json({ self: `${i.self}/comment/10099`, id: "10099", author: yo, body: cuerpo.body, created: "2026-12-06T10:00:00.000+0100", updated: "2026-12-06T10:00:00.000+0100", jsdPublic: true }, 201);
      if (sub === "/transitions" && metodo === "GET") return json({ expand: "transitions", transitions: TRANSICIONES });
      if (sub === "/transitions" && metodo === "POST") {
        const t = TRANSICIONES.find((x) => x.id === cuerpo.transition?.id);
        if (!t) return error(400, ["La transición no es válida para esta incidencia."]);
        if (t.fields.resolution && !cuerpo.fields?.resolution) return error(400, [], { resolution: "Se requiere la resolución." });
        i.fields.status = t.to;
        return vacio();
      }
    }

    if (r === "/rest/agile/1.0/board") {
      const lista = TABLEROS.filter((b) => !q.get("projectKeyOrId") || b.location.projectKey === q.get("projectKeyOrId"));
      return json({ maxResults: 50, startAt: 0, total: lista.length, isLast: true, values: lista });
    }
    if ((m = /^\/rest\/agile\/1\.0\/board\/(\d+)\/configuration$/.exec(r))) {
      const b = TABLEROS.find((x) => x.id === Number(m[1]));
      return json({ id: b.id, name: b.name, type: b.type, self: `${b.self}/configuration`, location: { type: "project", key: "SEG", id: "10050" }, filter: { id: b.id === 7 ? "10040" : "10041", self: `${BASE}/rest/api/3/filter/10040` }, subQuery: { query: "fixVersion in unreleasedVersions() OR fixVersion is EMPTY" }, columnConfig: { columns: [], constraintType: "issueCount" }, ranking: { rankCustomFieldId: 10019 } });
    }
    if ((m = /^\/rest\/agile\/1\.0\/board\/(\d+)\/sprint$/.exec(r))) {
      if (Number(m[1]) === 8) return error(400, ["The board does not support sprints"]);
      const todos = SPRINTS.filter((s) => !q.get("state") || q.get("state").split(",").includes(s.state));
      const desde = Number(q.get("startAt") || 0);
      const n = Math.min(Number(q.get("maxResults") || 50), this.pagina.agile);
      const values = todos.slice(desde, desde + n);
      return json({ maxResults: n, startAt: desde, isLast: desde + values.length >= todos.length, values });
    }

    return error(404, [`Ruta no simulada: ${metodo} ${r}`]);
  }
}
