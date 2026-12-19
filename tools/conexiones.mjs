// Conexiones con sistemas de gestión (config/conexiones.json, compartido con el equipo, SIN secretos): qué sistemas
// usa el equipo y con qué URL. Las sesiones y tokens siguen en .env y .pm/ (locales), dentro de cada plugin.
//   { "conexiones": { "jira-equipo": { "sistema": "jira", "nombre": "Jira del cliente", "url": "https://…" } } }
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./root.mjs";
import { conCandado, escribirAtomico, leerJsonSeguro } from "./ficheros.mjs";

export const fichero = (root = ROOT) => path.join(root, "config", "conexiones.json");
export const ID_RE = /^[a-z0-9][a-z0-9-]{0,47}$/;

export class ConexionError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/** Mapa id → conexión ({} si no hay fichero o está roto; el error se lee con leerConError). */
export function cargar(root = ROOT) {
  try { return JSON.parse(fs.readFileSync(fichero(root), "utf8")).conexiones || {}; } catch { return {}; }
}

// Con el fichero dañado no se escribe: se perderían las conexiones que tenía
function cambiar(root, fn) {
  conCandado(fichero(root), () => {
    const todas = leerJsonSeguro(fichero(root), {}).conexiones || {};
    fn(todas);
    escribirAtomico(fichero(root), JSON.stringify({ conexiones: todas }, null, 2) + "\n");
  });
}

/** Qué le pasa al fichero de conexiones (null si está bien o no existe). */
export function problema(root = ROOT) {
  try { leerJsonSeguro(fichero(root), {}); return null; } catch (e) { return e.message; }
}

export function lista(root = ROOT) {
  return Object.entries(cargar(root)).map(([id, c]) => ({ id, ...c }));
}

export function obtener(root = ROOT, id) {
  const todas = cargar(root);
  const c = Object.hasOwn(todas, id) ? todas[id] : null;
  return c ? { id, ...c } : null;
}

/** Conexión por defecto de un sistema: la única que hay de ese sistema (null si ninguna o varias). */
export function unicaDe(root = ROOT, sistema) {
  const l = lista(root).filter((c) => c.sistema === sistema);
  return l.length === 1 ? l[0] : null;
}

function validar(c) {
  const e = [];
  if (!/^[a-z][a-z0-9-]{1,31}$/.test(String(c.sistema || ""))) e.push("sistema obligatorio (p. ej. jira, azure-devops, gitlab)");
  if (!String(c.nombre || "").trim()) e.push("nombre obligatorio");
  if (c.url !== undefined && c.url !== "") {
    try { if (!/^https?:$/.test(new URL(c.url).protocol)) e.push("la URL debe ser http(s)"); } catch { e.push("URL no válida"); }
  }
  return e;
}

/** Crea o actualiza una conexión. */
export function guardar(root = ROOT, id, datos) {
  if (!ID_RE.test(String(id || ""))) throw new ConexionError(400, "id de conexión no válido (minúsculas, números y guiones)");
  const c = { sistema: String(datos.sistema || "").trim(), nombre: String(datos.nombre || "").trim(), ...(datos.url ? { url: String(datos.url).trim().replace(/\/+$/, "") } : {}) };
  const e = validar(c);
  if (e.length) throw new ConexionError(400, e.join("; "));
  cambiar(root, (todas) => { todas[id] = c; });
  return { id, ...c };
}

export function quitar(root = ROOT, id) {
  cambiar(root, (todas) => {
    if (!Object.hasOwn(todas, id)) throw new ConexionError(404, `No existe la conexión ${id}`);
    delete todas[id];
  });
  return { quitada: id };
}
