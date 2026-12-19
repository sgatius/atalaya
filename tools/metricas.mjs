// Métricas de un grupo (o proyecto) calculadas sobre las fotos locales del espejo, con el modelo común de trabajo.
// Las épicas no cuentan como trabajo: agrupan. Sin estimaciones, todo se mide en número de elementos.
const DIA = 864e5;
export const DIAS_PARADA = 14;
// Días sin cambios a partir de los que se marcan en color, si no se pasan los de los ajustes
const DIAS_COLOR = { bloqueada: 7, parada: 28 };
const SEMANAS = 12;
// Por el nombre del estado o la etiqueta. «Desbloqueada» no está bloqueada y «Previsto» no está en revisión.
export const BLOQUEADA = /(?<!un|des)(block|bloque)|imped/i;
const REVISION = /(?<![a-záéíóú])(revis|review)|codereview/i;

const abierta = (e) => e.estado === "por-hacer" || e.estado === "en-curso";
const diasSin = (e, ahora) => (e.actualizado ? Math.floor((ahora - Date.parse(e.actualizado)) / DIA) : 0);
const bloqueada = (e) => abierta(e) && (BLOQUEADA.test(e.estadoNativo || "") || (e.etiquetas || []).some((t) => BLOQUEADA.test(t)));
const parada = (e, ahora) => e.estado === "en-curso" && !bloqueada(e) && diasSin(e, ahora) >= DIAS_PARADA;
const puntos = (xs) => xs.reduce((s, e) => s + (e.estimacion ?? 0), 0);
const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);
const reciente = (f, ahora) => !!f && ahora - Date.parse(f) < 28 * DIA;

function fila(elementos, ahora, color = DIAS_COLOR) {
  const trabajo = elementos.filter((e) => e.tipo !== "epica");
  const vivas = trabajo.filter((e) => e.estado !== "cancelado");
  const hechas = vivas.filter((e) => e.estado === "hecho");
  const conPuntos = vivas.filter((e) => e.estimacion != null);
  return {
    total: vivas.length, hechas: hechas.length, avance: pct(hechas.length, vivas.length),
    bloqueadas: vivas.filter(bloqueada).length, enRevision: vivas.filter((e) => abierta(e) && REVISION.test(e.estadoNativo || "")).length,
    paradas: vivas.filter((e) => parada(e, ahora)).length,
    bloqueadasLargas: vivas.filter((e) => bloqueada(e) && diasSin(e, ahora) >= color.bloqueada).length,
    paradasLargas: vivas.filter((e) => parada(e, ahora) && diasSin(e, ahora) >= color.parada).length,
    cerradas28: hechas.filter((e) => reciente(e.resuelto, ahora)).length, nuevas28: trabajo.filter((e) => reciente(e.creado, ahora)).length,
    puntos: puntos(conPuntos), puntosHechos: puntos(conPuntos.filter((e) => e.estado === "hecho")), conPuntos: conPuntos.length,
    avancePuntos: pct(puntos(conPuntos.filter((e) => e.estado === "hecho")), puntos(conPuntos)),
  };
}

/** Lunes (UTC) de la semana de una fecha. */
const lunes = (t) => { const d = new Date(t); d.setUTCHours(0, 0, 0, 0); return d.getTime() - ((d.getUTCDay() + 6) % 7) * DIA; };

function ritmo(todos, ahora) {
  const primera = lunes(ahora) - (SEMANAS - 1) * 7 * DIA;
  const semanas = Array.from({ length: SEMANAS }, (_, i) => ({ semana: new Date(primera + i * 7 * DIA).toISOString().slice(0, 10), creadas: 0, cerradas: 0 }));
  const sumar = (fecha, k) => { if (!fecha) return; const i = Math.round((lunes(Date.parse(fecha)) - primera) / (7 * DIA)); if (semanas[i]) semanas[i][k]++; };
  for (const e of todos) {
    if (e.tipo === "epica") continue;
    sumar(e.creado, "creadas");
    if (e.estado === "hecho") sumar(e.resuelto, "cerradas");
  }
  return semanas;
}

function epicas(proyecto, elementos) {
  const propias = new Map(elementos.filter((e) => e.tipo === "epica").map((e) => [e.clave, { proyecto, clave: e.clave, titulo: e.titulo, url: e.url, hijas: [] }]));
  for (const e of elementos) {
    if (e.tipo === "epica" || e.padre?.tipo !== "epica") continue;
    if (!propias.has(e.padre.clave)) propias.set(e.padre.clave, { proyecto, clave: e.padre.clave, titulo: e.padre.titulo, url: null, hijas: [] });
    propias.get(e.padre.clave).hijas.push(e);
  }
  return [...propias.values()].filter((x) => x.hijas.some((h) => h.estado !== "cancelado")).map(({ hijas, ...x }) => {
    const f = fila(hijas, 0);
    return { ...x, total: f.total, hechas: f.hechas, avance: f.avance, bloqueadas: f.bloqueadas, puntos: f.puntos, puntosHechos: f.puntosHechos };
  });
}

/** `proyectos`: [{ id, nombre, sincronizado, elementos }]. Los que no tienen foto se listan aparte. */
export function calcular(proyectos, ahora = Date.now(), color = DIAS_COLOR) {
  const con = proyectos.filter((p) => p.sincronizado);
  const todos = con.flatMap((p) => p.elementos);
  return {
    diasParada: DIAS_PARADA,
    diasColor: color,
    proyectos: con.map((p) => ({ id: p.id, nombre: p.nombre, sincronizado: p.sincronizado, ...fila(p.elementos, ahora, color) })),
    total: fila(todos, ahora, color),
    sinFoto: proyectos.filter((p) => !p.sincronizado).map((p) => p.nombre),
    atencion: con.flatMap((p) => p.elementos.filter((e) => e.tipo !== "epica" && (bloqueada(e) || parada(e, ahora)))
      .map((e) => ({ proyecto: p.nombre, clave: e.clave, titulo: e.titulo, url: e.url, motivo: bloqueada(e) ? "bloqueada" : "parada", estado: e.estadoNativo, responsable: e.responsable?.nombre ?? null, dias: diasSin(e, ahora) })))
      .sort((a, b) => (a.motivo === b.motivo ? b.dias - a.dias : a.motivo === "bloqueada" ? -1 : 1)),
    ritmo: ritmo(todos, ahora),
    epicas: con.flatMap((p) => epicas(p.nombre, p.elementos)),
  };
}

/** Las cifras que se guardan cada día de un proyecto (una línea por día en su histórico). */
export function cifras(elementos, ahora = Date.now()) {
  const f = fila(elementos, ahora);
  return { total: f.total, hechas: f.hechas, bloqueadas: f.bloqueadas, enRevision: f.enRevision, paradas: f.paradas, puntos: f.puntos, puntosHechos: f.puntosHechos };
}

const VARIAN = ["hechas", "total", "bloqueadas", "enRevision", "paradas", "puntosHechos"];
const diaDe = (t) => new Date(t).toISOString().slice(0, 10);

/** Cifras guardadas de un proyecto en su último día dentro del rango (null si no hay). */
const hasta = (historico, dia, desde = "") => [...historico].reverse().find((h) => h.dia <= dia && h.dia >= desde) ?? null;

/**
 * Evolución de 12 semanas de unos proyectos ([{ id, nombre, sincronizado, elementos, historico }]).
 * total y hechas se reconstruyen con las fechas de creación y cierre (aproximado: no sabe cuándo se descartó algo);
 * bloqueadas, en revisión y paradas solo existen desde que se guardan (null antes).
 * `cambio`: diferencia de cada proyecto y del conjunto frente a hace una semana (null si no hay foto de entonces).
 */
export function evolucion(proyectos, ahora = Date.now()) {
  const con = proyectos.filter((p) => p.sincronizado);
  const trabajo = con.flatMap((p) => p.elementos.filter((e) => e.tipo !== "epica" && e.estado !== "cancelado"));
  const primera = lunes(ahora) - (SEMANAS - 1) * 7 * DIA;
  const semanas = Array.from({ length: SEMANAS }, (_, i) => {
    const inicio = primera + i * 7 * DIA;
    const fin = Math.min(inicio + 7 * DIA - 1, ahora);
    const filas = con.map((p) => hasta(p.historico ?? [], diaDe(fin)));
    const suma = (k) => (con.length && filas.every(Boolean) ? filas.reduce((s, f) => s + f[k], 0) : null);
    return {
      semana: diaDe(inicio),
      total: trabajo.filter((e) => e.creado && Date.parse(e.creado) <= fin).length,
      hechas: trabajo.filter((e) => e.estado === "hecho" && e.resuelto && Date.parse(e.resuelto) <= fin).length,
      bloqueadas: suma("bloqueadas"), enRevision: suma("enRevision"), paradas: suma("paradas"),
    };
  });
  const cambios = con.map((p) => {
    const antes = hasta(p.historico ?? [], diaDe(ahora - 7 * DIA), diaDe(ahora - 14 * DIA));
    const hoy = cifras(p.elementos, ahora);
    return { id: p.id, nombre: p.nombre, desde: antes?.dia ?? null, cambio: antes ? Object.fromEntries(VARIAN.map((k) => [k, hoy[k] - antes[k]])) : null };
  });
  const cambioTotal = cambios.length && cambios.every((c) => c.cambio) ? Object.fromEntries(VARIAN.map((k) => [k, cambios.reduce((s, c) => s + c.cambio[k], 0)])) : null;
  return { semanas, cambios, cambioTotal, desde: con.map((p) => p.historico?.[0]?.dia).filter(Boolean).sort()[0] ?? null };
}

/** Cuántas de las que requieren atención tiene cada persona, de más a menos. */
export function porPersona(atencion) {
  const n = new Map();
  for (const x of atencion) n.set(x.responsable, (n.get(x.responsable) ?? 0) + 1);
  return [...n].map(([nombre, cuantas]) => ({ nombre, cuantas })).sort((a, b) => b.cuantas - a.cuantas).slice(0, 10);
}

/** Para la pantalla: las primeras de «requiere atención» y cuántas hay de cada motivo. */
export function recortar(m, max = 200) {
  return { ...m, porPersona: porPersona(m.atencion), atencion: m.atencion.slice(0, max), atencionTotal: { bloqueada: m.atencion.filter((x) => x.motivo === "bloqueada").length, parada: m.atencion.filter((x) => x.motivo === "parada").length } };
}
