// Arranque de la web de Atalaya desde la pasarela MCP (SPEC §13): cuando Claude Desktop o la pestaña Code cargan
// Atalaya, la web se arranca sola en segundo plano (sin ventana) y se para al cerrarse esa pasarela. Mientras haya una
// pasarela viva, si la web se cae se vuelve a levantar. Se desactiva con el ajuste local arrancarAppConClaude.
// - Varias pasarelas a la vez (chat, Cowork, pestaña Code): un candado en .pm/ evita arrancar dos webs.
// - Si el arranque falla (p. ej. el puerto lo ocupa otro programa), no se reintenta hasta pasados unos minutos.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { pmDir } from "./root.mjs";

export const URL_APP_POR_DEFECTO = "http://127.0.0.1:4810";
export function urlApp(root) {
  try { return JSON.parse(fs.readFileSync(path.join(pmDir(root), "app.json"), "utf8")).url || URL_APP_POR_DEFECTO; } catch { return URL_APP_POR_DEFECTO; }
}

/** ¿Responde la app Atalaya en esa URL? */
export async function appViva(url) {
  try {
    const r = await fetch(`${url}/api/estado`, { signal: AbortSignal.timeout(1500) });
    return r.ok && (await r.json()).app === "atalaya";
  } catch {
    return false;
  }
}

// ---------- ajustes locales (.pm/ajustes.json, no se versiona) ----------
export const AJUSTES_POR_DEFECTO = Object.freeze({ arrancarAppConClaude: true, avisarActualizaciones: true, diasColorBloqueada: 7, diasColorParada: 28 });
/** Días sin cambios a partir de los que una cifra sale en color: [mínimo, máximo]. Menos de 14 no cuenta como parada. */
export const RANGO_COLOR = Object.freeze({ diasColorBloqueada: [1, 90], diasColorParada: [14, 180] });
const enRango = (k, v) => Number.isInteger(v) && v >= RANGO_COLOR[k][0] && v <= RANGO_COLOR[k][1];
const ficheroAjustes = (root) => path.join(pmDir(root), "ajustes.json");
export function leerAjustes(root) {
  try { return { ...AJUSTES_POR_DEFECTO, ...JSON.parse(fs.readFileSync(ficheroAjustes(root), "utf8")) }; } catch { return { ...AJUSTES_POR_DEFECTO }; }
}
/** Límites de color para las métricas. Un valor imposible en el fichero (editado a mano) se ignora. */
export function diasColor(root) {
  const a = leerAjustes(root);
  const de = (k) => (enRango(k, a[k]) ? a[k] : AJUSTES_POR_DEFECTO[k]);
  return { bloqueada: de("diasColorBloqueada"), parada: de("diasColorParada") };
}
export function guardarAjustes(root, cambios = {}) {
  const a = leerAjustes(root);
  if (cambios.arrancarAppConClaude !== undefined) a.arrancarAppConClaude = !!cambios.arrancarAppConClaude;
  if (cambios.avisarActualizaciones !== undefined) a.avisarActualizaciones = !!cambios.avisarActualizaciones;
  for (const k of Object.keys(RANGO_COLOR)) {
    if (cambios[k] === undefined) continue;
    if (!enRango(k, cambios[k])) throw Object.assign(new Error(`Los días tienen que ser un número entero entre ${RANGO_COLOR[k].join(" y ")}`), { status: 400 });
    a[k] = cambios[k];
  }
  fs.mkdirSync(pmDir(root), { recursive: true });
  fs.writeFileSync(ficheroAjustes(root), JSON.stringify(a, null, 2) + "\n");
  return a;
}

// ---------- la web arrancada por esta pasarela ----------
let propia = null;
let ultimoFallo = 0;

/** Arranca la web en segundo plano, sin ventana, con su salida en .pm/app.log. Devuelve el proceso hijo. */
export function arrancarApp(root) {
  fs.mkdirSync(pmDir(root), { recursive: true });
  const log = fs.openSync(path.join(pmDir(root), "app.log"), "a");
  let c;
  try {
    c = spawn(process.execPath, ["--no-warnings", path.join(root, "bin", "pm"), "app", "--port", new URL(urlApp(root)).port || "4810"], {
      cwd: root, stdio: ["ignore", log, log], windowsHide: true, env: { ...process.env, ATALAYA_ROOT: root },
    });
  } finally {
    fs.closeSync(log); // el hijo tiene su propia copia
  }
  c.on("error", () => {});
  c.on("exit", () => { if (propia === c) propia = null; });
  propia = c;
  return c;
}

/** Para la web si la arrancó este proceso (al cerrarse la pasarela). */
export function pararAppPropia() {
  const c = propia;
  propia = null;
  if (c && c.exitCode === null && c.signalCode === null) { try { c.kill(); } catch {} }
}

const candado = (root) => path.join(pmDir(root), "app.arrancando");

/**
 * Deja la web en marcha si no lo está. Devuelve { estado, url } con estado:
 * viva (ya estaba), arrancada, arrancando-otra (otra pasarela la está arrancando) o en-espera (falló hace poco).
 */
export async function asegurarApp(root, { arrancar = arrancarApp, viva = appViva, ahora = Date.now, esperaFalloMs = 5 * 60_000, vidaCandadoMs = 20_000 } = {}) {
  const url = urlApp(root);
  if (await viva(url)) return { estado: "viva", url };
  if (ultimoFallo && ahora() - ultimoFallo < esperaFalloMs) return { estado: "en-espera", url };
  const f = candado(root);
  if (fs.existsSync(f)) {
    // El candado guarda cuándo se arrancó; si es reciente, otra pasarela está en ello. Si caducó, se retira.
    let desde = 0;
    try { desde = Number(fs.readFileSync(f, "utf8")) || 0; } catch {}
    if (ahora() - desde < vidaCandadoMs) return { estado: "arrancando-otra", url };
    fs.rmSync(f, { force: true });
  }
  try {
    fs.mkdirSync(pmDir(root), { recursive: true });
    fs.writeFileSync(f, String(ahora()), { flag: "wx" });
  } catch {
    return { estado: "arrancando-otra", url };
  }
  const c = arrancar(root);
  c?.once?.("exit", (code) => { if (code) ultimoFallo = ahora(); });
  return { estado: "arrancada", url };
}

/** Solo para pruebas. */
export function _reiniciar() { propia = null; ultimoFallo = 0; }
