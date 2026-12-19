// Registro RAID de cada grupo o proyecto: riesgos, incidencias, supuestos, dependencias y decisiones, en
// cartera/<ruta>/raid.json (va con el nodo). Lo que propone la IA queda «propuesto» hasta que el PM lo acepta.
import { dia } from "./fechas.mjs";
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./root.mjs";
import * as cartera from "./cartera.mjs";
import { conCandado, escribirAtomico, leerJsonSeguro } from "./ficheros.mjs";

export const TIPOS = { riesgo: "R", incidencia: "I", supuesto: "S", dependencia: "D", decision: "DE", accion: "A" };
export const ESTADOS = ["propuesto", "abierto", "cerrado"];
export const CRITICA = 6; // probabilidad × impacto

const error = (status, m) => new cartera.CarteraError(status, m);
const fichero = (root, nodo) => path.join(cartera.carteraDir(root), ...nodo.ruta.split("/"), "raid.json");

function nodoDe(root, id) {
  const arbol = cartera.cargar(root);
  const nodo = arbol.nodos.get(id);
  if (!nodo) throw error(404, `No existe el nodo ${id}`);
  return { arbol, nodo };
}
function leerNodo(root, nodo) {
  try {
    const e = leerJsonSeguro(fichero(root, nodo), []);
    if (Array.isArray(e)) return e;
  } catch {}
  throw error(500, `No se puede leer el registro de ${nodo.nombre} (raid.json): corrígelo antes de seguir`);
}
const escribir = (root, nodo, entradas) => escribirAtomico(fichero(root, nodo), JSON.stringify(entradas, null, 2) + "\n");

/** Entrada con lo calculado: severidad, vencida y si es crítica sin acción. */
export function evaluar(e, ahora = Date.now()) {
  const severidad = e.probabilidad && e.impacto ? e.probabilidad * e.impacto : null;
  const abierta = e.estado === "abierto";
  return {
    ...e, severidad,
    vencida: abierta && !!e.fechaLimite && e.fechaLimite < dia(ahora),
    sinAccion: abierta && e.tipo !== "decision" && e.tipo !== "accion" && (severidad ?? 0) >= CRITICA && !e.accion,
  };
}

const PESO = { propuesto: 0, abierto: 1, cerrado: 2 };
const ordenar = (a, b) => PESO[a.estado] - PESO[b.estado] || Number(b.vencida) - Number(a.vencida) || (b.severidad ?? 0) - (a.severidad ?? 0) || b.actualizado.localeCompare(a.actualizado);

/** Entradas de un nodo y de lo que cuelga de él (sin id: de toda la cartera). Cada una dice de qué nodo es. */
export function listar(root = ROOT, id, { ahora = Date.now(), avisos = [] } = {}) {
  const arbol = cartera.cargar(root);
  if (id && !arbol.nodos.has(id)) throw error(404, `No existe el nodo ${id}`);
  const ids = id ? [id, ...cartera.descendientes(arbol, id)] : [...arbol.nodos.keys()].filter((x) => !arbol.nodos.get(x).ejemplo);
  // Un registro dañado no esconde los demás: se salta y se avisa
  const entradasDe = (x) => { try { return leerNodo(root, arbol.nodos.get(x)); } catch (e) { avisos.push({ id: x, proyecto: arbol.nodos.get(x).nombre, aviso: e.message }); return []; } };
  return ids.flatMap((x) => entradasDe(x).map((e) => ({ ...evaluar(e, ahora), nodo: x, de: arbol.nodos.get(x).nombre }))).sort(ordenar);
}

const texto = (v, max) => String(v ?? "").trim().slice(0, max);
function limpiar(datos) {
  const out = {};
  if (datos.tipo !== undefined) {
    if (!TIPOS[datos.tipo]) throw error(400, `tipo debe ser ${Object.keys(TIPOS).join(", ")}`);
    out.tipo = datos.tipo;
  }
  if (datos.estado !== undefined) {
    if (!ESTADOS.includes(datos.estado)) throw error(400, `estado debe ser ${ESTADOS.join(", ")}`);
    out.estado = datos.estado;
  }
  for (const [k, max] of [["titulo", 160], ["descripcion", 4000], ["accion", 1000], ["responsable", 120]]) if (datos[k] !== undefined) out[k] = texto(datos[k], max);
  for (const k of ["probabilidad", "impacto"]) {
    if (datos[k] === undefined) continue;
    if (datos[k] === null || datos[k] === "") { out[k] = null; continue; }
    const n = Number(datos[k]);
    if (![1, 2, 3].includes(n)) throw error(400, `${k} va de 1 (bajo) a 3 (alto)`);
    out[k] = n;
  }
  if (datos.fechaLimite !== undefined) {
    const f = texto(datos.fechaLimite, 10);
    if (f && (!/^\d{4}-\d{2}-\d{2}$/.test(f) || Number.isNaN(Date.parse(f)))) throw error(400, "fechaLimite con formato AAAA-MM-DD");
    out.fechaLimite = f;
  }
  if (datos.acta !== undefined) out.acta = texto(datos.acta, 120);
  if (datos.claves !== undefined) out.claves = (Array.isArray(datos.claves) ? datos.claves : String(datos.claves).split(/[\s,;]+/)).map((x) => texto(x, 40)).filter(Boolean).slice(0, 30);
  return out;
}

/** Crea una entrada en un nodo o, con `entrada` (su id), la modifica: lo que no se envía no se toca. */
export function guardar(root = ROOT, id, datos = {}, { entrada, origen = "pm", ahora = Date.now() } = {}) {
  const { nodo } = nodoDe(root, id);
  const cambios = limpiar(datos);
  return conCandado(fichero(root, nodo), () => aplicar(root, id, nodo, cambios, { entrada, origen, ahora }));
}

function aplicar(root, id, nodo, cambios, { entrada, origen, ahora }) {
  const todas = leerNodo(root, nodo);
  const hoy = new Date(ahora).toISOString();
  let e;
  if (entrada) {
    e = todas.find((x) => x.id === entrada);
    if (!e) throw error(404, `No existe ${entrada} en ${nodo.nombre}`);
    delete cambios.tipo; // el id depende del tipo
    if (cambios.titulo === "") throw error(400, "El título es obligatorio");
    if (cambios.estado === "cerrado" && e.estado !== "cerrado") e.cerrado = hoy;
    if (cambios.estado && cambios.estado !== "cerrado") delete e.cerrado;
    Object.assign(e, cambios, { actualizado: hoy });
  } else {
    if (!cambios.tipo || !cambios.titulo) throw error(400, "Hacen falta tipo y título");
    const prefijo = TIPOS[cambios.tipo];
    const n = Math.max(0, ...todas.filter((x) => x.tipo === cambios.tipo).map((x) => Number(x.id.split("-")[1]) || 0)) + 1;
    e = { id: `${prefijo}-${n}`, estado: "abierto", ...cambios, origen, creado: hoy, actualizado: hoy };
    todas.push(e);
  }
  escribir(root, nodo, todas);
  return { ...evaluar(e, ahora), nodo: id, de: nodo.nombre };
}

export function borrar(root = ROOT, id, entrada) {
  const { nodo } = nodoDe(root, id);
  return conCandado(fichero(root, nodo), () => {
    const todas = leerNodo(root, nodo);
    if (!todas.some((x) => x.id === entrada)) throw error(404, `No existe ${entrada} en ${nodo.nombre}`);
    escribir(root, nodo, todas.filter((x) => x.id !== entrada));
    return { borrado: entrada };
  });
}
