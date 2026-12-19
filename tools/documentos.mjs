// Documentos del PM copiados desde OneDrive (plugin OneDrive → «Añadir a Atalaya»): sources/.
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./root.mjs";

const TEXTO = /\.(md|txt|csv|tsv|json|ya?ml|xml|html?|log)$/i;
export function listar(root = ROOT) {
  const base = path.join(root, "sources");
  const out = [];
  const ver = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name.startsWith(".") || e.name.startsWith("~$")) continue;
      const f = path.join(d, e.name);
      if (e.isDirectory()) ver(f);
      else out.push({ ruta: path.relative(root, f).split(path.sep).join("/"), bytes: fs.statSync(f).size, texto: TEXTO.test(e.name) });
    }
  };
  try { ver(base); } catch {}
  return out;
}
/** Contenido de un documento de texto dentro de sources/ (null si no lo es o no existe). */
export function leer(ruta, root = ROOT) {
  const d = listar(root).find((x) => x.ruta === ruta);
  return d?.texto ? fs.readFileSync(path.join(root, ruta), "utf8").slice(0, 100000) : null;
}
