// «Mi semana»: lo que requiere atención en toda la cartera y lo que ha pasado en los últimos 7 días, a partir de las
// fotos locales del espejo, la memoria y los cambios. No consulta ningún sistema.
import { ROOT } from "./root.mjs";
import * as cartera from "./cartera.mjs";
import * as espejo from "./espejo.mjs";
import * as memoria from "./memoria.mjs";
import * as cambios from "./cambios.mjs";
import * as raid from "./raid.mjs";
import { diasColor } from "./app-auto.mjs";
import { BLOQUEADA, calcular, evolucion, porPersona } from "./metricas.mjs";

const DIA = 864e5;
const FOTO_VIEJA_H = 24;

export function miSemana(root = ROOT, ahora = Date.now()) {
  const desde = ahora - 7 * DIA;
  const reciente = (f) => !!f && Date.parse(f) >= desde;
  const arbol = cartera.cargar(root);
  const nodos = [...arbol.nodos.values()].filter((n) => !n.ejemplo);
  const avisos = [];
  const fotos = [];
  const bloqueosNuevos = [];
  const cambiosEstado = [];
  for (const n of nodos.filter((x) => x.tipo === "proyecto")) {
    const ambito = cartera.ambitoTrabajo(arbol, n.id);
    const { estado, elementos } = espejo.leer(root, n);
    if (ambito.incompleto) avisos.push({ id: n.id, proyecto: n.nombre, aviso: ambito.incompleto });
    else if (!estado?.sincronizado) avisos.push({ id: n.id, proyecto: n.nombre, aviso: estado?.error || "Sin foto todavía: sincronízalo desde su ficha" });
    else if (estado.error) avisos.push({ id: n.id, proyecto: n.nombre, aviso: `La última sincronización falló: ${estado.error}` });
    else if (ahora - Date.parse(estado.sincronizado) > FOTO_VIEJA_H * 3600e3) avisos.push({ id: n.id, proyecto: n.nombre, aviso: `La foto tiene más de ${FOTO_VIEJA_H} horas` });
    if (!estado?.sincronizado) continue;
    fotos.push(espejo.fotos(root, arbol, n.id)[0]);
    for (const x of estado.novedades.filter((v) => reciente(v.cuando))) {
      const item = { id: n.id, proyecto: n.nombre, ...x };
      if (BLOQUEADA.test(x.que.split("→")[1] ?? "")) bloqueosNuevos.push(item);
      else if (x.que.includes("→")) cambiosEstado.push(item);
    }
  }
  const m = calcular(fotos, ahora, diasColor(root));
  const deSemana = (campo, extra = () => true) => fotos.flatMap((p) => p.elementos.filter((e) => e.tipo !== "epica" && reciente(e[campo]) && extra(e))
    .map((e) => ({ id: p.id, proyecto: p.nombre, clave: e.clave, titulo: e.titulo, url: e.url, cuando: e[campo], responsable: e.responsable?.nombre ?? null })))
    .sort((a, b) => b.cuando.localeCompare(a.cuando));
  const cerradas = deSemana("resuelto", (e) => e.estado === "hecho");
  const nuevas = deSemana("creado");
  const ev = evolucion(fotos, ahora);
  const porProyecto = m.proyectos.map((p) => ({
    cambio: ev.cambios.find((c) => c.id === p.id)?.cambio ?? null,
    id: p.id, nombre: p.nombre, sincronizado: p.sincronizado, avance: p.avance, bloqueadas: p.bloqueadas, paradas: p.paradas, bloqueadasLargas: p.bloqueadasLargas, paradasLargas: p.paradasLargas,
    cerradas: cerradas.filter((x) => x.id === p.id).length, nuevas: nuevas.filter((x) => x.id === p.id).length,
  }));
  const notas = nodos.flatMap((n) => memoria.listar(root, n).filter((x) => Date.parse(x.fecha) >= desde - DIA).map((x) => ({ id: n.id, de: n.nombre, fecha: x.fecha, titulo: x.titulo })))
    .sort((a, b) => b.fecha.localeCompare(a.fecha));
  const porRevisar = cambios.listChanges(root).filter((c) => c.state === "review").map((c) => ({ id: c.id, titulo: c.title }));
  const registro = raid.listar(root, undefined, { ahora, avisos });
  const riesgos = {
    propuestos: registro.filter((e) => e.estado === "propuesto").length,
    porAceptar: registro.filter((e) => e.estado === "propuesto").slice(0, 10),
    vencidas: registro.filter((e) => e.vencida),
    sinAccion: registro.filter((e) => e.sinAccion && !e.vencida),
  };
  return {
    riesgos, desde: new Date(desde).toISOString(), diasParada: m.diasParada, diasColor: m.diasColor, cambioTotal: ev.cambioTotal, proyectos: porProyecto, atencion: m.atencion, porPersona: porPersona(m.atencion),
    bloqueosNuevos, cambiosEstado, cerradas, nuevas, notas, porRevisar, avisos,
  };
}
