// Informe de estado de un grupo o proyecto en Markdown, con las cifras calculadas sobre las fotos locales y la memoria.
// Se guarda en cartera/<ruta>/informes/ (va con el nodo). El PM lo edita antes de enviarlo; la valoración es suya.
import { dia } from "./fechas.mjs";
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./root.mjs";
import * as cartera from "./cartera.mjs";
import * as espejo from "./espejo.mjs";
import * as memoria from "./memoria.mjs";
import * as raid from "./raid.mjs";
import { calcular, evolucion } from "./metricas.mjs";

export const PERIODOS = [7, 14, 30];
const DIA = 864e5;
const MAX = 15;
const NOMBRE_RE = /^\d{4}-\d{2}-\d{2}-informe(-\d+)?\.md$/;

const fecha = (iso) => new Date(iso).toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" });
const celda = (s) => String(s ?? "").replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();
const pct = (v) => (v === null || v === undefined ? "—" : `${v} %`);
const delta = (v) => (v ? ` (${v > 0 ? "+" : ""}${v})` : "");
const issue = (x) => (x.url ? `[${x.clave}](${x.url})` : x.clave);

function lista(items, linea, vacio) {
  if (!items.length) return [vacio];
  return [...items.slice(0, MAX).map(linea), ...(items.length > MAX ? [`- … y ${items.length - MAX} más.`] : [])];
}

function nodoDe(root, id) {
  const arbol = cartera.cargar(root);
  const nodo = arbol.nodos.get(id);
  if (!nodo) throw new cartera.CarteraError(404, `No existe el nodo ${id}`);
  return { arbol, nodo };
}

/** El informe en Markdown (sin guardarlo). */
export function redactar(root = ROOT, id, { dias = 7, ahora = Date.now() } = {}) {
  const periodo = PERIODOS.includes(Number(dias)) ? Number(dias) : 7;
  const { arbol, nodo } = nodoDe(root, id);
  const fotos = espejo.fotos(root, arbol, id);
  const m = calcular(fotos, ahora);
  if (!m.proyectos.length) throw new cartera.CarteraError(409, "No hay fotos todavía: sincroniza el proyecto antes de generar el informe");
  const ev = evolucion(fotos, ahora);
  const grupo = nodo.tipo === "grupo";
  const desde = ahora - periodo * DIA;
  const reciente = (f) => !!f && Date.parse(f) >= desde;
  const de = (campo, extra = () => true) => fotos.filter((p) => p.sincronizado).flatMap((p) => p.elementos
    .filter((e) => e.tipo !== "epica" && reciente(e[campo]) && extra(e)).map((e) => ({ ...e, proyecto: p.nombre })))
    .sort((a, b) => String(b[campo]).localeCompare(String(a[campo])));
  const cerradas = de("resuelto", (e) => e.estado === "hecho");
  const nuevas = de("creado");
  const enProyecto = (x) => (grupo ? ` · ${x.proyecto}` : "");
  const t = m.total;
  const c = ev.cambioTotal;
  const bloqueadas = m.atencion.filter((a) => a.motivo === "bloqueada");
  const paradas = m.atencion.filter((a) => a.motivo === "parada");
  const notas = [id, ...cartera.descendientes(arbol, id)].flatMap((x) => memoria.listar(root, arbol.nodos.get(x)).map((n) => ({ ...n, de: arbol.nodos.get(x).nombre })))
    .filter((n) => Date.parse(n.fecha) >= desde - DIA).sort((a, b) => b.fecha.localeCompare(a.fecha));
  const epicas = [...m.epicas].filter((e) => (e.avance ?? 0) < 100).sort((a, b) => b.bloqueadas - a.bloqueadas || (a.avance ?? 0) - (b.avance ?? 0));
  const cliente = cartera.efectivo(arbol, id).cliente;
  const rotos = [];
  const registro = raid.listar(root, id, { ahora, avisos: rotos });
  const abiertos = registro.filter((e) => e.estado === "abierto" && e.tipo !== "decision" && e.tipo !== "accion");
  const acciones = registro.filter((e) => e.estado === "abierto" && e.tipo === "accion");
  const decisiones = registro.filter((e) => e.tipo === "decision" && e.estado !== "propuesto" && Date.parse(e.creado) >= desde);
  const NIVEL = ["", "baja", "media", "alta"];

  return [
    `# Informe de estado · ${nodo.nombre}`,
    "",
    `${cliente ? `Cliente: ${cliente} · ` : ""}Periodo: del ${fecha(desde)} al ${fecha(ahora)}`,
    `Datos a ${fecha(m.proyectos.map((p) => p.sincronizado).sort()[0])}${m.sinFoto.length ? `. Sin datos, no incluidos: ${m.sinFoto.join(", ")}` : ""}.`,
    "",
    "**Estado general:** _pendiente de valorar (verde / ámbar / rojo)_",
    "",
    "## Valoración",
    "",
    "_Escribe aquí tu lectura: qué va bien, qué preocupa y qué necesitas._",
    "",
    "## Cifras",
    "",
    `- Avance: **${pct(t.avance)}** (${t.hechas} de ${t.total})${t.conPuntos ? `; en story points ${pct(t.avancePuntos)} (${t.puntosHechos} de ${t.puntos})` : ""}.`,
    `- En los últimos ${periodo} días: **${cerradas.length}** cerradas y **${nuevas.length}** nuevas.`,
    `- Bloqueadas: **${t.bloqueadas}**${delta(c?.bloqueadas)} · En revisión: **${t.enRevision}**${delta(c?.enRevision)} · Paradas ${m.diasParada} días o más: **${t.paradas}**${delta(c?.paradas)}.${c ? " Entre paréntesis, frente a hace una semana." : ""}`,
    "",
    ...(grupo ? [
      "## Por proyecto",
      "",
      "| Proyecto | Avance | Bloqueadas | En revisión | Paradas | Cerradas 4 sem. |",
      "|---|---|---|---|---|---|",
      ...m.proyectos.map((p) => `| ${celda(p.nombre)} | ${pct(p.avance)} (${p.hechas}/${p.total}) | ${p.bloqueadas} | ${p.enRevision} | ${p.paradas} | ${p.cerradas28} |`),
      "",
    ] : []),
    `## Completado en el periodo (${cerradas.length})`,
    "",
    ...lista(cerradas, (x) => `- ${issue(x)} ${celda(x.titulo)}${enProyecto(x)}`, "Nada cerrado en este periodo."),
    "",
    `## Bloqueos (${bloqueadas.length})`,
    "",
    ...lista(bloqueadas, (x) => `- ${issue(x)} ${celda(x.titulo)}${enProyecto(x)} · ${x.responsable ?? "sin asignar"} · ${x.dias} días sin cambios`, "Sin bloqueos."),
    "",
    `## Trabajo parado (${paradas.length})`,
    "",
    ...lista(paradas, (x) => `- ${issue(x)} ${celda(x.titulo)}${enProyecto(x)} · ${x.estado} · ${x.responsable ?? "sin asignar"} · ${x.dias} días`, "Nada parado."),
    "",
    "## Épicas abiertas",
    "",
    ...(epicas.length ? [
      `| Épica |${grupo ? " Proyecto |" : ""} Avance | Bloqueadas |`,
      `|---|${grupo ? "---|" : ""}---|---|`,
      ...epicas.slice(0, MAX).map((e) => `| ${e.clave} ${celda(e.titulo)} |${grupo ? ` ${celda(e.proyecto)} |` : ""} ${pct(e.avance)} (${e.hechas}/${e.total}) | ${e.bloqueadas} |`),
      ...(epicas.length > MAX ? ["", `… y ${epicas.length - MAX} épicas más.`] : []),
    ] : ["No hay épicas abiertas."]),
    "",
    `## Riesgos, incidencias y dependencias abiertos (${abiertos.length})`,
    "",
    ...lista(abiertos, (e) => `- **${e.id} ${celda(e.titulo)}**${grupo ? ` · ${e.de}` : ""}${e.probabilidad && e.impacto ? ` · probabilidad ${NIVEL[e.probabilidad]}, impacto ${NIVEL[e.impacto]}` : ""}${e.responsable ? ` · ${celda(e.responsable)}` : ""}${e.fechaLimite ? ` · para el ${e.fechaLimite}${e.vencida ? " (vencido)" : ""}` : ""}${e.accion ? `. Acción: ${celda(e.accion)}` : ". Sin acción definida."}`, "Ninguno abierto."),
    "",
    `## Acciones abiertas (${acciones.length})`,
    "",
    ...lista(acciones, (e) => `- ${celda(e.titulo)}${grupo ? ` · ${e.de}` : ""}${e.responsable ? ` · ${celda(e.responsable)}` : ""}${e.fechaLimite ? ` · para el ${e.fechaLimite}${e.vencida ? " (vencida)" : ""}` : ""}`, "Sin acciones abiertas."),
    "",
    ...(rotos.length ? [`_Falta el registro de ${rotos.map((r) => r.proyecto).join(", ")} (fichero dañado): sus riesgos, acciones y decisiones no están en este informe._`, ""] : []),
    "## Decisiones del periodo",
    "",
    ...lista(decisiones, (e) => `- **${celda(e.titulo)}**${grupo ? ` · ${e.de}` : ""}${e.descripcion ? `: ${celda(e.descripcion).slice(0, 300)}` : ""}`, "Sin decisiones registradas en este periodo."),
    "",
    "## Apuntado en memoria",
    "",
    ...lista(notas, (n) => `- **${celda(n.titulo)}** (${grupo ? `${n.de}, ` : ""}${n.fecha}): ${celda(n.texto).slice(0, 300)}`, "Nada apuntado en memoria en este periodo."),
    "",
    "## Próximos pasos",
    "",
    "- _Añade los tuyos._",
    "",
  ].join("\n");
}

const dirDe = (root, nodo) => path.join(cartera.carteraDir(root), ...nodo.ruta.split("/"), "informes");

/** Clave de orden: fecha y número del día (el primero no lleva sufijo). */
const orden = (f) => `${f.slice(0, 10)}-${String(Number(/-informe-(d+)/.exec(f)?.[1] ?? 1)).padStart(4, "0")}`;

export function listar(root = ROOT, id) {
  const { nodo } = nodoDe(root, id);
  try { return fs.readdirSync(dirDe(root, nodo)).filter((f) => NOMBRE_RE.test(f)).sort((a, b) => orden(b).localeCompare(orden(a))); } catch { return []; }
}

function ruta(root, id, nombre) {
  if (!NOMBRE_RE.test(String(nombre))) throw new cartera.CarteraError(400, "Nombre de informe no válido");
  return path.join(dirDe(root, nodoDe(root, id).nodo), nombre);
}

export function leer(root = ROOT, id, nombre) {
  try { return fs.readFileSync(ruta(root, id, nombre), "utf8"); } catch (e) { throw e.status ? e : new cartera.CarteraError(404, `No existe el informe ${nombre}`); }
}

/** Guarda un informe nuevo (nunca pisa otro del mismo día: añade -2, -3…) o, con `nombre`, los cambios en uno. */
export function guardar(root = ROOT, id, texto, { nombre, ahora = Date.now() } = {}) {
  const t = String(texto || "").trim();
  if (!t) throw new cartera.CarteraError(400, "El informe está vacío");
  if (t.length > 200000) throw new cartera.CarteraError(400, "El informe es demasiado largo");
  let n = nombre;
  if (!n) {
    const base = `${dia(ahora)}-informe`;
    const hay = listar(root, id);
    n = `${base}.md`;
    for (let i = 2; hay.includes(n); i++) n = `${base}-${i}.md`;
  } else leer(root, id, n);
  const f = ruta(root, id, n);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, t + "\n");
  return { nombre: n, texto: t + "\n" };
}

export function borrar(root = ROOT, id, nombre) {
  leer(root, id, nombre);
  fs.rmSync(ruta(root, id, nombre));
  return { borrado: nombre };
}
