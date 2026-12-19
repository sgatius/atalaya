// Catálogos de campos personalizados por conexión y contenedor (config/sistemas/<conexión>/<contenedor>.json), para
// cualquier sistema de gestión (docs/contrato-gestion.md §4). Lo usa la herramienta pm_campos para traducir lo que dice
// el PM («Producto ALFA Generales», «Norte», «el portal web») a campos nativos listos para enviar:
// en Jira {"customfield_XXXXX": {"id": "<id de opción>"}}, en Azure DevOps {"Custom.Producto": "ALFA Generales"}…
// Los catálogos son del equipo y no van en el repositorio (config/). Ejemplo: config/ejemplo/.
//
// Compatibilidad: los catálogos antiguos de config/jira/<CLAVE>.json (solo Jira, con `proyecto` en vez de
// `contenedor`) se siguen leyendo como de la única conexión de Jira.
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./root.mjs";
import * as conexiones from "./conexiones.mjs";

export const sistemasDir = (root = ROOT) => path.join(root, "config", "sistemas");
const legadoDir = (root) => path.join(root, "config", "jira");
/** Formas de escribir un valor (docs/contrato-gestion.md §4). */
export const ESCRITURAS = ["opcion-id", "opcion-valor", "valor"];

export const norm = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const tokens = (s) => norm(s).split(" ").filter((t) => t.length >= 2);
const leer = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
const jsons = (dir) => { try { return fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort(); } catch { return []; } };

/** Un catálogo leído de disco, con la forma común (contenedor, conexion, sistema, tipos, escritura por campo). */
function normalizar(root, cat, { conexion, sistema, fichero }) {
  if (!cat || !Array.isArray(cat.campos)) return null;
  const contenedor = String(cat.contenedor || cat.proyecto || path.basename(fichero, ".json"));
  return {
    ...cat,
    contenedor, conexion, sistema: cat.sistema || sistema,
    tipos: cat.tipos || cat.tiposIssue || [],
    campos: cat.campos.map((c) => ({ ...c, opciones: c.opciones || [], escritura: c.escritura || (c.opciones?.length ? "opcion-id" : "valor") })),
    fichero: path.relative(root, fichero).split(path.sep).join("/"),
  };
}

/** Todos los catálogos: [{ conexion, sistema, contenedor, fichero }]. */
export function catalogos(root = ROOT) {
  const out = [];
  const conex = conexiones.cargar(root);
  let dirs = [];
  try { dirs = fs.readdirSync(sistemasDir(root), { withFileTypes: true }).filter((d) => d.isDirectory() && conexiones.ID_RE.test(d.name)).map((d) => d.name).sort(); } catch {}
  for (const conexion of dirs) {
    for (const f of jsons(path.join(sistemasDir(root), conexion))) {
      const cat = normalizar(root, leer(path.join(sistemasDir(root), conexion, f)), { conexion, sistema: conex[conexion]?.sistema || null, fichero: path.join(sistemasDir(root), conexion, f) });
      if (cat) out.push({ conexion, sistema: cat.sistema, contenedor: cat.contenedor, fichero: cat.fichero, _cat: cat });
    }
  }
  const jira = conexiones.unicaDe(root, "jira");
  for (const f of jsons(legadoDir(root))) {
    const cat = normalizar(root, leer(path.join(legadoDir(root), f)), { conexion: jira?.id || null, sistema: "jira", fichero: path.join(legadoDir(root), f) });
    if (cat && !out.some((c) => c.conexion === cat.conexion && norm(c.contenedor) === norm(cat.contenedor))) out.push({ conexion: cat.conexion, sistema: "jira", contenedor: cat.contenedor, fichero: cat.fichero, _cat: cat });
  }
  return out;
}

/** Lista para mostrar (sin el contenido). */
export const lista = (root = ROOT) => catalogos(root).map(({ _cat, ...c }) => c);

/**
 * Catálogo de un contenedor (sin distinguir mayúsculas ni tildes). Con `conexion`, solo de esa conexión; sin ella, el
 * único que haya con ese contenedor. Devuelve el catálogo o null.
 */
export function cargar(root = ROOT, { conexion, contenedor } = {}) {
  const q = norm(contenedor);
  if (!q) return null;
  const encaja = catalogos(root).filter((c) => norm(c.contenedor) === q && (!conexion || c.conexion === conexion));
  return encaja.length === 1 ? encaja[0]._cat : null;
}

/** Ruta donde va el catálogo de una conexión y contenedor (para proponer crearlo). */
export function rutaPara(conexion, contenedor) {
  const nombre = String(contenedor || "").trim().replace(/[^\p{L}\p{N}_ .-]+/gu, "_").replace(/^\.+/, "") || "contenedor";
  return `config/sistemas/${conexion}/${nombre}.json`;
}

/** Puntuación de un texto (valor/nombre + alias) frente a una consulta: 3 igual, 2 contiene todas sus palabras, 0 no. */
function puntuar(consulta, valor, alias = []) {
  const q = norm(consulta);
  if (!q) return 0;
  if (norm(valor) === q || alias.some((a) => norm(a) === q)) return 3;
  const tq = tokens(consulta);
  if (!tq.length) return 0;
  const textos = [valor, ...alias].map(norm);
  return textos.some((t) => tq.every((x) => t.includes(x))) ? 2 : 0;
}

/** Mejores coincidencias (la puntuación más alta; vacío si ninguna). */
function mejores(lista, consulta, valorDe, aliasDe) {
  const puntuados = lista.map((x) => ({ x, p: puntuar(consulta, valorDe(x), aliasDe(x)) })).filter((r) => r.p > 0);
  const max = Math.max(0, ...puntuados.map((r) => r.p));
  return puntuados.filter((r) => r.p === max).map((r) => r.x);
}

/** Busca un campo por id, nombre o alias. Devuelve { campo } o { candidatos }. */
export function buscarCampo(cat, consulta) {
  const porId = cat.campos.find((c) => c.id === String(consulta).trim());
  if (porId) return { campo: porId };
  const m = mejores(cat.campos, consulta, (c) => c.nombre, (c) => c.alias || []);
  return m.length === 1 ? { campo: m[0] } : { candidatos: m };
}

/** Busca una opción de un campo por id, valor o alias. Devuelve { opcion } o { candidatos }. */
export function buscarOpcion(campo, consulta) {
  const porId = campo.opciones.find((o) => o.id === String(consulta).trim());
  if (porId) return { opcion: porId };
  const m = mejores(campo.opciones, consulta, (o) => o.valor, (o) => o.alias || []);
  return m.length === 1 ? { opcion: m[0] } : { candidatos: m };
}

/** Lo que se envía al sistema para un campo con una opción (o un valor libre), según su `escritura`. */
export function nativo(campo, opcion, libre) {
  if (campo.escritura === "opcion-valor") return { [campo.id]: { value: opcion.valor } };
  if (campo.escritura === "valor") return { [campo.id]: opcion ? opcion.valor : libre };
  return { [campo.id]: { id: opcion.id } };
}

const enTipoDe = (c, tipo) => (tipo ? (Object.entries(c.enTipos || {}).find(([t]) => norm(t) === norm(tipo))?.[1] ?? "no está en la pantalla de crear") : undefined);

/**
 * Resuelve lo que pide el PM:
 *  - sin campo ni valor → resumen del catálogo;
 *  - campo → sus opciones;
 *  - campo + valor → la opción y `campos`, el objeto nativo listo para enviar;
 *  - valor sin campo → coincidencias en todos los campos (p. ej. «Norte» está en País / Entidad y en Id proyecto).
 * `tipo` (nombre del tipo de elemento) añade si el campo se puede enviar al crear ese tipo.
 */
export function resolver(cat, { campo, valor, tipo } = {}) {
  if (!campo && !valor) {
    return {
      tipo: "catalogo", sistema: cat.sistema, conexion: cat.conexion, contenedor: cat.contenedor, actualizado: cat.actualizado,
      campos: cat.campos.map((c) => ({ id: c.id, nombre: c.nombre, tipo: c.tipo, escritura: c.escritura, formato: c.formato, enTipos: c.enTipos, opciones: c.opciones.length })),
      tipos: cat.tipos, prioridades: cat.prioridades, avisos: cat.avisos || [],
    };
  }
  if (campo) {
    const r = buscarCampo(cat, campo);
    if (!r.campo) return { tipo: "error", error: r.candidatos.length ? `«${campo}» es ambiguo: ${r.candidatos.map((c) => `${c.nombre} (${c.id})`).join(", ")}` : `No hay ningún campo «${campo}» en el catálogo de ${cat.contenedor}. Campos: ${cat.campos.map((c) => c.nombre).join(", ")}` };
    const c = r.campo;
    const alCrear = tipo ? { alCrear: enTipoDe(c, tipo) } : {};
    if (!valor) return { tipo: "campo", campo: { id: c.id, nombre: c.nombre, tipo: c.tipo, escritura: c.escritura, formato: c.formato, enTipos: c.enTipos, ...alCrear, opciones: c.opciones } };
    if (!c.opciones.length) return { tipo: "opcion", campo: { id: c.id, nombre: c.nombre }, campos: nativo(c, null, String(valor)), ...alCrear };
    const o = buscarOpcion(c, valor);
    if (!o.opcion) {
      return o.candidatos.length
        ? { tipo: "ambiguo", campo: { id: c.id, nombre: c.nombre }, candidatos: o.candidatos }
        : { tipo: "error", error: `«${valor}» no es una opción de ${c.nombre} (${c.id}). Opciones: ${c.opciones.map((x) => `${x.id} ${x.valor}`).join(" | ")}` };
    }
    return { tipo: "opcion", campo: { id: c.id, nombre: c.nombre }, opcion: o.opcion, campos: nativo(c, o.opcion), ...alCrear };
  }
  const encontrados = [];
  for (const c of cat.campos) {
    if (!c.opciones.length) continue;
    const o = buscarOpcion(c, valor);
    const alCrear = tipo ? { alCrear: enTipoDe(c, tipo) } : {};
    if (o.opcion) encontrados.push({ campo: { id: c.id, nombre: c.nombre }, opcion: o.opcion, campos: nativo(c, o.opcion), ...alCrear });
    else if (o.candidatos.length) encontrados.push({ campo: { id: c.id, nombre: c.nombre }, candidatos: o.candidatos });
  }
  return encontrados.length ? { tipo: "busqueda", valor, resultados: encontrados } : { tipo: "error", error: `«${valor}» no coincide con ninguna opción del catálogo de ${cat.contenedor}` };
}

/**
 * Traduce un objeto { "<campo por nombre, alias o id>": "<valor por nombre, alias o id>" | <valor nativo> } a campos
 * nativos. Un valor que ya es un objeto se envía tal cual (ya viene traducido). Sin catálogo, o si un campo no está en
 * él, se envía con la clave tal cual (el adaptador comprueba después que el sistema lo acepta).
 * Devuelve { campos, traducidos: [{campo, nombre, valor, opcion}], sinCatalogo: [claves], errores: [texto] }.
 */
export function traducir(cat, entrada = {}) {
  const out = { campos: {}, traducidos: [], sinCatalogo: [], errores: [] };
  for (const [k, v] of Object.entries(entrada || {})) {
    if (v === undefined) continue;
    const r = cat ? buscarCampo(cat, k) : { candidatos: [] };
    if (!r.campo) {
      if (r.candidatos?.length) { out.errores.push(`«${k}» es ambiguo: ${r.candidatos.map((c) => `${c.nombre} (${c.id})`).join(", ")}`); continue; }
      out.campos[k] = v;
      out.sinCatalogo.push(k);
      continue;
    }
    const c = r.campo;
    if (v === null || typeof v === "object") { out.campos[c.id] = v; out.traducidos.push({ campo: c.id, nombre: c.nombre, valor: v }); continue; }
    if (!c.opciones.length) { Object.assign(out.campos, nativo(c, null, v)); out.traducidos.push({ campo: c.id, nombre: c.nombre, valor: v }); continue; }
    const o = buscarOpcion(c, String(v));
    if (!o.opcion) {
      out.errores.push(o.candidatos.length
        ? `«${v}» es ambiguo en ${c.nombre}: ${o.candidatos.map((x) => `${x.valor} (${x.id})`).join(", ")}. Pregunta al PM cuál es.`
        : `«${v}» no es una opción de ${c.nombre} (${c.id}). Opciones: ${c.opciones.map((x) => x.valor).join(" | ")}`);
      continue;
    }
    Object.assign(out.campos, nativo(c, o.opcion));
    out.traducidos.push({ campo: c.id, nombre: c.nombre, valor: o.opcion.valor, opcion: o.opcion.id });
  }
  return out;
}
