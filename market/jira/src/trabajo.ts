// Adaptador del contrato de gestión v1 de Atalaya (docs/contrato-gestion.md en Atalaya): herramientas jira_trabajo_*
// que hablan el modelo común (elementos con tipo y estado comunes, ámbitos por épicas, etiquetas, áreas…) y lo traducen
// a JQL y a la API de Jira. El núcleo de Atalaya no sabe nada de Jira: llama a estas herramientas desde pm_trabajo_*.
// Las que escriben aceptan dryRun y validan antes contra createmeta/editmeta (campos, opciones, obligatorios).
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { JiraClient, JiraIssue, JiraIssueType } from "./jira-client.js";
import { adfToMarkdown } from "./adf-to-markdown.js";
import { markdownToAdf } from "./markdown-to-adf.js";
import { jqlString, PROJECT_KEY_RE } from "./jql.js";

export const CONTRATO = 1;
export const TIPOS = ["epica", "historia", "tarea", "defecto", "subtarea", "otro"] as const;
export const ESTADOS = ["por-hacer", "en-curso", "hecho", "cancelado"] as const;
export const AMBITO_POR = ["todo", "epicas", "etiquetas", "area", "hito", "tablero", "consulta"] as const;
export type TipoComun = (typeof TIPOS)[number];
export type EstadoComun = (typeof ESTADOS)[number];
export type Por = (typeof AMBITO_POR)[number];

export interface Ambito {
  contenedor?: string;
  por: Por;
  valores?: string[];
  consulta?: string;
  excluir?: Array<{ por: Por; valores: string[] }>;
}

export interface Elemento {
  clave: string;
  url: string;
  tipo: TipoComun;
  tipoNativo: string | null;
  titulo: string;
  estado: EstadoComun;
  estadoNativo: string | null;
  responsable: { id: string; nombre: string } | null;
  prioridad: string | null;
  estimacion: number | null;
  iteracion: { id: string; nombre: string } | null;
  padre: { clave: string; titulo: string; tipo: TipoComun } | null;
  etiquetas: string[];
  creado: string | null;
  actualizado: string | null;
  resuelto: string | null;
  descripcion?: string;
  extra?: Record<string, unknown>;
}

const CLAVE_RE = /^[A-Za-z][A-Za-z0-9_]*-\d+$/;
const MAX_POR_DEFECTO = 50;
const MAX_TOPE = 200;
const MAX_ESPEJO = 2000;
const norm = (s: unknown) => String(s ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

export class TrabajoError extends Error {}
const falla = (m: string): never => { throw new TrabajoError(m); };

// ── Tipos y estados comunes ─────────────────────────────────────────────────

type TipoJira = { name?: string; untranslatedName?: string; subtask?: boolean; hierarchyLevel?: number };

/**
 * Tipo común de un tipo de issue de Jira: por jerarquía y subtarea, y si no por el nombre. En un sitio traducido, Jira
 * da además el nombre original de los tipos estándar (`untranslatedName`: «Error» → «Bug»), que manda sobre el traducido.
 */
export function tipoComun(t?: TipoJira | null): TipoComun {
  if (!t) return "otro";
  if (t.subtask || (t.hierarchyLevel ?? 0) < 0) return "subtarea";
  if ((t.hierarchyLevel ?? 0) >= 1) return "epica";
  const porNombre = (s?: string): TipoComun | null => {
    const n = norm(s);
    if (!n) return null;
    if (/\bepic|\bepica/.test(n)) return "epica";
    if (/bug|defect|incidenc|error|fallo/.test(n)) return "defecto";
    if (/stor|histori/.test(n)) return "historia";
    if (/task|tarea/.test(n)) return "tarea";
    return null;
  };
  return porNombre(t.untranslatedName) ?? porNombre(t.name) ?? "otro";
}

/** Nombres «de libro» de cada tipo común: si hay varios tipos nativos del mismo tipo común, se prefiere este. */
const CANONICOS: Record<string, string[]> = {
  epica: ["epic", "epica"],
  historia: ["story", "historia", "user story", "historia de usuario"],
  tarea: ["task", "tarea"],
  defecto: ["bug", "defecto", "error", "incidencia"],
  subtarea: ["subtask", "sub-task", "subtarea", "sub-tarea"],
};

const CANCELADO = /cancel|descart|rechaz|anulad|obsolet|won.?t|desestim|duplicad/;

/** Estado común por la categoría del estado de Jira (y su nombre, para distinguir lo cancelado de lo hecho). */
export function estadoComun(s?: { name?: string; statusCategory?: { key?: string; name?: string } } | null): EstadoComun {
  const key = s?.statusCategory?.key;
  const cat = norm(s?.statusCategory?.name);
  const hecho = key === "done" || (!key && /done|hecho|finaliz|complet|listo/.test(cat));
  if (hecho) return CANCELADO.test(norm(s?.name)) ? "cancelado" : "hecho";
  if (key === "indeterminate" || (!key && /progress|curso|proceso/.test(cat))) return "en-curso";
  return "por-hacer";
}

// ── Ámbito → JQL ────────────────────────────────────────────────────────────

const proyecto = (p?: string) => {
  const k = String(p ?? "").trim().toUpperCase();
  return PROJECT_KEY_RE.test(k) ? k : falla(`Proyecto de Jira no válido: «${p ?? ""}»`);
};
const claveJira = (v: string) => {
  const k = String(v).trim().toUpperCase();
  return CLAVE_RE.test(k) ? k : falla(`«${v}» no es una clave de Jira (PROYECTO-123)`);
};
const CAMPO_LISTA: Record<string, string> = { etiquetas: "labels", area: "component", hito: "fixVersion" };

function clausula(por: Por, valores: string[], filtros: Record<string, string>): string {
  if (!valores?.length) falla(`El ámbito por ${por} necesita valores`);
  if (por === "epicas") return `parentEpic in (${valores.map(claveJira).join(", ")})`;
  if (CAMPO_LISTA[por]) return `${CAMPO_LISTA[por]} in (${valores.map(jqlString).join(", ")})`;
  if (por === "tablero") {
    const ids = valores.map((v) => filtros[v] ?? falla(`No se ha resuelto el tablero «${v}»`));
    return ids.length === 1 ? `filter = ${ids[0]}` : `(${ids.map((f) => `filter = ${f}`).join(" OR ")})`;
  }
  return falla(`Jira no sabe acotar por «${por}»`);
}

/** Lo contrario de una cláusula. Las listas (etiquetas, áreas, hitos) incluyen lo que no tiene ninguna. */
function negacion(por: Por, valores: string[], filtros: Record<string, string>): string {
  const campo = CAMPO_LISTA[por];
  if (campo) return `(${campo} is EMPTY OR ${campo} not in (${valores.map(jqlString).join(", ")}))`;
  return `NOT ${clausula(por, valores, filtros)}`;
}

/**
 * JQL de un ámbito (sin ORDER BY). `filtros`: id del filtro de cada tablero que aparezca (ver resolverTableros).
 * - todo: el proyecto; epicas: parentEpic (la épica, sus hijos y las subtareas de estos); etiquetas: labels;
 *   area: component; hito: fixVersion; tablero: el filtro del tablero; consulta: la JQL tal cual (sin su ORDER BY).
 * - excluir: lo de sus hijos, para el «sin clasificar» de un grupo.
 */
export function jqlDeAmbito(a: Ambito, filtros: Record<string, string> = {}): string {
  if (!a || !AMBITO_POR.includes(a.por)) falla(`Ámbito no válido: por debe ser ${AMBITO_POR.join(", ")}`);
  const partes: string[] = [];
  if (a.por === "consulta") {
    const q = String(a.consulta ?? "").trim().replace(/\s+ORDER\s+BY\s+[\s\S]*$/i, "");
    if (!q) falla("El ámbito por consulta necesita la JQL");
    partes.push(`(${q})`);
  } else {
    partes.push(`project = ${proyecto(a.contenedor)}`);
    if (a.por !== "todo") partes.push(clausula(a.por, a.valores ?? [], filtros));
  }
  for (const ex of a.excluir ?? []) if (ex?.valores?.length) partes.push(negacion(ex.por, ex.valores, filtros));
  return partes.join(" AND ");
}

/** Filtros de búsqueda en JQL. `tiposIds`: ids de los tipos nativos del tipo común pedido (si se conocen). */
export function jqlDeFiltros(f: { texto?: string; estado?: string; tipo?: string; tiposIds?: string[] }): string[] {
  const out: string[] = [];
  if (f.texto?.trim()) out.push(`text ~ ${jqlString(f.texto.trim())}`);
  const estado: Record<string, string> = {
    "por-hacer": `statusCategory = "To Do"`,
    "en-curso": `statusCategory = "In Progress"`,
    hecho: "statusCategory = Done",
    cancelado: "statusCategory = Done",
    abiertos: "statusCategory != Done",
  };
  if (f.estado) out.push(estado[f.estado] ?? falla(`Estado no válido: ${f.estado} (${Object.keys(estado).join(", ")})`));
  if (f.tipo) {
    if (f.tiposIds?.length) out.push(`issuetype in (${f.tiposIds.join(", ")})`);
    else if (f.tipo === "subtarea") out.push("issuetype in subTaskIssueTypes()");
    else if (!(TIPOS as readonly string[]).includes(f.tipo)) out.push(`issuetype = ${jqlString(f.tipo)}`);
    else out.push("issuetype in standardIssueTypes()");
  }
  return out;
}

// ── Elementos ───────────────────────────────────────────────────────────────

function iteracionDe(v: unknown): Elemento["iteracion"] {
  if (!Array.isArray(v) || !v.length) return null;
  const sprints = v as Array<{ id?: number | string; name?: string; state?: string }>;
  const s = sprints.find((x) => x.state === "active") ?? sprints.find((x) => x.state === "future") ?? sprints[sprints.length - 1];
  return s ? { id: String(s.id ?? ""), nombre: String(s.name ?? "") } : null;
}

/** Fecha de Jira en ISO 8601: Jira da la zona sin dos puntos («2026-11-03T10:15:30.123+0100»). */
export const fechaIso = (v: unknown): string | null => (typeof v === "string" && v ? v.replace(/([+-]\d{2})(\d{2})$/, "$1:$2") : null);

/** Una issue de Jira en el modelo común. */
export function elementoDe(issue: JiraIssue, ctx: { url: (k: string) => string; puntos?: string | string[]; sprint?: string }): Elemento {
  const f = issue.fields as Record<string, any>;
  // El primer campo de story points que tenga valor (un sitio puede tener varios)
  const puntos = [ctx.puntos ?? []].flat().map((k) => f[k]).find((v) => typeof v === "number");
  return {
    clave: issue.key,
    url: ctx.url(issue.key),
    tipo: tipoComun(f.issuetype),
    tipoNativo: f.issuetype?.name ?? null,
    titulo: f.summary ?? "",
    estado: estadoComun(f.status),
    estadoNativo: f.status?.name ?? null,
    responsable: f.assignee ? { id: String(f.assignee.accountId ?? ""), nombre: String(f.assignee.displayName ?? "") } : null,
    prioridad: f.priority?.name ?? null,
    estimacion: typeof puntos === "number" ? puntos : null,
    iteracion: ctx.sprint ? iteracionDe(f[ctx.sprint]) : null,
    padre: f.parent ? { clave: f.parent.key, titulo: f.parent.fields?.summary ?? "", tipo: tipoComun(f.parent.fields?.issuetype) } : null,
    etiquetas: Array.isArray(f.labels) ? f.labels : [],
    creado: fechaIso(f.created),
    actualizado: fechaIso(f.updated),
    resuelto: fechaIso(f.resolutiondate),
  };
}

// ── Validación contra createmeta / editmeta ─────────────────────────────────

type Opcion = { id?: string; name?: string; value?: string; disabled?: boolean };
type MetaCampo = { name: string; required?: boolean; hasDefaultValue?: boolean; allowedValues?: Opcion[] };
const SIEMPRE = new Set(["project", "issuetype", "summary", "reporter"]);

/**
 * Errores de unos campos nativos frente a lo que Jira deja enviar: claves que no están en la pantalla y opciones que no
 * existen o están deshabilitadas (Jira las sigue devolviendo con `disabled: true`, pero las rechaza al guardar).
 */
export function erroresDeCampos(campos: Record<string, unknown>, meta: Map<string, MetaCampo>, donde: string): string[] {
  const e: string[] = [];
  for (const [k, v] of Object.entries(campos)) {
    if (SIEMPRE.has(k)) continue;
    const m = meta.get(k);
    if (!m) { e.push(`${k} no se puede enviar ${donde}`); continue; }
    if (!m.allowedValues?.length || v === null || v === undefined) continue;
    const encaja = (x: any) => (o: Opcion) => (x.id !== undefined && String(x.id) === o.id) || (x.value !== undefined && x.value === o.value) || (x.name !== undefined && x.name === o.name);
    const activas = m.allowedValues.filter((o) => !o.disabled);
    for (const x of Array.isArray(v) ? v : [v]) {
      if (typeof x === "object" && x !== null && activas.some(encaja(x))) continue;
      const deshabilitada = typeof x === "object" && x !== null ? m.allowedValues.find((o) => o.disabled && encaja(x)(o)) : undefined;
      e.push(deshabilitada
        ? `${m.name} (${k}): «${deshabilitada.value ?? deshabilitada.name}» (${deshabilitada.id}) está deshabilitada en Jira`
        : `${m.name} (${k}): ${JSON.stringify(x)} no es una opción válida. Opciones: ${activas.slice(0, 40).map((o) => `${o.id} ${o.value ?? o.name}`).join(" | ")}`);
    }
  }
  return e;
}

/** Campos que pide una transición y no tienen valor por defecto (p. ej. «Resolución» al finalizar). */
export const camposExigidos = (t: { fields?: Record<string, { required?: boolean; name?: string; hasDefaultValue?: boolean }> }): string[] =>
  Object.entries(t.fields ?? {}).filter(([, f]) => f?.required && !f.hasDefaultValue).map(([k, f]) => f.name ?? k);

/**
 * Mensaje legible de un error de Jira. El cliente lanza «Jira API error: 400 Bad Request - <url>\n<cuerpo JSON>»; del
 * cuerpo se sacan errorMessages y errors (por campo, con su nombre si se conoce).
 */
export function mensajeError(e: unknown, nombres: Record<string, string> = {}): string {
  const msg = String((e as Error)?.message ?? e);
  const m = /^Jira API error: (\d{3})[^\n]*\n([\s\S]*)$/.exec(msg);
  if (!m) return msg;
  let cuerpo: { errorMessages?: string[]; errors?: Record<string, string> } | null = null;
  try { cuerpo = JSON.parse(m[2]); } catch { /* cuerpo no JSON */ }
  const partes = [...(cuerpo?.errorMessages ?? []), ...Object.entries(cuerpo?.errors ?? {}).map(([k, v]) => `${nombres[k] ? `${nombres[k]} (${k})` : k}: ${v}`)];
  return `Jira ha rechazado la petición (${m[1]}): ${partes.join(" · ") || m[2].slice(0, 300) || "sin detalle"}`;
}

const opcionPrioridad = (meta: Map<string, MetaCampo>, p: string, donde: string) => {
  const m = meta.get("priority") ?? falla(`La prioridad no se puede indicar ${donde}`);
  if (!m.allowedValues?.length) return { name: p };
  const o = m.allowedValues.find((x) => x.id === p || norm(x.name) === norm(p)) ?? m.allowedValues.filter((x) => norm(x.name).includes(norm(p)));
  if (Array.isArray(o)) {
    if (o.length !== 1) falla(`Prioridad «${p}» ${o.length ? "ambigua" : "no válida"}. Prioridades: ${m.allowedValues.map((x) => x.name).join(", ")}`);
    return { id: o[0].id };
  }
  return { id: o.id };
};

// ── Herramientas ────────────────────────────────────────────────────────────

type Jira = JiraClient;

export function trabajo(jira: Jira) {
  const url = (k: string) => jira.browseUrl(k);
  // Campos de story points: el configurado y los numéricos que se llaman así en el sitio (su id cambia de un Jira a otro)
  let puntosCache: string[] | undefined;
  const puntos = async (): Promise<string[]> => {
    if (!puntosCache) {
      const configurado: string = (jira as any).storyPointsFieldId || "customfield_10016";
      let porNombre: string[] = [];
      try {
        porNombre = (await jira.getFields()).filter((f) => f.schema?.type === "number" && /^(story ?points?( estimate)?|puntos( de)? historia)$/.test(norm(f.name))).map((f) => f.id);
      } catch { /* sin lista de campos: solo el configurado */ }
      puntosCache = [...new Set([configurado, ...porNombre])];
    }
    return puntosCache;
  };
  let sprintCache: string | null | undefined;
  const campoSprint = async (): Promise<string | null> => {
    if (sprintCache === undefined) {
      try { sprintCache = (await jira.getFields()).find((f) => f.schema?.custom === "com.pyxis.greenhopper.jira:gh-sprint")?.id ?? null; } catch { sprintCache = null; }
    }
    return sprintCache;
  };
  const tiposCache = new Map<string, JiraIssueType[]>();
  const tiposDe = async (p: string) => {
    if (!tiposCache.has(p)) tiposCache.set(p, await jira.getIssueTypes(p));
    return tiposCache.get(p)!;
  };
  const ctx = async () => ({ url, puntos: await puntos(), sprint: (await campoSprint()) ?? undefined });
  const camposLista = async () => ["summary", "status", "priority", "issuetype", "assignee", "labels", "created", "updated", "resolutiondate", "parent", ...(await puntos()), ...((await campoSprint()) ? [(await campoSprint())!] : [])];

  /** Tipo nativo para crear: por id o nombre nativo, o el tipo común (prefiriendo el nombre «de libro»). */
  async function tipoNativo(p: string, tipo: string): Promise<JiraIssueType> {
    const tipos = await tiposDe(p);
    const exacto = tipos.find((t) => t.id === tipo || norm(t.name) === norm(tipo));
    if (exacto) return exacto;
    if (!(TIPOS as readonly string[]).includes(tipo)) falla(`El proyecto ${p} no tiene el tipo «${tipo}». Tipos: ${tipos.map((t) => t.name).join(", ")}`);
    const candidatos = tipos.filter((t) => tipoComun(t) === tipo);
    const canon = candidatos.filter((t) => CANONICOS[tipo]?.includes(norm(t.name)) || CANONICOS[tipo]?.includes(norm(t.untranslatedName)));
    if (canon.length === 1) return canon[0];
    if (candidatos.length === 1) return candidatos[0];
    return falla(candidatos.length ? `En ${p} hay varios tipos de ${tipo}: ${candidatos.map((t) => t.name).join(", ")}. Indica cuál.` : `El proyecto ${p} no tiene ningún tipo de ${tipo}. Tipos: ${tipos.map((t) => t.name).join(", ")}`);
  }

  /** Id del filtro de cada tablero (por id o nombre) que use un ámbito. */
  async function resolverTableros(a: Ambito): Promise<Record<string, string>> {
    const valores = [...(a.por === "tablero" ? a.valores ?? [] : []), ...(a.excluir ?? []).filter((x) => x.por === "tablero").flatMap((x) => x.valores)];
    const out: Record<string, string> = {};
    if (!valores.length) return out;
    const tableros = await jira.getBoards(undefined, a.contenedor ? proyecto(a.contenedor) : undefined);
    for (const v of valores) {
      const b = tableros.find((t) => String(t.id) === String(v).trim()) ?? tableros.find((t) => norm(t.name) === norm(v));
      if (!b) falla(`No hay ningún tablero «${v}»${a.contenedor ? ` en ${a.contenedor}` : ""}. Tableros: ${tableros.map((t) => `${t.name} (${t.id})`).join(", ")}`);
      const conf = (await jira.getBoardConfiguration(b!.id)) as { filter?: { id?: string | number } };
      out[v] = String(conf.filter?.id ?? falla(`El tablero ${b!.name} no tiene filtro`));
    }
    return out;
  }

  return {
    async sesion() {
      const base = (jira as any).jiraBaseUrl ?? null;
      let valida = false;
      try {
        valida = await jira.isSessionValid();
      } catch (e) {
        // No es que la sesión haya caducado: no se llega a Jira (red, VPN, caída)
        return { valida: false, sinConexion: true, url: base, mensaje: `No se puede conectar con Jira: ${(e as Error).message.split("\n")[0]}` };
      }
      return { valida, url: base, mensaje: valida ? "Sesión de Jira válida" : "No hay sesión de Jira: inicia sesión con jira_login (se abre el navegador con el SSO) y vuelve a intentarlo." };
    },

    async contenedores() {
      const ps = await jira.getProjects();
      return { contenedores: ps.map((p) => ({ clave: p.key, nombre: p.name })) };
    },

    /**
     * Valores para acotar un proyecto (épicas, etiquetas, áreas, hitos, tableros), del espacio indicado o de todos, y
     * filtrados por `texto`. `valor` es lo que se guarda; `nombre`, lo que se enseña.
     */
    async valores(i: { por: string; contenedor?: string; texto?: string }) {
      const p = i.contenedor?.trim() ? proyecto(i.contenedor) : null;
      const texto = String(i.texto ?? "").trim();
      const q = norm(texto);
      type V = { valor: string; nombre: string; contenedor?: string };
      const filtrar = (vs: V[]) => {
        const unicos = [...new Map(vs.map((v) => [v.valor, v])).values()];
        const hay = unicos.filter((v) => !q || norm(`${v.valor} ${v.nombre}`).includes(q));
        return { valores: hay.slice(0, 100), hayMas: hay.length > 100 };
      };
      if (i.por === "epicas") {
        const partes = [...(p ? [`project = ${p}`] : []), "issuetype = Epic"];
        if (texto) {
          if (CLAVE_RE.test(texto)) partes.push(`key = ${texto.toUpperCase()}`);
          else partes.push(`summary ~ ${jqlString(texto.replace(/[*"\\]/g, " ").trim() + "*")}`);
        }
        const issues = await jira.searchIssues(`${partes.join(" AND ")} ORDER BY updated DESC`, 100, ["summary"]);
        return { valores: issues.map((x) => ({ valor: x.key, nombre: x.fields.summary ?? "", contenedor: x.key.split("-")[0] })), hayMas: issues.length >= 100 };
      }
      if (i.por === "etiquetas") {
        if (!p) return filtrar((await jira.getLabels()).map((l) => ({ valor: l, nombre: l })));
        // Jira no lista las etiquetas de un proyecto: se sacan de sus issues más recientes
        const issues = await jira.searchIssues(`project = ${p} AND labels is not EMPTY ORDER BY updated DESC`, 1000, ["labels"]);
        return filtrar(issues.flatMap((x) => x.fields.labels ?? []).sort().map((l) => ({ valor: l, nombre: l })));
      }
      if (i.por === "area") return filtrar((p ? await jira.getProjectComponents(p) : await jira.findComponents(texto)).map((x) => ({ valor: x.name, nombre: x.name })));
      if (i.por === "hito") {
        if (!p) return { valores: [], hayMas: false, aviso: "Elige antes el espacio: las versiones son de cada proyecto de Jira" };
        const vs = (await jira.getProjectVersions(p)).filter((v) => !v.archived);
        return filtrar(vs.reverse().map((v) => ({ valor: v.name, nombre: v.released ? `${v.name} (publicada)` : v.name })));
      }
      if (i.por === "tablero") {
        const bs = await jira.getBoards(texto || undefined, p ?? undefined);
        const repetido = (n: string) => bs.filter((b) => b.name === n).length > 1;
        return { valores: bs.slice(0, 100).map((b) => ({ valor: repetido(b.name) ? String(b.id) : b.name, nombre: `${b.name} (${b.type})` })), hayMas: bs.length > 100 };
      }
      return falla(`No hay lista de valores para «${i.por}»`);
    },

    async buscar(i: { ambito: Ambito; texto?: string; estado?: string; tipo?: string; max?: number; completo?: boolean; desdeMinutos?: number }) {
      const a = i.ambito ?? falla("Falta el ámbito");
      // completo (espejo): hasta 2000 elementos y con su descripción
      const max = Math.min(i.completo ? MAX_ESPEJO : MAX_TOPE, Math.max(1, Number(i.max) || MAX_POR_DEFECTO));
      let tiposIds: string[] | undefined;
      if (i.tipo && (TIPOS as readonly string[]).includes(i.tipo) && a.contenedor && a.por !== "consulta") {
        tiposIds = (await tiposDe(proyecto(a.contenedor))).filter((t) => tipoComun(t) === i.tipo).map((t) => t.id);
        if (!tiposIds.length) return { elementos: [], total: 0, truncado: false, consultaNativa: null, aviso: `${a.contenedor} no tiene tipos de ${i.tipo}` };
      }
      // desdeMinutos (espejo incremental): solo lo cambiado en ese tiempo; relativo, así no depende de zonas horarias
      const desde = i.desdeMinutos ? [`updated >= "-${Math.ceil(i.desdeMinutos)}m"`] : [];
      const jql = [jqlDeAmbito(a, await resolverTableros(a)), ...jqlDeFiltros({ texto: i.texto, estado: i.estado, tipo: i.tipo, tiposIds }), ...desde].join(" AND ") + " ORDER BY updated DESC";
      const issues = await jira.searchIssues(jql, max, [...(await camposLista()), ...(i.completo ? ["description"] : [])]);
      const c = await ctx();
      let elementos = issues.map((x) => ({ ...elementoDe(x, c), ...(i.completo ? { descripcion: adfToMarkdown(x.fields.description).markdown } : {}) }));
      if (i.estado === "hecho" || i.estado === "cancelado") elementos = elementos.filter((e) => e.estado === i.estado);
      if (i.tipo && (TIPOS as readonly string[]).includes(i.tipo) && !tiposIds) elementos = elementos.filter((e) => e.tipo === i.tipo);
      return { elementos, total: elementos.length, truncado: issues.length >= max, consultaNativa: jql, ...(i.desdeMinutos ? { incremental: true } : {}) };
    },

    async detalle(i: { clave: string; comentarios?: boolean }) {
      const issue = await jira.getIssue(i.clave);
      const elemento = elementoDe(issue, await ctx());
      elemento.descripcion = adfToMarkdown(issue.fields.description).markdown;
      const funcionales = typeof (jira as any).getFunctionalFields === "function" ? (jira as any).getFunctionalFields(issue) as Array<{ name: string; text: string }> : [];
      if (funcionales.length) elemento.extra = Object.fromEntries(funcionales.map((f) => [f.name, f.text]));
      const comentarios = i.comentarios === false ? [] : (await jira.getIssueComments(i.clave)).map((x) => ({ autor: x.author?.displayName ?? null, fecha: fechaIso(x.created), texto: String(x.body ?? "").trim() }));
      const c = await ctx();
      const hijos = (await jira.searchIssues(`parent = ${issue.key} ORDER BY key ASC`, 200, await camposLista())).map((x) => elementoDe(x, c));
      return { elemento, comentarios, hijos };
    },

    async crear(i: { contenedor: string; tipo: string; titulo: string; descripcion?: string; padre?: string; etiquetas?: string[]; prioridad?: string; responsable?: string; campos?: Record<string, unknown>; dryRun?: boolean }) {
      const p = proyecto(i.contenedor);
      if (!String(i.titulo ?? "").trim()) falla("El título es obligatorio");
      const t = await tipoNativo(p, String(i.tipo ?? ""));
      const cm = await jira.getCreateMeta(p, t.id);
      const meta = new Map<string, MetaCampo>(cm.fields.map((f) => [f.fieldId, f]));
      const donde = `al crear ${t.name} en ${p}`;
      const fields: Record<string, unknown> = { ...(i.campos ?? {}), project: { key: p }, issuetype: { id: t.id }, summary: String(i.titulo).trim() };
      if (i.descripcion) fields.description = markdownToAdf(i.descripcion);
      if (i.padre) fields.parent = { key: claveJira(i.padre) };
      if (i.etiquetas?.length) fields.labels = i.etiquetas;
      if (i.prioridad) fields.priority = opcionPrioridad(meta, i.prioridad, donde);
      if (i.responsable) fields.assignee = { accountId: await cuenta(i.responsable) };
      const errores = erroresDeCampos(fields, meta, donde);
      const faltan = cm.fields.filter((f) => f.required && !f.hasDefaultValue && !(f.fieldId in fields) && !SIEMPRE.has(f.fieldId));
      // En una subtarea, el padre lo exige Jira: se dice en claro en vez de «Principal (parent)»
      if (faltan.some((f) => f.fieldId === "parent")) errores.push(`Falta el padre: ${t.subtask ? "una subtarea" : `un elemento de tipo ${t.name}`} tiene que colgar de otro (indica «padre» con su clave)`);
      const otras = faltan.filter((f) => f.fieldId !== "parent");
      if (otras.length) errores.push(`Faltan campos obligatorios ${donde}: ${otras.map((f) => `${f.name} (${f.fieldId})`).join(", ")}`);
      if (errores.length) falla(`No se ha enviado nada. ${errores.join(" · ")}`);
      const nombres = Object.fromEntries(Object.keys(fields).filter((k) => meta.has(k)).map((k) => [k, meta.get(k)!.name]));
      if (i.dryRun) return { simulacion: true, tipoNativo: t.name, envio: { ...fields, ...(i.descripcion ? { description: i.descripcion } : {}) }, nombres };
      try {
        const r = await jira.createIssue(fields);
        return { clave: r.key, url: r.url || url(r.key), tipoNativo: t.name };
      } catch (e) {
        throw new TrabajoError(mensajeError(e, Object.fromEntries(cm.fields.map((f) => [f.fieldId, f.name]))));
      }
    },

    async actualizar(i: { clave: string; titulo?: string; descripcion?: string; etiquetas?: string[]; prioridad?: string; campos?: Record<string, unknown>; dryRun?: boolean }) {
      const em = await jira.getEditMeta(i.clave);
      const meta = new Map<string, MetaCampo>(Object.entries(em.fields));
      const donde = `al editar ${i.clave}`;
      const fields: Record<string, unknown> = { ...(i.campos ?? {}) };
      if (i.titulo !== undefined) fields.summary = String(i.titulo).trim();
      if (i.descripcion !== undefined) fields.description = markdownToAdf(i.descripcion);
      if (i.etiquetas !== undefined) fields.labels = i.etiquetas;
      if (i.prioridad) fields.priority = opcionPrioridad(meta, i.prioridad, donde);
      if (!Object.keys(fields).length) falla("No hay nada que cambiar");
      const errores = erroresDeCampos(fields, meta, donde);
      if (errores.length) falla(`No se ha enviado nada. ${errores.join(" · ")}`);
      const cambiados = Object.keys(fields).map((k) => meta.get(k)?.name ?? k);
      if (i.dryRun) return { simulacion: true, clave: i.clave, envio: { ...fields, ...(i.descripcion !== undefined ? { description: i.descripcion } : {}) }, cambiados };
      try {
        await jira.updateIssue(i.clave, fields);
      } catch (e) {
        throw new TrabajoError(mensajeError(e, Object.fromEntries([...meta].map(([k, m]) => [k, m.name]))));
      }
      return { clave: i.clave, url: url(i.clave), cambiados };
    },

    async comentar(i: { clave: string; texto: string }) {
      if (!String(i.texto ?? "").trim()) falla("El comentario está vacío");
      const r = await jira.addComment(i.clave, i.texto);
      return { id: r.id, fecha: fechaIso(r.created), url: url(i.clave) };
    },

    async estados(i: { clave: string }) {
      if (!CLAVE_RE.test(i.clave)) falla(`Clave no válida: ${i.clave}`);
      const [actual] = await jira.searchIssues(`key = ${i.clave.toUpperCase()}`, 1, ["status"]);
      if (!actual) falla(`No existe ${i.clave} (o no tienes acceso)`);
      const ts = await jira.getIssueTransitions(i.clave);
      return {
        clave: i.clave, estadoNativo: actual.fields.status?.name ?? null, estado: estadoComun(actual.fields.status as any),
        transiciones: ts.map((t) => {
          const requiere = camposExigidos(t);
          return { id: t.id, nombre: t.name, destino: t.to?.name ?? null, estadoDestino: (t.to as any)?.statusCategory ? estadoComun(t.to as any) : null, ...(requiere.length ? { requiere } : {}) };
        }),
      };
    },

    async cambiar_estado(i: { clave: string; transicion: string }) {
      // Una transición con pantalla que pide campos (p. ej. Resolución) fallaría en Jira: se avisa antes, sin tocar nada
      const ref = norm(i.transicion);
      const ts = await jira.getIssueTransitions(i.clave);
      const t = ts.find((x) => x.id === String(i.transicion)) ?? ts.find((x) => norm(x.name) === ref || norm(x.to?.name) === ref);
      const requiere = t ? camposExigidos(t) : [];
      if (requiere.length) falla(`La transición «${t!.name}» de ${i.clave} pide ${requiere.join(", ")}: hazla en Jira o con jira_transition_issue indicando esos campos. No se ha cambiado nada.`);
      const r = await jira.transitionIssue(i.clave, String(i.transicion));
      const [actual] = await jira.searchIssues(`key = ${i.clave.toUpperCase()}`, 1, ["status"]);
      const st = (actual?.fields.status ?? { name: r.status }) as any;
      return { clave: i.clave, transicion: r.transition, estadoNativo: st.name ?? r.status, estado: estadoComun(st) };
    },

    async iteraciones(i: { contenedor: string; tablero?: string }) {
      const p = proyecto(i.contenedor);
      let tableros = await jira.getBoards(undefined, p);
      if (i.tablero) {
        const b = tableros.find((t) => String(t.id) === String(i.tablero).trim()) ?? tableros.find((t) => norm(t.name) === norm(i.tablero));
        if (!b) falla(`No hay ningún tablero «${i.tablero}» en ${p}. Tableros: ${tableros.map((t) => `${t.name} (${t.id})`).join(", ")}`);
        tableros = [b!];
      } else tableros = tableros.filter((t) => t.type === "scrum");
      const ESTADO: Record<string, string> = { active: "activa", future: "futura", closed: "cerrada" };
      const vistas = new Map<string, { id: string; nombre: string; estado: string; inicio: string | null; fin: string | null; tablero: string }>();
      for (const b of tableros) {
        for (const st of ["active", "future", "closed"] as const) {
          let sprints: Awaited<ReturnType<Jira["getBoardSprints"]>> = [];
          try { sprints = await jira.getBoardSprints(b.id, st); } catch { break; } // tablero sin sprints (kanban)
          for (const s of st === "closed" ? sprints.slice(-5) : sprints) {
            if (!vistas.has(String(s.id))) vistas.set(String(s.id), { id: String(s.id), nombre: s.name, estado: ESTADO[s.state] ?? s.state, inicio: fechaIso(s.startDate), fin: fechaIso(s.endDate), tablero: b.name });
          }
        }
      }
      const orden: Record<string, number> = { activa: 0, futura: 1, cerrada: 2 };
      const iteraciones = [...vistas.values()].sort((a, b) => (orden[a.estado] ?? 3) - (orden[b.estado] ?? 3) || String(b.inicio ?? "").localeCompare(String(a.inicio ?? "")));
      return { contenedor: p, tableros: tableros.map((t) => ({ id: String(t.id), nombre: t.name, tipo: t.type })), iteraciones };
    },

    async metadatos(i: { contenedor: string; tipo?: string }) {
      const p = proyecto(i.contenedor);
      const todos = await tiposDe(p);
      const elegidos = i.tipo ? [await tipoNativo(p, i.tipo)] : todos;
      const campos = new Map<string, { id: string; nombre: string; tipo: string | null; escritura: string; obligatorio: boolean; enTipos: Record<string, string>; opciones: Array<{ id: string; valor: string }> }>();
      let prioridades: Array<{ id: string; valor: string }> = [];
      for (const t of elegidos) {
        const cm = await jira.getCreateMeta(p, t.name);
        for (const f of cm.fields) {
          if (f.fieldId === "priority" && f.allowedValues?.length && !prioridades.length) prioridades = f.allowedValues.map((o) => ({ id: String(o.id ?? ""), valor: String(o.name ?? o.value ?? "") }));
          if (!f.fieldId.startsWith("customfield_")) continue;
          const c = campos.get(f.fieldId) ?? {
            id: f.fieldId, nombre: f.name, tipo: f.schema?.custom?.split(":").pop() ?? f.schema?.type ?? null,
            escritura: f.allowedValues?.length ? "opcion-id" : "valor", obligatorio: false, enTipos: {},
            opciones: (f.allowedValues ?? []).filter((o) => !o.disabled).map((o) => ({ id: String(o.id ?? ""), valor: String(o.value ?? o.name ?? "") })),
          };
          c.enTipos[t.name] = f.required ? "obligatorio" : "opcional";
          c.obligatorio ||= f.required;
          campos.set(f.fieldId, c);
        }
      }
      return {
        contenedor: p,
        tipos: todos.map((t) => ({ id: t.id, nombre: t.name, comun: tipoComun(t), subtarea: t.subtask })),
        prioridades,
        campos: [...campos.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, "es")),
      };
    },
  };

  /** accountId de un responsable: el id tal cual o el único usuario que encaja con el nombre o correo. */
  async function cuenta(q: string): Promise<string> {
    const v = String(q).trim();
    if (/^[0-9a-f]{24}$|^\d+:[0-9a-f-]{20,}$/i.test(v)) return v;
    const us = await jira.searchUsers(v, 10);
    if (us.length === 1) return us[0].accountId;
    return falla(us.length ? `«${v}» encaja con varias personas: ${us.map((u) => u.displayName).join(", ")}. Indica cuál.` : `No hay nadie en Jira que encaje con «${v}»`);
  }
}

// ── Registro de las herramientas MCP ────────────────────────────────────────

const texto = (v: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(v, null, 2) }] });
const fallo = (e: unknown) => ({ content: [{ type: "text" as const, text: mensajeError(e) }], isError: true });
const ambitoS = z.object({
  contenedor: z.string().optional(),
  por: z.enum(AMBITO_POR),
  valores: z.array(z.string()).optional(),
  consulta: z.string().optional(),
  excluir: z.array(z.object({ por: z.enum(AMBITO_POR), valores: z.array(z.string()) })).optional(),
});
const claveS = z.string().regex(CLAVE_RE, "Formato PROYECTO-123");
const camposS = z.record(z.string(), z.unknown());
const PREFIJO = "jira_trabajo_";
const INFO = "Contrato de gestión v1 de Atalaya (modelo común). La usa Atalaya desde pm_trabajo_*.";

export function registerTrabajoTools(server: McpServer, jira: Jira) {
  const t = trabajo(jira);
  const reg = (accion: keyof ReturnType<typeof trabajo>, titulo: string, inputSchema: Record<string, z.ZodTypeAny>, escribe = false) =>
    server.registerTool(
      `${PREFIJO}${accion}`,
      {
        title: titulo,
        description: `${titulo}. ${INFO}${escribe ? " Modifica Jira salvo con dryRun: exige confirmación del usuario." : ""}`,
        inputSchema,
        annotations: { readOnlyHint: !escribe, openWorldHint: true },
      },
      async (args: any) => {
        try { return texto(await (t[accion] as (a: unknown) => Promise<unknown>)(args)); } catch (e) { return fallo(e); }
      }
    );
  reg("sesion", "Estado de la sesión con Jira", {});
  reg("contenedores", "Proyectos de Jira que ve el usuario", {});
  reg("valores", "Épicas, etiquetas, componentes, versiones o tableros para acotar un proyecto", { por: z.enum(AMBITO_POR), contenedor: z.string().optional(), texto: z.string().optional() });
  reg("buscar", "Buscar elementos de un ámbito", {
    ambito: ambitoS, texto: z.string().optional(), estado: z.enum([...ESTADOS, "abiertos"]).optional(),
    tipo: z.string().optional(), max: z.number().int().min(1).max(MAX_ESPEJO).optional(), completo: z.boolean().optional(),
    desdeMinutos: z.number().int().min(1).optional(),
  });
  reg("detalle", "Detalle de un elemento", { clave: claveS, comentarios: z.boolean().optional() });
  reg("crear", "Crear un elemento", {
    contenedor: z.string(), tipo: z.string(), titulo: z.string(), descripcion: z.string().optional(), padre: claveS.optional(),
    etiquetas: z.array(z.string()).optional(), prioridad: z.string().optional(), responsable: z.string().optional(), campos: camposS.optional(), dryRun: z.boolean().optional(),
  }, true);
  reg("actualizar", "Actualizar un elemento", {
    clave: claveS, titulo: z.string().optional(), descripcion: z.string().optional(), etiquetas: z.array(z.string()).optional(),
    prioridad: z.string().optional(), campos: camposS.optional(), dryRun: z.boolean().optional(),
  }, true);
  reg("comentar", "Comentar un elemento", { clave: claveS, texto: z.string() }, true);
  reg("estados", "Estado y transiciones de un elemento", { clave: claveS });
  reg("cambiar_estado", "Cambiar el estado de un elemento", { clave: claveS, transicion: z.string() }, true);
  reg("iteraciones", "Sprints de un proyecto", { contenedor: z.string(), tablero: z.string().optional() });
  reg("metadatos", "Tipos, prioridades y campos personalizados de un proyecto", { contenedor: z.string(), tipo: z.string().optional() });
}
