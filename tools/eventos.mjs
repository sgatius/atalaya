// Registro de eventos de Atalaya (SPEC §4.3): .pm/eventos/AAAA-MM-DD.jsonl, solo añadir.
// Lo escriben la pasarela MCP (cada llamada a una herramienta) y los hooks de la pestaña Code (sesiones). Funciona con
// la app cerrada; la app lo lee y lo vigila para la vista Actividad. Nunca se guardan secretos ni valores largos.
import fs from "node:fs";
import path from "node:path";
import { ROOT, pmDir } from "./root.mjs";
import { findSecrets } from "./secret-patterns.mjs";

export const eventosDir = (root = ROOT) => path.join(pmDir(root), "eventos");
const dia = (d = new Date()) => {
  const p = (x) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
export const ficheroDe = (root = ROOT, d = new Date()) => path.join(eventosDir(root), `${dia(d)}.jsonl`);

const CLAVE_SECRETA = /token|password|passwd|secret|cookie|authorization|api[_-]?key|credential/i;
const MAX_TEXTO = 300;
const OCULTO = "*** (parece un secreto)";

/** Resumen seguro de un valor: trunca textos, limita listas/objetos y oculta claves con pinta de secreto. */
export function resumir(v, prof = 0) {
  if (v === null || v === undefined) return v;
  if (typeof v === "string" && findSecrets(v).length) return OCULTO;
  if (typeof v === "string") return v.length > MAX_TEXTO ? `${v.slice(0, MAX_TEXTO)}… (${v.length} car.)` : v;
  if (typeof v !== "object") return v;
  if (prof >= 3) return Array.isArray(v) ? `[${v.length} elementos]` : "{…}";
  if (Array.isArray(v)) {
    const out = v.slice(0, 10).map((x) => resumir(x, prof + 1));
    if (v.length > 10) out.push(`… (+${v.length - 10})`);
    return out;
  }
  const out = {};
  for (const [k, x] of Object.entries(v).slice(0, 30)) out[k] = CLAVE_SECRETA.test(k) ? "***" : resumir(x, prof + 1);
  return out;
}

/** Texto de un resultado MCP ({ content: [{type:"text", text}] }), resumido. */
export function textoResultado(r, max = 500) {
  const t = (r?.content || []).filter((c) => c?.type === "text").map((c) => c.text || "").join("\n").trim();
  if (findSecrets(t).length) return OCULTO;
  return t.length > max ? `${t.slice(0, max)}…` : t;
}

/** Añade un evento. `ev` lleva al menos { fuente, tipo }. Nunca lanza. */
export function registrar(ev, root = ROOT) {
  try {
    const linea = JSON.stringify({ ts: new Date().toISOString(), ...ev });
    fs.mkdirSync(eventosDir(root), { recursive: true });
    fs.appendFileSync(ficheroDe(root), linea + "\n");
    return true;
  } catch {
    return false;
  }
}

/** Ficheros de eventos existentes, del más reciente al más antiguo. */
export function ficheros(root = ROOT) {
  try {
    return fs.readdirSync(eventosDir(root)).filter((f) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f)).sort().reverse().map((f) => path.join(eventosDir(root), f));
  } catch {
    return [];
  }
}

const parsear = (texto) => texto.split(/\r?\n/).filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);

/**
 * Últimos eventos (del más reciente al más antiguo).
 * Filtros: { limite = 200, sesion, fuente, desde (ISO) }.
 */
export function leer(root = ROOT, { limite = 200, sesion, fuente, desde } = {}) {
  const out = [];
  for (const f of ficheros(root)) {
    let evs;
    try { evs = parsear(fs.readFileSync(f, "utf8")); } catch { continue; }
    for (const ev of evs.reverse()) {
      if (desde && ev.ts <= desde) return out;
      if (sesion && ev.sesion !== sesion) continue;
      if (fuente && ev.fuente !== fuente) continue;
      out.push(ev);
      if (out.length >= limite) return out;
    }
  }
  return out;
}

/** Sesiones de la pestaña Code reconstruidas a partir de los eventos de hooks. */
export function sesiones(root = ROOT, { limite = 50 } = {}) {
  const porId = new Map();
  for (const ev of leer(root, { limite: 5000, fuente: "code" }).reverse()) {
    if (!ev.sesion) continue;
    const s = porId.get(ev.sesion) || { id: ev.sesion, inicio: ev.ts, fin: null, ultimo: ev.ts, peticiones: 0, herramientas: 0, errores: 0, primeraPeticion: null, ultimaRespuesta: null, cwd: ev.cwd || null, abierta: true };
    s.ultimo = ev.ts;
    if (ev.tipo === "UserPromptSubmit") { s.peticiones++; if (!s.primeraPeticion) s.primeraPeticion = ev.peticion || null; }
    if (ev.tipo === "PostToolUse") { s.herramientas++; if (ev.ok === false) s.errores++; }
    if (ev.tipo === "Stop" && ev.respuesta) s.ultimaRespuesta = ev.respuesta;
    if (ev.tipo === "SessionEnd") { s.fin = ev.ts; s.abierta = false; }
    porId.set(ev.sesion, s);
  }
  return [...porId.values()].sort((a, b) => (a.ultimo < b.ultimo ? 1 : -1)).slice(0, limite);
}
