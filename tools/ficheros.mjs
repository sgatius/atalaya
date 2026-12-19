// Escritura segura de los datos: la app y Claude (dos pasarelas) son procesos distintos que tocan los mismos ficheros.
import fs from "node:fs";
import path from "node:path";

const OCUPADO = new Set(["EPERM", "EACCES", "EBUSY"]); // Windows: otro proceso lo está leyendo justo ahora
const dormir = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const CADUCA_MS = 10000;

/** Mueve un fichero o carpeta, esperando un poco si está en uso. */
export function renombrar(de, a) {
  for (let i = 0; ; i++) {
    try { fs.renameSync(de, a); return; }
    catch (e) {
      if (!OCUPADO.has(e.code)) throw e;
      if (i >= 50) throw Object.assign(new Error(`La carpeta ${path.basename(de)} está en uso por otro programa (¿abierta en el Explorador o en un editor?): ciérrala y vuelve a intentarlo`), { status: 409 });
      dormir(20);
    }
  }
}

/** Escribe entero o nada: temporal propio y cambio de nombre. */
export function escribirAtomico(f, texto) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = `${f}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  fs.writeFileSync(tmp, texto);
  for (let i = 0; ; i++) {
    try { fs.renameSync(tmp, f); return; }
    catch (e) {
      if (!OCUPADO.has(e.code) || i >= 50) { fs.rmSync(tmp, { force: true }); throw e; }
      dormir(10);
    }
  }
}

/** Ejecuta `fn` (síncrona: leer, cambiar y escribir) sin que otro proceso toque `f` a la vez. */
export function conCandado(f, fn) {
  const candado = `${f}.lock`;
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tope = Date.now() + CADUCA_MS + 5000;
  for (;;) {
    try { fs.mkdirSync(candado); break; }
    catch (e) {
      if (e.code !== "EEXIST" && !OCUPADO.has(e.code)) throw e;
      // Un candado viejo es de un proceso que se cerró a medias
      try { if (Date.now() - fs.statSync(candado).mtimeMs > CADUCA_MS) fs.rmdirSync(candado); } catch {}
      if (Date.now() > tope) throw new Error(`${path.basename(f)} está ocupado por otro proceso: vuelve a intentarlo`);
      dormir(5 + Math.random() * 15);
    }
  }
  try { return fn(); } finally { try { fs.rmdirSync(candado); } catch {} }
}

/** JSON de un fichero: `defecto` si no existe; si está dañado lanza, para no sobrescribirlo con uno vacío. */
export function leerJsonSeguro(f, defecto) {
  let texto;
  try { texto = fs.readFileSync(f, "utf8"); }
  catch (e) { if (e.code === "ENOENT") return defecto; throw e; }
  try { return JSON.parse(texto.replace(/^﻿/, "")); }
  catch { throw Object.assign(new Error(`${path.basename(f)} está dañado: corrígelo o recupera una copia antes de seguir (${f})`), { status: 500 }); }
}
