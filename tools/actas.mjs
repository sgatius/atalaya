// Actas de reunión de cada grupo o proyecto (cartera/<ruta>/actas/) y las acciones que salen de ellas, que van al
// registro como «propuestas» para que el PM las revise. La detección propia es literal: líneas marcadas como acción;
// lo redactado en prosa se le pide a Claude.
import { dia } from "./fechas.mjs";
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./root.mjs";
import * as cartera from "./cartera.mjs";
import * as raid from "./raid.mjs";

const NOMBRE_RE = /^\d{4}-\d{2}-\d{2}-[a-z0-9-]+\.md$/;
const error = (status, m) => new cartera.CarteraError(status, m);

function nodoDe(root, id) {
  const nodo = cartera.cargar(root).nodos.get(id);
  if (!nodo) throw error(404, `No existe el nodo ${id}`);
  return nodo;
}
const dirDe = (root, nodo) => path.join(cartera.carteraDir(root), ...nodo.ruta.split("/"), "actas");
function ruta(root, id, nombre) {
  if (!NOMBRE_RE.test(String(nombre))) throw error(400, "Nombre de acta no válido");
  return path.join(dirDe(root, nodoDe(root, id)), nombre);
}

export function listar(root = ROOT, id) {
  const dir = dirDe(root, nodoDe(root, id));
  let fs_ = [];
  try { fs_ = fs.readdirSync(dir).filter((f) => NOMBRE_RE.test(f)); } catch { return []; }
  return fs_.sort().reverse().map((nombre) => ({ nombre, fecha: nombre.slice(0, 10), titulo: fs.readFileSync(path.join(dir, nombre), "utf8").split("\n")[0].replace(/^#\s*/, "") || nombre }));
}

export function leer(root = ROOT, id, nombre) {
  try { return fs.readFileSync(ruta(root, id, nombre), "utf8"); } catch (e) { throw e.status ? e : error(404, `No existe el acta ${nombre}`); }
}

/** Guarda un acta nueva (no pisa otra con el mismo título y fecha). */
export function guardar(root = ROOT, id, { titulo, fecha, texto } = {}, { ahora = Date.now() } = {}) {
  const t = String(titulo || "").trim().replace(/\s+/g, " ").slice(0, 120);
  const cuerpo = String(texto || "").replace(/\r\n/g, "\n").trim();
  const cuando = String(fecha || dia(ahora));
  if (!t || !cuerpo) throw error(400, "El acta necesita título y texto");
  if (cuerpo.length > 600000) throw error(400, "El acta es demasiado larga");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cuando)) throw error(400, "Fecha con formato AAAA-MM-DD");
  const dir = dirDe(root, nodoDe(root, id));
  const base = `${cuando}-${cartera.slug(t)}`;
  fs.mkdirSync(dir, { recursive: true });
  let nombre = `${base}.md`;
  for (let i = 2; ; i++) {
    try { fs.writeFileSync(path.join(dir, nombre), `# ${t}\n\n${cuerpo}\n`, { flag: "wx" }); break; }
    catch (e) { if (e.code !== "EEXIST") throw e; nombre = `${base}-${i}.md`; }
  }
  return { nombre, fecha: cuando, titulo: t };
}

export function borrar(root = ROOT, id, nombre) {
  leer(root, id, nombre);
  fs.rmSync(ruta(root, id, nombre));
  return { borrado: nombre };
}

const MARCA = /^\s*(?:[-*•]\s*)?(?:\[ \]|(?:acci[oó]n|todo|to-do|pendiente|tarea)\s*[:\-–])\s*(.+)$/i;
const dos = (n) => String(n).padStart(2, "0");

/**
 * Acciones escritas como tales: «- [ ] …», «Acción: …», «TODO: …», «Pendiente: …». De cada una se saca, si está, el
 * responsable («@Ana» o «(Ana)») y la fecha límite («15/01», «15/01/2027» o «2027-01-15»).
 */
export function detectar(texto, fechaActa) {
  const out = [];
  for (const linea of String(texto).split("\n")) {
    const m = MARCA.exec(linea);
    if (!m) continue;
    let titulo = m[1].trim();
    let fechaLimite = "";
    const iso = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(titulo);
    const es = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/.exec(titulo);
    if (iso) fechaLimite = iso[0];
    else if (es && +es[1] >= 1 && +es[1] <= 31 && +es[2] >= 1 && +es[2] <= 12) {
      let anio = es[3] ? (es[3].length === 2 ? 2000 + +es[3] : +es[3]) : +String(fechaActa).slice(0, 4);
      if (!es[3] && `${anio}-${dos(es[2])}-${dos(es[1])}` < fechaActa) anio++; // «15/01» en un acta de diciembre es el año que viene
      fechaLimite = `${anio}-${dos(es[2])}-${dos(es[1])}`;
    }
    const quien = /@([\p{L}][\p{L}.\-_]*)/u.exec(titulo) ?? /\(([\p{Lu}][\p{L} .]{1,40})\)\s*$/u.exec(titulo.replace(/[.,;]\s*$/, ""));
    out.push({ titulo: titulo.slice(0, 160), responsable: quien ? quien[1].trim() : "", fechaLimite });
  }
  return out;
}

/** Lleva al registro, como propuestas, las acciones detectadas en un acta que aún no estén. */
export function extraer(root = ROOT, id, nombre) {
  const texto = leer(root, id, nombre);
  const ya = new Set(raid.listar(root, id).filter((e) => e.nodo === id && e.tipo === "accion" && e.acta === nombre).map((e) => e.titulo));
  const nuevas = detectar(texto, nombre.slice(0, 10)).filter((a) => !ya.has(a.titulo));
  return nuevas.map((a) => raid.guardar(root, id, { ...a, tipo: "accion", estado: "propuesto", acta: nombre }, { origen: "acta" }));
}
