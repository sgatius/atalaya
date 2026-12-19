// Espejo de solo lectura de cada proyecto: una foto local de su ámbito en el sistema de gestión (cartera/<ruta>/espejo/),
// que se refresca cada cierto tiempo. No escribe nada en el sistema. Va con el nodo al moverlo o eliminarlo.
import { dia } from "./fechas.mjs";
import fs from "node:fs";
import path from "node:path";
import { ROOT, pmDir } from "./root.mjs";
import * as cartera from "./cartera.mjs";
import * as conexiones from "./conexiones.mjs";
import * as gestion from "./gestion.mjs";
import { llamarAdaptador } from "./llamar-adaptador.mjs";
import { cifras } from "./metricas.mjs";
import { escribirAtomico as escribir } from "./ficheros.mjs";

export const INTERVALOS = [15, 30, 60, 240];
const MAX = 2000;
// Entre completas, solo se pide lo cambiado: lo que sale del ámbito (o se borra) se ve en la completa de cada día
const COMPLETA_CADA_MS = 24 * 3600e3;
const MARGEN_MIN = 10;
const NOMBRE_ESTADO = { "por-hacer": "Por hacer", "en-curso": "En curso", hecho: "Hecho", cancelado: "Cancelado" };

const ajustesFile = (root) => path.join(pmDir(root), "espejo.json");
const leerJson = (f, def) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return def; } };

/** Apagado por defecto: consultar el sistema del cliente de forma periódica lo decide el PM. */
export function ajustes(root = ROOT) {
  const a = leerJson(ajustesFile(root), {});
  return { activo: a.activo === true, minutos: INTERVALOS.includes(a.minutos) ? a.minutos : 30 };
}
export function guardarAjustes(root = ROOT, cambios = {}) {
  const a = ajustes(root);
  const n = { activo: typeof cambios.activo === "boolean" ? cambios.activo : a.activo, minutos: INTERVALOS.includes(Number(cambios.minutos)) ? Number(cambios.minutos) : a.minutos };
  escribir(ajustesFile(root), JSON.stringify(n, null, 2) + "\n");
  return n;
}

const dirDe = (root, nodo) => path.join(cartera.carteraDir(root), ...nodo.ruta.split("/"), "espejo");
// Las fotos pesan alrededor de 1 MB por cada 1000 issues: no se releen mientras el fichero no cambie
const leidas = new Map(); // fichero → { marca, datos }
function leerFoto(f) {
  let s;
  try { s = fs.statSync(f); } catch { leidas.delete(f); return []; }
  const marca = `${s.mtimeMs}-${s.size}`;
  const c = leidas.get(f);
  if (c?.marca === marca) return c.datos;
  const datos = leerJson(f, []);
  if (leidas.size > 200) leidas.clear();
  leidas.set(f, { marca, datos });
  return datos;
}

/** { estado, elementos } del espejo de un proyecto; estado null si nunca se ha sincronizado. */
export function leer(root = ROOT, nodo) {
  return { estado: leerJson(path.join(dirDe(root, nodo), "estado.json"), null), elementos: leerFoto(path.join(dirDe(root, nodo), "elementos.json")) };
}
export const contar = (elementos) => Object.fromEntries(Object.keys(NOMBRE_ESTADO).map((e) => [e, elementos.filter((x) => x.estado === e).length]));

const historicoFile = (dir) => path.join(dir, "historico.json");
/** Guarda las cifras de hoy (la última del día manda). Si cambia el ámbito, el historial empieza de nuevo. */
function anotar(dir, previo, mismoAmbito, elementos, cuando) {
  const hoy = dia(cuando);
  const nuevoAmbito = !!previo.estado?.ambito && !mismoAmbito;
  let h = nuevoAmbito ? [] : leerJson(historicoFile(dir), null);
  // Un historial dañado no se puede recalcular: se aparta antes de empezar otro
  if (h === null && fs.existsSync(historicoFile(dir))) fs.renameSync(historicoFile(dir), `${historicoFile(dir)}.roto-${cuando.getTime()}`);
  h ??= [];
  // La primera vez se aprovecha la foto que ya había, para no perder ese día
  const anterior = previo.estado?.sincronizado;
  if (!h.length && !nuevoAmbito && anterior && dia(anterior) < hoy) h = [{ dia: dia(anterior), ...cifras(previo.elementos, Date.parse(anterior)) }];
  h = [...h.filter((x) => x.dia !== hoy), { dia: hoy, ...cifras(elementos, cuando.getTime()) }].slice(-800);
  escribir(historicoFile(dir), JSON.stringify(h) + "\n");
}

/** Fotos de los proyectos de un nodo (él mismo si es proyecto), para las métricas. */
export function fotos(root, arbol, id) {
  const ids = arbol.nodos.get(id).tipo === "proyecto" ? [id] : cartera.descendientes(arbol, id).filter((h) => arbol.nodos.get(h).tipo === "proyecto");
  return ids.map((h) => { const n = arbol.nodos.get(h);
    const f = leer(root, n);
    let historico = leerJson(historicoFile(dirDe(root, n)), []);
    const s = f.estado?.sincronizado ?? null;
    if (!historico.length && s) historico = [{ dia: dia(s), ...cifras(f.elementos, Date.parse(s)) }];
    return { id: h, nombre: n.nombre, sincronizado: s, elementos: f.elementos, historico };
  });
}

/** Qué ha cambiado entre dos fotos. */
export function novedades(antes, ahora, cuando) {
  const previo = new Map(antes.map((e) => [e.clave, e]));
  const out = [];
  for (const e of ahora) {
    const p = previo.get(e.clave);
    if (!p) out.push({ cuando, clave: e.clave, titulo: e.titulo, que: "nuevo en el ámbito" });
    else if (p.estadoNativo !== e.estadoNativo) out.push({ cuando, clave: e.clave, titulo: e.titulo, que: `${p.estadoNativo} → ${e.estadoNativo}` });
    else if ((p.responsable?.nombre ?? "") !== (e.responsable?.nombre ?? "")) out.push({ cuando, clave: e.clave, titulo: e.titulo, que: `responsable: ${e.responsable?.nombre ?? "sin asignar"}` });
    previo.delete(e.clave);
  }
  for (const p of previo.values()) out.push({ cuando, clave: p.clave, titulo: p.titulo, que: "ya no está en el ámbito" });
  return out;
}

function resumenMd(nodo, ambito, estado, elementos) {
  const c = contar(elementos);
  const linea = (e) => `- ${e.clave} (${e.estadoNativo}${e.responsable ? `, ${e.responsable.nombre}` : ""}): ${e.titulo}`;
  return [`# Espejo de ${nodo.nombre}`, "", `${ambito.descripcion}. Sincronizado: ${estado.sincronizado}. Solo lectura.`, "",
    Object.entries(c).map(([k, n]) => `${NOMBRE_ESTADO[k]}: ${n}`).join(" · "), "", "## En curso", "",
    ...elementos.filter((e) => e.estado === "en-curso").map(linea), "", "## Últimas novedades", "",
    ...estado.novedades.slice(0, 30).map((n) => `- ${n.cuando.slice(0, 16).replace("T", " ")} ${n.clave}: ${n.que}`), ""].join("\n");
}

/** Trae la foto de un proyecto (entera, o solo lo cambiado desde la anterior si `completa` es false). No lanza: el fallo queda en estado.error y se conserva la foto anterior. */
export async function sincronizar(root = ROOT, nodoId, { llamar = llamarAdaptador, ahora = () => new Date(), completa = false } = {}) {
  const arbol = cartera.cargar(root);
  const nodo = arbol.nodos.get(nodoId);
  if (!nodo || nodo.tipo !== "proyecto") throw new cartera.CarteraError(404, "Solo se sincronizan proyectos");
  const ambito = cartera.ambitoTrabajo(arbol, nodoId);
  const dir = dirDe(root, nodo);
  const previo = leer(root, nodo);
  const intento = ahora().toISOString();
  // El proyecto puede haberse movido o eliminado mientras se consultaba: no se recrea su carpeta
  const sigue = () => cartera.cargar(root).nodos.get(nodoId)?.ruta === nodo.ruta;
  const fallo = (error) => {
    const estado = { ...(previo.estado ?? { sincronizado: null, novedades: [] }), intento, error };
    if (!sigue()) return estado;
    escribir(path.join(dir, "estado.json"), JSON.stringify(estado, null, 2) + "\n");
    return estado;
  };
  if (ambito.incompleto) return fallo(ambito.incompleto);
  const s = gestion.estadoSistema(root, conexiones.obtener(root, ambito.conexion).sistema);
  if (!s.listo) return fallo(s.aviso);
  try {
    // Se comprueba antes la sesión: así una sincronización en segundo plano nunca abre el navegador
    const sesion = await llamar(root, s.plugin, `${s.prefijo}sesion`);
    if (!sesion.valida && sesion.sinConexion) return fallo(`No se llega al sistema (¿red o VPN?)${sesion.mensaje ? `: ${sesion.mensaje}` : ""}`.slice(0, 300));
    if (!sesion.valida) return fallo("No hay sesión iniciada: inicia sesión (Plugins → Configurar → Guardar y probar)");
    const consulta = Object.fromEntries(Object.entries({ contenedor: ambito.contenedor, por: ambito.por, valores: ambito.valores, consulta: ambito.consulta }).filter(([, v]) => v));
    const buscar = (extra) => llamar(root, s.plugin, `${s.prefijo}buscar`, { ambito: consulta, completo: true, max: MAX, ...extra }, { timeout: 5 * 60 * 1000 });
    const mismoAmbito = previo.estado?.ambito === ambito.descripcion;
    const pedido = JSON.stringify(consulta);
    const e = previo.estado;
    const parcial = !completa && e?.completa && e.pedido === pedido && !e.truncado && previo.elementos.length > 0 && Date.parse(intento) - Date.parse(e.completa) < COMPLETA_CADA_MS;
    let r = await buscar(parcial ? { desdeMinutos: Math.ceil((Date.parse(intento) - Date.parse(e.sincronizado)) / 60000) + MARGEN_MIN } : {});
    // Un adaptador que no sabe filtrar por fecha no marca `incremental`: lo que devuelve ya es la foto entera
    let incremental = parcial && r.incremental === true;
    if (incremental) {
      const cambiadas = new Set(r.elementos.map((x) => x.clave));
      const unidas = [...r.elementos, ...previo.elementos.filter((x) => !cambiadas.has(x.clave))];
      if (r.truncado || unidas.length > MAX) { r = await buscar({}); incremental = false; }
      else r = { elementos: unidas, truncado: false };
    }
    const nuevas = mismoAmbito && previo.estado?.sincronizado ? novedades(previo.elementos, r.elementos, intento) : [];
    const estado = { sincronizado: intento, completa: incremental ? e.completa : intento, pedido, intento, error: null, ambito: ambito.descripcion, total: r.elementos.length, truncado: !!r.truncado, novedades: [...nuevas, ...(mismoAmbito ? previo.estado?.novedades ?? [] : [])].slice(0, 200) };
    if (!sigue()) return estado;
    anotar(dir, previo, mismoAmbito, r.elementos, ahora());
    escribir(path.join(dir, "elementos.json"), JSON.stringify(r.elementos) + "\n");
    escribir(path.join(dir, "estado.json"), JSON.stringify(estado, null, 2) + "\n");
    escribir(path.join(dir, "RESUMEN.md"), resumenMd(nodo, ambito, estado, r.elementos));
    return estado;
  } catch (e) {
    return fallo(e.message.split("\n")[0].slice(0, 300));
  }
}

/** Proyectos cuya foto ha caducado. */
export function pendientes(root = ROOT, ahora = Date.now()) {
  const a = ajustes(root);
  if (!a.activo) return [];
  const arbol = cartera.cargar(root);
  return [...arbol.nodos.values()].filter((n) => n.tipo === "proyecto" && !n.ejemplo && !cartera.ambitoTrabajo(arbol, n.id).incompleto)
    .filter((n) => { const t = leer(root, n).estado?.intento; return !t || ahora - Date.parse(t) >= a.minutos * 60000; })
    .map((n) => n.id);
}

/** Revisa cada minuto y sincroniza lo caducado, de uno en uno. Devuelve la función para pararlo. */
export function programar(root = ROOT, opts = {}) {
  let ocupado = false;
  const vuelta = async () => {
    if (ocupado) return;
    ocupado = true;
    try { for (const id of pendientes(root)) await sincronizar(root, id, opts); } catch (e) { console.error(`espejo: ${e.message}`); } finally { ocupado = false; }
  };
  const t = setInterval(vuelta, opts.cadaMs ?? 60000);
  t.unref?.();
  return () => clearInterval(t);
}
