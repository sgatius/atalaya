import * as cartera from "../../../tools/cartera.mjs";
import * as gestion from "../../../tools/gestion.mjs";
import * as campos from "../../../tools/campos.mjs";
import * as memoria from "../../../tools/memoria.mjs";
import { HttpError } from "../errores.mjs";

export function rutasCartera({ ruta, root }) {
  // ---------- cartera ----------
  try { cartera.escribirIndice(root); } catch {}
  ruta("GET", "/api/cartera", () => ({ ...cartera.arbolPlano(cartera.cargar(root)), contexto: cartera.leerContexto(root) }));
  ruta("GET", "/api/nodo/:id", ({ p }) => {
    const arbol = cartera.cargar(root);
    if (!arbol.nodos.has(p.id)) throw new HttpError(404, `No existe el nodo ${p.id}`);
    const e = cartera.efectivo(arbol, p.id);
    const ambito = cartera.ambitoTrabajo(arbol, p.id);
    const hijos = e.hijos.map((h) => { const a = cartera.ambitoTrabajo(arbol, h); return { id: h, nombre: arbol.nodos.get(h).nombre, tipo: arbol.nodos.get(h).tipo, ambito: a?.descripcion ?? null, incompleto: a?.incompleto ?? null }; });
    const sistema = ambito?.sistema ? gestion.estadoSistema(root, ambito.sistema) : null;
    const cat = ambito?.contenedor ? campos.cargar(root, { conexion: ambito.conexion, contenedor: ambito.contenedor }) : null;
    return { ...e, hijos, ambito, sistema, memoria: memoria.listar(root, e), catalogoCampos: cat ? { fichero: cat.fichero, campos: cat.campos.length, actualizado: cat.actualizado ?? null } : null };
  });
}
