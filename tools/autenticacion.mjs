// Estado de la sesión con cada sistema de gestión que usan los grupos y proyectos de la cartera, para pedir el login
// cuando haga falta. Solo comprueba (no abre navegadores).
import { ROOT } from "./root.mjs";
import * as cartera from "./cartera.mjs";
import * as conexiones from "./conexiones.mjs";
import * as gestion from "./gestion.mjs";
import { llamarAdaptador } from "./llamar-adaptador.mjs";

/**
 * [{ conexion, nombre, plugin, usadaEn: [nombres], estado }] con estado: "ok" | "caducada" (hay que iniciar sesión) |
 * "sin-conexion" (no se llega al sistema: red o VPN) | "sin-plugin". Solo las conexiones que usa algún proyecto.
 */
export async function comprobar(root = ROOT, { llamar = llamarAdaptador } = {}) {
  const arbol = cartera.cargar(root);
  const usos = new Map();
  for (const n of arbol.nodos.values()) {
    if (n.tipo !== "proyecto" || n.ejemplo) continue;
    const id = cartera.ambitoTrabajo(arbol, n.id).conexion;
    if (id) usos.set(id, [...(usos.get(id) ?? []), n.nombre]);
  }
  const porPlugin = new Map(); // dos conexiones del mismo sistema comparten plugin: se comprueba una vez
  const out = [];
  for (const [id, usadaEn] of usos) {
    const c = conexiones.obtener(root, id);
    if (!c) continue;
    const s = gestion.estadoSistema(root, c.sistema);
    const base = { conexion: id, nombre: c.nombre, plugin: s.plugin ?? null, usadaEn };
    if (!s.listo) { out.push({ ...base, estado: "sin-plugin", mensaje: s.aviso }); continue; }
    if (!porPlugin.has(s.plugin)) {
      porPlugin.set(s.plugin, llamar(root, s.plugin, `${s.prefijo}sesion`)
        .then((r) => (r.valida ? { estado: "ok" } : r.sinConexion ? { estado: "sin-conexion", mensaje: r.mensaje } : { estado: "caducada", mensaje: r.mensaje }))
        .catch((e) => ({ estado: "sin-conexion", mensaje: e.message.split("\n")[0] })));
    }
    out.push({ ...base, ...(await porPlugin.get(s.plugin)) });
  }
  return out;
}
