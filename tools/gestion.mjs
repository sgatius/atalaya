// Contrato de gestión v1 (docs/contrato-gestion.md): qué plugins son adaptadores de un sistema de gestión de trabajo
// (Jira, Azure DevOps, GitLab…) y cómo se llaman sus herramientas. El núcleo de Atalaya solo conoce este contrato.
import { ROOT } from "./root.mjs";
import * as plugins from "./plugins.mjs";
import * as conexiones from "./conexiones.mjs";

export const CONTRATO = 1;
export const ACCIONES = ["sesion", "buscar", "detalle", "crear", "actualizar", "comentar", "estados", "cambiar_estado", "iteraciones", "metadatos", "contenedores", "valores"];
export const TIPOS = ["epica", "historia", "tarea", "defecto", "subtarea", "otro"];
export const ESTADOS = ["por-hacer", "en-curso", "hecho", "cancelado"];
export const AMBITO_POR = ["todo", "epicas", "etiquetas", "area", "hito", "tablero", "consulta"];

/** Prefijo de las herramientas del contrato de un plugin: «<id con _>_trabajo_» salvo que el manifiesto diga otro. */
export const prefijoDe = (m) => m.gestion?.prefijo || `${String(m.id).replace(/-/g, "_")}_trabajo_`;

/** Errores de forma del bloque `gestion` de un manifiesto (vacío si no lo tiene o es correcto). */
export function validarGestion(m) {
  const g = m?.gestion;
  if (g === undefined) return [];
  const e = [];
  if (!g || typeof g !== "object") return ["gestion debe ser un objeto"];
  if (g.contrato !== CONTRATO) e.push(`gestion.contrato debe ser ${CONTRATO}`);
  if (!/^[a-z][a-z0-9-]{1,31}$/.test(String(g.sistema || ""))) e.push("gestion.sistema obligatorio (minúsculas y guiones)");
  if (g.ambitoPor !== undefined && (!Array.isArray(g.ambitoPor) || g.ambitoPor.some((p) => !AMBITO_POR.includes(p)))) e.push(`gestion.ambitoPor solo admite ${AMBITO_POR.join(", ")}`);
  return e;
}

/** Adaptadores instalados: [{ plugin, nombrePlugin, sistema, nombre, contenedor, prefijo, capacidades, ambitoPor, estado }]. */
export function adaptadores(root = ROOT) {
  const out = [];
  for (const id of plugins.installedIds(root)) {
    let m;
    try { m = plugins.readManifest(root, id); } catch { continue; }
    if (!m.gestion || validarGestion(m).length) continue;
    let estado = "error";
    try { estado = plugins.getPlugin(root, id).status; } catch {}
    out.push({
      plugin: id, nombrePlugin: m.name, sistema: m.gestion.sistema, nombre: m.gestion.nombre || m.name, contenedor: m.gestion.contenedor || "proyecto",
      prefijo: prefijoDe(m), capacidades: m.gestion.capacidades || [], ambitoPor: m.gestion.ambitoPor || ["todo", "consulta"], estado,
      contenedorPatron: m.gestion.contenedorPatron || null, contenedorAyuda: m.gestion.contenedorAyuda || null,
    });
  }
  return out;
}

/** Adaptador para un sistema: el activo si lo hay; si no, el primero instalado (con su estado, para explicar qué falta). */
export function adaptadorPara(root = ROOT, sistema) {
  const todos = adaptadores(root).filter((a) => a.sistema === sistema);
  return todos.find((a) => a.estado === "active") || todos[0] || null;
}

export const ESTADO_PLUGIN = { active: "activo", inactive: "desactivado", unconfigured: "sin configurar", error: "con error" };

/**
 * Si un sistema se puede usar ya: { sistema, plugin, nombre, estado, listo, aviso? } (aviso dice qué falta: instalar,
 * activar o configurar su plugin). Lo usan pm-core (pm_nodo, pm_trabajo_*) y la app (ficha y primeros pasos).
 */
/**
 * Si el equipo ya tiene la URL de su sistema (config/conexiones.json), el plugin no se la vuelve a pedir al PM.
 * Solo rellena una URL obligatoria vacía y cuando hay una única conexión de ese sistema.
 */
export function rellenarUrl(root, id) {
  try {
    const m = plugins.readManifest(root, id);
    const campo = (m.config || []).find((f) => f.type === "url" && f.required && !f.secret);
    if (!m.gestion || !campo || plugins.readConfig(root, id).values?.[campo.key]) return false;
    const c = conexiones.unicaDe(root, m.gestion.sistema);
    if (!c?.url) return false;
    plugins.setConfig(root, id, { values: { [campo.key]: c.url } });
    return true;
  } catch { return false; }
}

export function estadoSistema(root = ROOT, sistema) {
  const a = adaptadorPara(root, sistema);
  if (!a) return { sistema, plugin: null, nombre: sistema, estado: null, listo: false, aviso: `No hay ningún plugin instalado para «${sistema}». Instálalo desde Atalaya → Plugins (Market).` };
  if (a.estado !== "active") {
    let falta = "";
    try { const p = plugins.getPlugin(root, a.plugin); if (p.missing?.length) falta = ` (falta ${p.fields.filter((f) => p.missing.includes(f.key)).map((f) => f.label).join(", ") || p.missing.join(", ")})`; } catch {}
    return { sistema, plugin: a.plugin, nombre: a.nombre, estado: a.estado, prefijo: a.prefijo, listo: false, aviso: `El plugin ${a.nombrePlugin} (${a.nombre}) está ${ESTADO_PLUGIN[a.estado] || a.estado}${falta}: actívalo y configúralo en Atalaya → Plugins.` };
  }
  return { sistema, plugin: a.plugin, nombre: a.nombre, estado: a.estado, prefijo: a.prefijo, listo: true };
}
