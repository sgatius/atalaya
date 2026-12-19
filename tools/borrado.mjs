// Eliminación definitiva (sin papelera) de un grupo o proyecto y de todo lo que Atalaya guarda de él: su carpeta con
// configuración, memoria, espejo e historial de cifras; los cambios sobre sus issues; y lo suyo que hubiera en la
// papelera. No toca el sistema de gestión (Jira…) ni el registro de actividad.
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./root.mjs";
import * as cartera from "./cartera.mjs";
import * as espejo from "./espejo.mjs";
import * as memoria from "./memoria.mjs";
import * as cambios from "./cambios.mjs";

/** Borra una carpeta solo si está dentro de `base`. */
function borrarDentro(base, destino) {
  const b = path.resolve(base), d = path.resolve(destino);
  if (!d.startsWith(b + path.sep)) throw new cartera.CarteraError(400, "Ruta fuera de la cartera: no se borra");
  fs.rmSync(d, { recursive: true, force: true });
}

function alcance(root, id) {
  const arbol = cartera.cargar(root);
  const n = arbol.nodos.get(id);
  if (!n) throw new cartera.CarteraError(404, `No existe el nodo ${id}`);
  const ids = new Set([id, ...cartera.descendientes(arbol, id)]);
  const nodos = [...ids].map((x) => arbol.nodos.get(x));
  const claves = new Set(), deOtros = new Set();
  for (const x of arbol.nodos.values()) {
    if (x.tipo !== "proyecto") continue;
    for (const e of espejo.leer(root, x).elementos) (ids.has(x.id) ? claves : deOtros).add(e.clave);
  }
  // Un cambio se va con el proyecto si todas sus issues son suyas y de nadie más
  const suyos = cambios.listChanges(root).filter((c) => c.issues?.length && c.issues.every((k) => claves.has(k) && !deOtros.has(k)));
  const papelera = cartera.listarPapelera(root).filter((p) => ids.has(p.id) || ids.has(p.padre));
  return { n, nodos, claves, suyos, papelera };
}

/** Lo que se borraría. */
export function previsualizar(root = ROOT, id) {
  const { n, nodos, claves, suyos, papelera } = alcance(root, id);
  return {
    nombre: n.nombre, tipo: n.tipo,
    proyectos: nodos.filter((x) => x.tipo === "proyecto").map((x) => x.nombre),
    notas: nodos.reduce((s, x) => s + memoria.listar(root, x).length, 0), issuesEnEspejo: claves.size, cambios: suyos.length, enPapelera: papelera.length,
  };
}

export function definitivo(root = ROOT, id, { conHijos = false } = {}) {
  const resumen = previsualizar(root, id);
  const { n, nodos, suyos, papelera } = alcance(root, id);
  if (nodos.length > 1 && !conHijos) throw new cartera.CarteraError(409, `«${n.nombre}» contiene ${nodos.length - 1} elemento(s): confirma que quieres eliminarlo con todo su contenido`);
  for (const c of suyos) borrarDentro(path.join(root, "changes"), cambios.dir(c.id, root));
  for (const p of papelera) borrarDentro(cartera.papeleraDir(root), path.join(cartera.papeleraDir(root), p.entrada));
  borrarDentro(cartera.carteraDir(root), path.join(cartera.carteraDir(root), ...n.ruta.split("/")));
  const ctx = cartera.leerContexto(root);
  if (ctx?.nodo && nodos.some((x) => x.id === ctx.nodo)) cartera.guardarContexto(root, null);
  cartera.escribirIndice(root);
  return resumen;
}

export function dePapelera(root = ROOT, entrada) {
  const e = cartera.listarPapelera(root).find((x) => x.entrada === entrada);
  if (!e) throw new cartera.CarteraError(404, `No está en la papelera: ${entrada}`);
  borrarDentro(cartera.papeleraDir(root), path.join(cartera.papeleraDir(root), e.entrada));
  return { nombre: e.nombre };
}
