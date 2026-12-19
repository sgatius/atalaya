import * as cartera from "../../../tools/cartera.mjs";
import * as conexiones from "../../../tools/conexiones.mjs";
import * as gestion from "../../../tools/gestion.mjs";
import * as campos from "../../../tools/campos.mjs";
import { llamarAdaptador } from "../../../tools/llamar-adaptador.mjs";
import { HttpError } from "../errores.mjs";

export function rutasConexiones({ ruta, root }) {
  // ---------- conexiones con sistemas de gestión ----------
  const usosDe = (arbol, id) => [...arbol.nodos.values()].filter((n) => n.trabajo?.conexion === id).map((n) => n.nombre);
  ruta("GET", "/api/conexiones", () => {
    const cats = campos.lista(root);
    const arbol = cartera.cargar(root);
    return {
      conexiones: conexiones.lista(root).map((c) => ({ ...c, sistemaEstado: gestion.estadoSistema(root, c.sistema), catalogos: cats.filter((x) => x.conexion === c.id), usadaEn: usosDe(arbol, c.id) })),
      adaptadores: gestion.adaptadores(root).map(({ prefijo: _p, capacidades: _c, ...a }) => a),
    };
  });
  // Listas del sistema de una conexión (espacios, épicas, tableros…). Si no hay sesión, lo dice para pedir el login.
  const consultarSistema = async (id, accion, args) => {
    const c = conexiones.obtener(root, id);
    if (!c) throw new HttpError(404, `No existe la conexión ${id}`);
    const s = gestion.estadoSistema(root, c.sistema);
    if (!s.listo) return { estado: "sin-plugin", mensaje: s.aviso, plugin: s.plugin };
    try {
      const sesion = await llamarAdaptador(root, s.plugin, `${s.prefijo}sesion`);
      if (!sesion.valida && sesion.sinConexion) return { estado: "error", mensaje: `No se llega a ${c.nombre} (¿red o VPN?)`, plugin: s.plugin };
      if (!sesion.valida) return { estado: "sin-sesion", mensaje: `No hay sesión iniciada en ${c.nombre}`, plugin: s.plugin };
      return { estado: "ok", plugin: s.plugin, ...(await llamarAdaptador(root, s.plugin, `${s.prefijo}${accion}`, args)) };
    } catch (e) {
      return { estado: "error", mensaje: e.message, plugin: s.plugin };
    }
  };
  ruta("GET", "/api/conexiones/:id/contenedores", ({ p }) => consultarSistema(p.id, "contenedores", {}));
  ruta("GET", "/api/conexiones/:id/valores", ({ p, q }) => consultarSistema(p.id, "valores", {
    por: q.get("por") || "", ...(q.get("contenedor") ? { contenedor: q.get("contenedor") } : {}), ...(q.get("texto") ? { texto: q.get("texto") } : {}),
  }));
  ruta("PUT", "/api/conexiones/:id", ({ p, body }) => {
    const c = conexiones.guardar(root, p.id, body || {});
    const a = gestion.adaptadorPara(root, c.sistema);
    if (a) gestion.rellenarUrl(root, a.plugin);
    return c;
  });
  ruta("DELETE", "/api/conexiones/:id", ({ p }) => {
    const usos = usosDe(cartera.cargar(root), p.id);
    if (usos.length) throw new HttpError(409, `La usan ${usos.join(", ")}: cámbiales antes la conexión`);
    return conexiones.quitar(root, p.id);
  });
}
