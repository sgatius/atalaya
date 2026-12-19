// Cartera de Atalaya: árbol de nodos (grupos y proyectos) en cartera/**/_nodo.json (SPEC §5).
// - La carpeta de un nodo puede contener carpetas hijas con su propio _nodo.json (solo si el nodo es un grupo).
// - Cada nodo tiene un id estable (independiente del nombre y de la carpeta): las referencias usan el id.
// - Los grupos transmiten a sus hijos los campos heredables (HEREDABLES); un hijo puede sobrescribirlos.
// - El trabajo de un nodo está en un sistema de gestión cualquiera (Jira, Azure DevOps, GitLab…), SPEC §14.4:
//   `trabajo: { conexion, contenedor, por, valores, consulta }`. El grupo transmite conexión y contenedor; cada
//   proyecto se acota con `por` (épicas, etiquetas, área, hito, tablero, consulta) y `valores`. El núcleo no sabe
//   traducir eso a ningún lenguaje (JQL, WIQL…): lo hace el plugin adaptador de cada sistema (docs/contrato-gestion.md).
// - Compatibilidad: el antiguo campo `jira` ({proyecto, epicas, jql, tablero}) se lee como `trabajo` y se reescribe
//   solo cuando el PM edita el nodo.
import fs from "node:fs";
import path from "node:path";
import { ROOT, pmDir } from "./root.mjs";
import * as conexiones from "./conexiones.mjs";
import { escribirAtomico, renombrar } from "./ficheros.mjs";
import { AMBITO_POR } from "./gestion.mjs";

export const NODO = "_nodo.json";
export const TIPOS = ["grupo", "proyecto"];
export const ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
/** Campos que un grupo transmite a sus hijos (un hijo puede sobrescribirlos). */
export const HEREDABLES = ["cliente", "contactos", "rituales", "plantillas", "umbrales", "sharepoint", "tarifas"];
/** Dentro de `trabajo` solo se hereda la conexión: cada proyecto tiene su espacio (contenedor) y cómo se acota. Un grupo
 * no tiene trabajo propio: es la suma de sus proyectos. */
export const TRABAJO_HEREDABLES = ["conexion"];
export const POR_NOMBRE = { todo: "Todo", epicas: "Épicas", etiquetas: "Etiquetas", area: "Áreas / componentes", hito: "Hitos / versiones", tablero: "Tablero", consulta: "Consulta" };

/** El antiguo `jira` como `trabajo` (sin conexión: se usará la única conexión de Jira). */
export function trabajoDeJira(j = {}) {
  const t = {};
  if (j.conexion) t.conexion = j.conexion;
  if (j.proyecto) t.contenedor = j.proyecto;
  if (j.jql) { t.por = "consulta"; t.consulta = j.jql; }
  else if (j.epicas?.length) { t.por = "epicas"; t.valores = j.epicas; }
  else if (j.tablero) { t.por = "tablero"; t.valores = [String(j.tablero)]; }
  return t;
}

export const carteraDir = (root = ROOT) => path.join(root, "cartera");
const readJson = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/**
 * Lee el árbol completo. Devuelve { nodos: Map<id, nodo>, raiz: id[], errores: string[] }.
 * Cada nodo lleva además: ruta (relativa a cartera/), padre (id|null), hijos (id[]).
 */
export function cargar(root = ROOT) {
  const base = carteraDir(root);
  const nodos = new Map();
  const raiz = [];
  const errores = [];
  const visitar = (dir, padre) => {
    let entradas = [];
    try { entradas = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entradas.filter((x) => x.isDirectory() && !x.name.startsWith(".")).sort((a, b) => a.name.localeCompare(b.name, "es"))) {
      const sub = path.join(dir, e.name);
      const f = path.join(sub, NODO);
      if (!fs.existsSync(f)) continue;
      const ruta = path.relative(base, sub).split(path.sep).join("/");
      let n;
      try { n = readJson(f); } catch (err) { errores.push(`${ruta}/${NODO}: JSON no válido (${err.message})`); continue; }
      const problemas = validar(n);
      if (problemas.length) { errores.push(`${ruta}/${NODO}: ${problemas.join("; ")}`); continue; }
      if (nodos.has(n.id)) { errores.push(`${ruta}/${NODO}: id duplicado «${n.id}» (ya lo usa ${nodos.get(n.id).ruta})`); continue; }
      const padreNodo = padre ? nodos.get(padre) : null;
      if (padreNodo && padreNodo.tipo !== "grupo") {
        errores.push(`${ruta}: está dentro del proyecto «${padreNodo.nombre}»; conviértelo en grupo para que pueda tener hijos`);
        continue;
      }
      const legado = n.jira && !n.trabajo;
      const nodo = { ...n, alias: Array.isArray(n.alias) ? n.alias : [], ...(legado ? { trabajo: trabajoDeJira(n.jira), _legadoJira: true } : {}), ruta, padre: padre || null, hijos: [] };
      nodos.set(n.id, nodo);
      if (padreNodo) padreNodo.hijos.push(n.id); else raiz.push(n.id);
      visitar(sub, n.id);
    }
  };
  visitar(base, null);
  const roto = conexiones.problema(root);
  if (roto) errores.push(roto);
  return { nodos, raiz, errores, root };
}

/** Errores de forma de un _nodo.json. */
export function validar(n) {
  const p = [];
  if (!n || typeof n !== "object" || Array.isArray(n)) return ["debe ser un objeto JSON"];
  if (!ID_RE.test(String(n.id || ""))) p.push("id obligatorio (minúsculas, números y guiones)");
  if (!TIPOS.includes(n.tipo)) p.push(`tipo debe ser ${TIPOS.join(" o ")}`);
  if (!n.nombre || typeof n.nombre !== "string") p.push("nombre obligatorio");
  if (n.alias !== undefined && (!Array.isArray(n.alias) || n.alias.some((a) => typeof a !== "string"))) p.push("alias debe ser una lista de textos");
  if (n.jira !== undefined && (typeof n.jira !== "object" || Array.isArray(n.jira))) p.push("jira debe ser un objeto");
  if (n.trabajo !== undefined) {
    const t = n.trabajo;
    if (!t || typeof t !== "object" || Array.isArray(t)) p.push("trabajo debe ser un objeto");
    else {
      if (t.por !== undefined && !AMBITO_POR.includes(t.por)) p.push(`trabajo.por debe ser ${AMBITO_POR.join(", ")}`);
      if (t.valores !== undefined && (!Array.isArray(t.valores) || t.valores.some((v) => typeof v !== "string" || !v.trim()))) p.push("trabajo.valores debe ser una lista de textos");
      if (t.por === "consulta" && !String(t.consulta || "").trim()) p.push("trabajo.consulta obligatoria cuando por = consulta");
    }
  }
  return p;
}

/** Busca un nodo por id, nombre o alias (sin distinguir mayúsculas ni tildes). Devuelve { nodo } o { candidatos }. */
export function buscar(arbol, consulta) {
  const q = norm(consulta);
  if (!q) return { candidatos: [] };
  if (arbol.nodos.has(String(consulta))) return { nodo: arbol.nodos.get(String(consulta)) };
  const todos = [...arbol.nodos.values()];
  const exactos = todos.filter((n) => norm(n.id) === q || norm(n.nombre) === q || n.alias.some((a) => norm(a) === q));
  if (exactos.length === 1) return { nodo: exactos[0] };
  const parciales = exactos.length ? exactos : todos.filter((n) => norm(n.nombre).includes(q) || n.alias.some((a) => norm(a).includes(q)));
  if (parciales.length === 1) return { nodo: parciales[0] };
  return { candidatos: parciales.map((n) => ({ id: n.id, nombre: n.nombre, ruta: n.ruta })) };
}

/** Cadena de ancestros desde la raíz hasta el nodo (incluido). */
export function camino(arbol, id) {
  const out = [];
  for (let n = arbol.nodos.get(id); n; n = n.padre ? arbol.nodos.get(n.padre) : null) out.unshift(n);
  return out;
}

/**
 * Configuración efectiva de un nodo: sus campos + los heredables de sus ancestros que no sobrescribe.
 * `origen` indica, por campo heredado, de qué nodo viene.
 */
export function efectivo(arbol, id) {
  const cadena = camino(arbol, id);
  const nodo = cadena[cadena.length - 1];
  if (!nodo) return null;
  const { jira: _legado, _legadoJira, ...propio } = nodo;
  const out = { ...propio, trabajo: { ...(nodo.trabajo || {}) } };
  const origen = {};
  for (const anc of cadena.slice(0, -1).reverse()) {
    for (const k of HEREDABLES) if (out[k] === undefined && anc[k] !== undefined) { out[k] = anc[k]; origen[k] = anc.id; }
    for (const k of TRABAJO_HEREDABLES) if (out.trabajo[k] === undefined && anc.trabajo?.[k] !== undefined) { out.trabajo[k] = anc.trabajo[k]; origen[`trabajo.${k}`] = anc.id; }
  }
  // Sin conexión en toda la cadena: la única conexión de Jira si venía del antiguo `jira`; si no, la única que haya.
  if (!out.trabajo.conexion && arbol.root) {
    const legado = cadena.some((n) => n._legadoJira);
    const unica = (legado && conexiones.unicaDe(arbol.root, "jira")) || (conexiones.lista(arbol.root).length === 1 ? conexiones.lista(arbol.root)[0] : null);
    if (unica) { out.trabajo.conexion = unica.id; origen["trabajo.conexion"] = "(única conexión)"; }
  }
  if (out.tipo === "grupo") { out.trabajo = out.trabajo.conexion ? { conexion: out.trabajo.conexion } : {}; delete out.contrato; delete out.estado; }
  if (!Object.keys(out.trabajo).length) delete out.trabajo;
  return { ...out, origen, camino: cadena.map((n) => ({ id: n.id, nombre: n.nombre })) };
}

/** Descendientes (ids) de un nodo, en profundidad. */
export function descendientes(arbol, id) {
  const out = [];
  const pila = [...(arbol.nodos.get(id)?.hijos || [])];
  while (pila.length) { const h = pila.shift(); out.push(h); pila.push(...(arbol.nodos.get(h)?.hijos || [])); }
  return out;
}

/**
 * Ámbito de trabajo de un nodo en el modelo del contrato de gestión (docs/contrato-gestion.md §2), o
 * { incompleto: "<qué falta>" } si todavía no se puede deducir. Agnóstico: el plugin del sistema lo traduce.
 * - proyecto: su espacio (contenedor) y, dentro, su `por` + `valores` (o `consulta`); sin `por`, todo el espacio.
 * - grupo: no tiene trabajo propio; es la suma de sus proyectos (`por: "proyectos"`), cada uno en su espacio.
 */
export function ambitoTrabajo(arbol, id) {
  const e = efectivo(arbol, id);
  if (!e) return null;
  const t = e.trabajo || {};
  const conexion = t.conexion ? conexiones.obtener(arbol.root, t.conexion) : null;
  const base = { conexion: t.conexion || null, sistema: conexion?.sistema || null, nombreConexion: conexion?.nombre || null, contenedor: t.contenedor || null };
  if (e.tipo === "grupo") {
    const proyectos = descendientes(arbol, id).filter((h) => arbol.nodos.get(h).tipo === "proyecto").map((h) => {
      const a = ambitoTrabajo(arbol, h);
      return { id: h, nombre: arbol.nodos.get(h).nombre, descripcion: a.descripcion || null, incompleto: a.incompleto || null };
    });
    const listos = proyectos.filter((p) => !p.incompleto);
    return { ...base, por: "proyectos", proyectos, ...(listos.length ? { descripcion: `La suma de sus proyectos: ${listos.map((p) => p.nombre).join(", ")}` } : { incompleto: proyectos.length ? "Ningún proyecto del grupo tiene todavía su espacio de trabajo" : "El grupo no tiene proyectos" }) };
  }
  if (!t.conexion) return { ...base, incompleto: "Falta la conexión con el sistema de gestión (Plugins → Conexiones)" };
  if (!conexion) return { ...base, incompleto: `La conexión «${t.conexion}» no existe en config/conexiones.json` };
  if (!t.contenedor && t.por !== "consulta") return { ...base, incompleto: "Falta asignar el espacio del proyecto (p. ej. el proyecto de Jira)" };
  const describir = (a) => (a.por === "consulta" ? `Consulta: ${a.consulta}` : a.por === "todo" ? `Todo ${a.contenedor}` : `${POR_NOMBRE[a.por] || a.por} ${a.valores.join(", ")} de ${a.contenedor}`) + ` (${base.nombreConexion})`;
  let a;
  if (t.por === "consulta") a = { ...base, por: "consulta", consulta: t.consulta };
  else if (t.por && t.por !== "todo") {
    if (!t.valores?.length) return { ...base, por: t.por, incompleto: `Indica qué ${(POR_NOMBRE[t.por] || t.por).toLowerCase()} acotan este proyecto` };
    a = { ...base, por: t.por, valores: t.valores };
  } else a = { ...base, por: "todo" };
  return { ...a, descripcion: describir(a) };
}

/**
 * cartera/INDICE.md: lo que hay HOY en la cartera (sin la papelera). Se regenera con cada cambio; CLAUDE.md lo incluye.
 */
export function escribirIndice(root = ROOT) {
  const arbol = cargar(root);
  const linea = (id, nivel) => {
    const n = arbol.nodos.get(id);
    const a = n.tipo === "proyecto" ? ambitoTrabajo(arbol, id) : null;
    const datos = [n.tipo, n.alias.length ? `alias: ${n.alias.join(", ")}` : "", a ? a.descripcion || "sin ámbito de trabajo" : "", n.ejemplo ? "DE EJEMPLO" : ""].filter(Boolean).join(" · ");
    return [`${"  ".repeat(nivel)}- **${n.nombre}** (id \`${id}\`) — ${datos}`, ...n.hijos.flatMap((h) => linea(h, nivel + 1))];
  };
  const cuerpo = arbol.raiz.flatMap((id) => linea(id, 0)).join("\n") || "La cartera está vacía.";
  fs.mkdirSync(carteraDir(root), { recursive: true });
  escribirAtomico(path.join(carteraDir(root), "INDICE.md"), `# Índice de la cartera\n\nGenerado por Atalaya: no lo edites. Estos son TODOS los grupos y proyectos que existen.\n\n${cuerpo}\n`);
}
const conIndice = (root, valor) => { try { escribirIndice(root); } catch {} return valor; };

/** Árbol serializable para la UI y para pm_cartera. */
export function arbolPlano(arbol) {
  const nodo = (id) => {
    const n = arbol.nodos.get(id);
    return {
      id: n.id, tipo: n.tipo, nombre: n.nombre, ...(n.estado ? { estado: n.estado } : {}),
      ...(n.cliente ? { cliente: n.cliente } : {}),
      ...(n.trabajo?.por ? { acota: { por: n.trabajo.por, ...(n.trabajo.valores ? { valores: n.trabajo.valores } : {}) } } : {}),
      ...(n.ejemplo ? { ejemplo: true } : {}),
      hijos: n.hijos.map(nodo),
    };
  };
  const ejemplos = [...arbol.nodos.values()].filter((n) => n.ejemplo).length;
  return { cartera: arbol.raiz.map(nodo), errores: arbol.errores, ejemplos };
}

// ---------- edición (app) ----------
export class CarteraError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export const slug = (s) => norm(s).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "nodo";
const EDITABLES = ["nombre", "alias", "descripcion", "estado", "cliente", "contrato", "trabajo", "contactos", "rituales", "plantillas", "umbrales", "sharepoint", "tarifas"];
const ESTADOS = ["activo", "en pausa", "cerrado", "archivado"];
const dirDe = (root, n) => path.join(carteraDir(root), ...n.ruta.split("/"));
const escribirNodo = (dir, n) => {
  // Un nodo con el antiguo `jira` se guarda ya migrado a `trabajo`
  const { ruta: _r, padre: _p, hijos: _h, _legadoJira, ...limpio } = n;
  if (_legadoJira || limpio.trabajo) delete limpio.jira;
  if (limpio.tipo === "grupo") {
    delete limpio.contrato; delete limpio.estado; delete limpio.jira;
    if (limpio.trabajo?.conexion) limpio.trabajo = { conexion: limpio.trabajo.conexion }; else delete limpio.trabajo;
  }
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, NODO);
  escribirAtomico(f, JSON.stringify(limpio, null, 2) + "\n");
};

/** `previo`: el nodo antes del cambio (para saber cómo se acota si el cambio no trae `por`). */
function normalizarCambios(c, previo = null) {
  const out = {};
  for (const k of EDITABLES) if (c[k] !== undefined) out[k] = c[k];
  if (out.nombre !== undefined) out.nombre = String(out.nombre).trim();
  if (out.alias !== undefined) out.alias = (Array.isArray(out.alias) ? out.alias : String(out.alias).split(",")).map((a) => String(a).trim()).filter(Boolean);
  if (out.estado !== undefined && out.estado !== null && !ESTADOS.includes(out.estado)) throw new CarteraError(400, `estado debe ser ${ESTADOS.join(", ")}`);
  // Compatibilidad: quien aún mande `jira` (versiones anteriores de la app) se traduce a `trabajo`
  if (c.jira && typeof c.jira === "object" && out.trabajo === undefined) out.trabajo = trabajoDeJira(Object.fromEntries(Object.entries(c.jira).filter(([, v]) => v !== null && v !== "")));
  if (out.trabajo !== undefined && out.trabajo !== null) {
    if (typeof out.trabajo !== "object" || Array.isArray(out.trabajo)) throw new CarteraError(400, "trabajo debe ser un objeto");
    // null o "" en un campo = borrarlo; las claves que no vienen no se tocan (ver actualizarNodo)
    const t = {};
    for (const [k, v] of Object.entries(out.trabajo)) {
      if (v === undefined) continue;
      if (v === null || v === "" || (Array.isArray(v) && !v.length)) t[k] = null;
      else if (k === "valores") {
        // Separadas por comas, punto y coma o saltos de línea (las etiquetas de algunos sistemas llevan espacios);
        // las épicas también por espacios, porque sus claves nunca los tienen.
        const sep = (out.trabajo.por ?? previo?.trabajo?.por) === "epicas" ? /[\s,;]+/ : /[,;\n]+/;
        const xs = (Array.isArray(v) ? v : String(v).split(sep)).map((x) => String(x).trim()).filter(Boolean);
        t.valores = xs.length ? xs : null;
      } else t[k] = typeof v === "string" ? v.trim() : v;
    }
    out.trabajo = t;
  }
  return out;
}

const sinNulos = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined));

/** Crea un grupo o proyecto. `padre` (id) opcional: sin él va a la raíz. Devuelve el nodo creado. */
export function crearNodo(root = ROOT, { padre = null, tipo, nombre, id, ...resto } = {}) {
  const arbol = cargar(root);
  if (!TIPOS.includes(tipo)) throw new CarteraError(400, `tipo debe ser ${TIPOS.join(" o ")}`);
  if (!String(nombre || "").trim()) throw new CarteraError(400, "El nombre es obligatorio");
  const p = padre ? arbol.nodos.get(padre) : null;
  if (padre && !p) throw new CarteraError(404, `No existe el grupo ${padre}`);
  if (p && p.tipo !== "grupo") throw new CarteraError(409, `«${p.nombre}» es un proyecto: conviértelo en grupo para añadirle hijos`);
  let nuevoId = id ? String(id) : p ? `${p.id}-${slug(nombre)}` : slug(nombre);
  if (!ID_RE.test(nuevoId)) throw new CarteraError(400, "id no válido (minúsculas, números y guiones)");
  for (let i = 2; arbol.nodos.has(nuevoId); i++) nuevoId = `${nuevoId.replace(/-\d+$/, "")}-${i}`;
  const base = p ? dirDe(root, p) : carteraDir(root);
  let carpeta = slug(nombre);
  for (let i = 2; fs.existsSync(path.join(base, carpeta)); i++) carpeta = `${slug(nombre)}-${i}`;
  const c = normalizarCambios({ nombre, ...resto });
  const nodo = sinNulos({ id: nuevoId, tipo, ...c, ...(c.trabajo ? { trabajo: sinNulos(c.trabajo) } : {}) });
  if (nodo.trabajo && !Object.keys(nodo.trabajo).length) delete nodo.trabajo;
  const problemas = validar(nodo);
  if (problemas.length) throw new CarteraError(400, problemas.join("; "));
  escribirNodo(path.join(base, carpeta), nodo);
  return conIndice(root, cargar(root).nodos.get(nuevoId));
}

/** Cambia campos editables de un nodo (no el id ni la posición). `null` borra un campo. */
export function actualizarNodo(root = ROOT, id, cambios = {}) {
  const arbol = cargar(root);
  const n = arbol.nodos.get(id);
  if (!n) throw new CarteraError(404, `No existe el nodo ${id}`);
  const c = normalizarCambios(cambios, n);
  const nuevo = { ...n, ...c };
  for (const [k, v] of Object.entries(c)) if (v === null) delete nuevo[k];
  if (c.trabajo) {
    nuevo.trabajo = sinNulos({ ...(n.trabajo || {}), ...c.trabajo });
    if (nuevo.trabajo.por !== "consulta") delete nuevo.trabajo.consulta;
    if (nuevo.trabajo.por === "consulta" || nuevo.trabajo.por === "todo") delete nuevo.trabajo.valores;
    if (!Object.keys(nuevo.trabajo).length) delete nuevo.trabajo;
  }
  if (cambios.tipo !== undefined && cambios.tipo !== n.tipo) {
    if (!TIPOS.includes(cambios.tipo)) throw new CarteraError(400, `tipo debe ser ${TIPOS.join(" o ")}`);
    if (cambios.tipo === "proyecto" && n.hijos.length) throw new CarteraError(409, "Un grupo con hijos no puede pasar a proyecto: mueve antes sus hijos");
    nuevo.tipo = cambios.tipo;
  }
  const problemas = validar(nuevo);
  if (problemas.length) throw new CarteraError(400, problemas.join("; "));
  escribirNodo(dirDe(root, n), nuevo);
  return conIndice(root, cargar(root).nodos.get(id));
}

/** Mueve un nodo (con todo lo que contiene) bajo otro grupo, o a la raíz con `padre = null`. */
export function moverNodo(root = ROOT, id, padre = null) {
  const arbol = cargar(root);
  const n = arbol.nodos.get(id);
  if (!n) throw new CarteraError(404, `No existe el nodo ${id}`);
  const p = padre ? arbol.nodos.get(padre) : null;
  if (padre && !p) throw new CarteraError(404, `No existe el grupo ${padre}`);
  if (p && p.tipo !== "grupo") throw new CarteraError(409, `«${p.nombre}» es un proyecto, no un grupo`);
  if (padre === id || (padre && descendientes(arbol, id).includes(padre))) throw new CarteraError(409, "No se puede mover un nodo dentro de sí mismo");
  if ((n.padre || null) === (padre || null)) return n;
  const base = p ? dirDe(root, p) : carteraDir(root);
  const nombreCarpeta = path.basename(dirDe(root, n));
  let destino = path.join(base, nombreCarpeta);
  for (let i = 2; fs.existsSync(destino); i++) destino = path.join(base, `${nombreCarpeta}-${i}`);
  renombrar(dirDe(root, n), destino);
  return conIndice(root, cargar(root).nodos.get(id));
}

// ---------- eliminar (papelera) ----------
// Eliminar no borra: mueve la carpeta del nodo (con todo su contenido) a .pm/papelera/<marca>-<id>/, con un
// _papelera.json que recuerda de dónde venía. Desde la app se puede restaurar.
export const papeleraDir = (root = ROOT) => path.join(pmDir(root), "papelera");
const META_PAPELERA = "_papelera.json";
const ENTRADA_RE = /^[0-9A-Za-z][0-9A-Za-z._-]{0,120}$/;
const marcaTiempo = () => new Date().toISOString().replace(/[:.]/g, "-");

/** Mueve un nodo a la papelera. Un grupo con contenido exige `conHijos: true` (lo confirma el PM). */
export function eliminarNodo(root = ROOT, id, { conHijos = false } = {}) {
  const arbol = cargar(root);
  const n = arbol.nodos.get(id);
  if (!n) throw new CarteraError(404, `No existe el nodo ${id}`);
  const desc = descendientes(arbol, id);
  if (desc.length && !conHijos) throw new CarteraError(409, `«${n.nombre}» contiene ${desc.length} grupo(s) o proyecto(s): confirma que quieres eliminarlo con todo su contenido`);
  const entrada = `${marcaTiempo()}-${id}`;
  const destino = path.join(papeleraDir(root), entrada);
  fs.mkdirSync(papeleraDir(root), { recursive: true });
  renombrar(dirDe(root, n), destino);
  const meta = {
    id, nombre: n.nombre, tipo: n.tipo, ruta: n.ruta, padre: n.padre, padreNombre: n.padre ? arbol.nodos.get(n.padre)?.nombre ?? null : null,
    contenido: desc.map((h) => arbol.nodos.get(h).nombre), ejemplo: !!n.ejemplo, eliminado: new Date().toISOString(),
  };
  fs.writeFileSync(path.join(destino, META_PAPELERA), JSON.stringify(meta, null, 2) + "\n");
  const ctx = leerContexto(root);
  if (ctx?.nodo && (ctx.nodo === id || desc.includes(ctx.nodo))) guardarContexto(root, null);
  return conIndice(root, { entrada, ...meta });
}

/** Entradas de la papelera, de la más reciente a la más antigua. */
export function listarPapelera(root = ROOT) {
  let dirs = [];
  try { dirs = fs.readdirSync(papeleraDir(root), { withFileTypes: true }).filter((e) => e.isDirectory()); } catch { return []; }
  const out = [];
  for (const d of dirs) {
    try { out.push({ entrada: d.name, ...JSON.parse(fs.readFileSync(path.join(papeleraDir(root), d.name, META_PAPELERA), "utf8")) }); } catch {}
  }
  return out.sort((a, b) => (a.eliminado < b.eliminado ? 1 : -1));
}

/** Ids de todos los _nodo.json bajo una carpeta. */
function idsBajo(dir) {
  const ids = [];
  const v = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) v(path.join(d, e.name));
      else if (e.name === NODO) { try { ids.push(JSON.parse(fs.readFileSync(path.join(d, e.name), "utf8")).id); } catch {} }
    }
  };
  v(dir);
  return ids;
}

/** Devuelve un nodo de la papelera a su grupo original (o a la raíz si ese grupo ya no existe). */
export function restaurarNodo(root = ROOT, entrada) {
  if (!ENTRADA_RE.test(String(entrada || ""))) throw new CarteraError(400, "Entrada de papelera no válida");
  const dir = path.join(papeleraDir(root), entrada);
  let meta;
  try { meta = JSON.parse(fs.readFileSync(path.join(dir, META_PAPELERA), "utf8")); } catch { throw new CarteraError(404, `No está en la papelera: ${entrada}`); }
  const arbol = cargar(root);
  const choque = idsBajo(dir).find((i) => arbol.nodos.has(i));
  if (choque) throw new CarteraError(409, `Ya hay en la cartera un nodo con id «${choque}»: no se puede restaurar «${meta.nombre}» sin duplicarlo`);
  const padre = meta.padre ? arbol.nodos.get(meta.padre) : null;
  const enGrupo = padre && padre.tipo === "grupo" ? padre : null;
  const base = enGrupo ? dirDe(root, enGrupo) : carteraDir(root);
  const nombreCarpeta = path.basename(String(meta.ruta || meta.id));
  let destino = path.join(base, nombreCarpeta);
  for (let i = 2; fs.existsSync(destino); i++) destino = path.join(base, `${nombreCarpeta}-${i}`);
  fs.mkdirSync(base, { recursive: true });
  renombrar(dir, destino);
  // Se quita después de moverla: si no se puede mover, sigue en la papelera
  fs.rmSync(path.join(destino, META_PAPELERA), { force: true });
  conIndice(root);
  return { id: meta.id, nombre: meta.nombre, padre: enGrupo?.id ?? null, aLaRaiz: !!meta.padre && !enGrupo };
}

/**
 * Quita la cartera de ejemplo (nodos con `ejemplo: true`) a la papelera. Un nodo de ejemplo que contenga grupos o
 * proyectos del PM (sin la marca) se conserva para no llevarse lo suyo, y se informa.
 */
export function vaciarEjemplo(root = ROOT) {
  const inicial = cargar(root);
  const profundidad = (n) => n.ruta.split("/").length;
  const ejemplos = [...inicial.nodos.values()].filter((n) => n.ejemplo).sort((a, b) => profundidad(a) - profundidad(b));
  const eliminados = [];
  const conservados = [];
  for (const e of ejemplos) {
    const arbol = cargar(root);
    if (!arbol.nodos.has(e.id)) continue; // ya se fue con su grupo
    const propios = descendientes(arbol, e.id).filter((h) => !arbol.nodos.get(h).ejemplo);
    if (propios.length) { conservados.push({ id: e.id, nombre: e.nombre, motivo: `contiene ${propios.map((h) => arbol.nodos.get(h).nombre).join(", ")}, que no son de ejemplo` }); continue; }
    const r = eliminarNodo(root, e.id, { conHijos: true });
    eliminados.push(r.nombre, ...r.contenido);
  }
  return { eliminados, conservados };
}

// ---------- nodo activo en la app (pm_contexto) ----------
const contextoFile = (root) => path.join(pmDir(root), "contexto.json");
export function leerContexto(root = ROOT) {
  try { return JSON.parse(fs.readFileSync(contextoFile(root), "utf8")); } catch { return null; }
}
export function guardarContexto(root = ROOT, nodoId) {
  fs.mkdirSync(pmDir(root), { recursive: true });
  const v = { nodo: nodoId || null, at: new Date().toISOString() };
  escribirAtomico(contextoFile(root), JSON.stringify(v, null, 2) + "\n");
  return v;
}

// ---------- ejemplo ----------
/**
 * Crea la cartera de ejemplo de la SPEC (PROGRAMA ALFA con tres países y INDEPENDIENTE), con `ejemplo: true` para
 * poder quitarla después con vaciarEjemplo. No pisa nada: se salta los nodos cuya carpeta o id ya existen (y, si se
 * salta un grupo, también sus hijos).
 */
export function crearEjemplo(root = ROOT) {
  const base = carteraDir(root);
  const existentes = cargar(root).nodos;
  const saltados = [];
  const nodos = [
    ["programa-alfa", { id: "alfa", tipo: "grupo", nombre: "PROGRAMA ALFA", alias: ["alfa"], cliente: "ALFA",
      rituales: [{ nombre: "Seguimiento semanal", cuando: "martes 10:00" }, { nombre: "Comité", cuando: "último jueves de mes" }],
      umbrales: { presupuesto: 0.8, riesgoCriticoSinAccionDias: 7 } }],
    ["programa-alfa/norte", { id: "alfa-norte", tipo: "proyecto", nombre: "NORTE", alias: ["nor"], trabajo: { contenedor: "ALFA", por: "epicas" }, contrato: "T&M" }],
    ["programa-alfa/sur", { id: "alfa-sur", tipo: "proyecto", nombre: "SUR", alias: ["sur"], trabajo: { contenedor: "ALFA", por: "epicas" }, contrato: "precio cerrado" }],
    ["programa-alfa/este", { id: "alfa-este", tipo: "proyecto", nombre: "ESTE", alias: ["oriénte"], trabajo: { contenedor: "ALFA", por: "epicas" } }],
    ["independiente", { id: "independiente", tipo: "proyecto", nombre: "INDEPENDIENTE" }],
  ];
  const creados = [];
  for (const [rel, n] of nodos) {
    const f = path.join(base, ...rel.split("/"), NODO);
    if (saltados.some((s) => rel.startsWith(`${s}/`))) continue;
    if (fs.existsSync(f) || existentes.has(n.id)) { saltados.push(rel); continue; }
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, JSON.stringify({ ...n, ejemplo: true }, null, 2) + "\n");
    creados.push(rel);
  }
  return conIndice(root, creados);
}
