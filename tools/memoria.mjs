// Memoria de cada grupo o proyecto: notas pequeñas en markdown dentro de su carpeta (cartera/<ruta>/memoria/). Viajan
// con el nodo al moverlo y van con él a la papelera, así que lo eliminado deja de existir para Claude.
import { dia } from "./fechas.mjs";
import { findSecrets } from "./secret-patterns.mjs";
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./root.mjs";
import * as cartera from "./cartera.mjs";

const MAX_NOTA = 4000;
const dirDe = (root, nodo) => path.join(cartera.carteraDir(root), ...nodo.ruta.split("/"), "memoria");

/** Notas de un nodo, de la más reciente a la más antigua: { fichero, fecha, titulo, texto }. */
export function listar(root = ROOT, nodo) {
  let fs_ = [];
  try { fs_ = fs.readdirSync(dirDe(root, nodo)).filter((f) => f.endsWith(".md")); } catch { return []; }
  return fs_.sort().reverse().map((f) => {
    const [cab = "", ...resto] = fs.readFileSync(path.join(dirDe(root, nodo), f), "utf8").split("\n");
    return { fichero: f, fecha: f.slice(0, 10), titulo: cab.replace(/^#\s*/, "").trim() || f, texto: resto.join("\n").trim() };
  });
}

/** Guarda una nota. Con el mismo título y día se añade al final de la existente: no se pisa nada. */
export function guardar(root = ROOT, nodo, { titulo, texto }, ahora = new Date()) {
  const t = String(titulo || "").trim().replace(/\s+/g, " ").slice(0, 120);
  const cuerpo = String(texto || "").trim();
  if (!t || !cuerpo) throw new cartera.CarteraError(400, "La nota necesita título y texto");
  if (findSecrets(`${t}
${cuerpo}`).length) throw new cartera.CarteraError(400, "La nota parece llevar una contraseña o un token: quítalo (los secretos no se guardan en la memoria)");
  if (cuerpo.length > MAX_NOTA) throw new cartera.CarteraError(400, `La nota es demasiado larga (máximo ${MAX_NOTA} caracteres): resúmela`);
  const dir = dirDe(root, nodo);
  const fichero = `${dia(ahora)}-${cartera.slug(t)}.md`;
  const f = path.join(dir, fichero);
  fs.mkdirSync(dir, { recursive: true });
  // «wx»: si otro proceso la acaba de crear, se añade en vez de pisarla
  try { fs.writeFileSync(f, `# ${t}\n\n${cuerpo}\n`, { flag: "wx" }); }
  catch (e) { if (e.code !== "EEXIST") throw e; fs.appendFileSync(f, `\n${cuerpo}\n`); }
  return { fichero: `cartera/${nodo.ruta}/memoria/${fichero}`, titulo: t };
}
