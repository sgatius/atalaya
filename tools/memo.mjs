// Guarda un cálculo caro (Mi semana, métricas) mientras no cambien los datos de los que sale. Comparar fechas y tamaños
// de ficheros cuesta mucho menos que releer las fotos y volver a calcular.
import fs from "node:fs";
import path from "node:path";
import { pmDir } from "./root.mjs";

function sellos(dir, hondo, out) {
  let entradas = [];
  try { entradas = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entradas) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) { if (hondo > 0 && e.name !== "node_modules") sellos(f, hondo - 1, out); }
    else { try { const s = fs.statSync(f); out.push(`${f}:${s.mtimeMs}:${s.size}`); } catch {} }
  }
}

/** Firma de los datos locales: cartera, cambios, configuración, plugins, ajustes y la hora (hay cifras que dependen del día). */
export function firma(root, ahora = Date.now()) {
  const out = [String(Math.floor(ahora / 3600e3))];
  for (const [dir, hondo] of [["cartera", 12], ["changes", 4], ["config", 3], ["plugins", 1]]) sellos(path.join(root, dir), hondo, out);
  // Los días a partir de los que se pone color están en los ajustes locales
  try { const s = fs.statSync(path.join(pmDir(root), "ajustes.json")); out.push(`ajustes:${s.mtimeMs}:${s.size}`); } catch {}
  return out.join("\n");
}

export function crearMemo(root) {
  const guardado = new Map(); // clave → { firma, valor }
  return (clave, calcular) => {
    const f = firma(root);
    const antes = guardado.get(clave);
    if (antes?.firma === f) return antes.valor;
    const valor = calcular();
    if (guardado.size >= 50) guardado.clear();
    guardado.set(clave, { firma: f, valor });
    return valor;
  };
}
