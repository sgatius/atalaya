import * as cartera from "../../../tools/cartera.mjs";
import * as borrado from "../../../tools/borrado.mjs";
import { HttpError } from "../errores.mjs";

export function rutasNodos({ ruta, root }) {
  ruta("PUT", "/api/contexto", ({ body }) => {
    if (body.nodo && !cartera.cargar(root).nodos.has(String(body.nodo))) throw new HttpError(404, `No existe el nodo ${body.nodo}`);
    return cartera.guardarContexto(root, body.nodo ? String(body.nodo) : null);
  });
  ruta("POST", "/api/cartera/ejemplo", () => ({ creados: cartera.crearEjemplo(root) }));
  ruta("POST", "/api/nodo", ({ body }) => cartera.crearNodo(root, body));
  ruta("PUT", "/api/nodo/:id", ({ p, body }) => cartera.actualizarNodo(root, p.id, body));
  ruta("POST", "/api/nodo/:id/mover", ({ p, body }) => cartera.moverNodo(root, p.id, body.padre || null));
  ruta("GET", "/api/nodo/:id/borrado", ({ p }) => borrado.previsualizar(root, p.id));
  ruta("DELETE", "/api/nodo/:id", ({ p, q }) => (q.get("definitivo") === "1"
    ? borrado.definitivo(root, p.id, { conHijos: q.get("conHijos") === "1" })
    : cartera.eliminarNodo(root, p.id, { conHijos: q.get("conHijos") === "1" })));
  ruta("DELETE", "/api/papelera/:entrada", ({ p }) => borrado.dePapelera(root, p.entrada));
  ruta("POST", "/api/cartera/vaciar-ejemplo", () => cartera.vaciarEjemplo(root));
  ruta("GET", "/api/papelera", () => ({ papelera: cartera.listarPapelera(root) }));
  ruta("POST", "/api/papelera/:entrada/restaurar", ({ p }) => cartera.restaurarNodo(root, p.entrada));
}
