// Conexión con Claude Desktop sin extensión (opción 2): registra la pasarela de Atalaya como servidor MCP local en
// el fichero de configuración de Claude Desktop (claude_desktop_config.json → mcpServers["atalaya"]).
// - Encuentra el fichero que usa la instalación de Claude Desktop de este equipo (la de la tienda de Windows lo guarda
//   en %LOCALAPPDATA%\Claude-Data\claude_<id>\; la clásica, en %APPDATA%\Claude\).
// - Antes de escribir hace copia de seguridad, conserva todo lo demás y escribe de forma atómica. Si el fichero no es
//   JSON válido no lo toca.
// - Claude Desktop lee este fichero al arrancar: tras registrar hay que cerrarlo del todo y volver a abrirlo.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ROOT } from "./root.mjs";

export const NOMBRE = "atalaya";
export const FICHERO = "claude_desktop_config.json";

export class ClaudeDesktopError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const mtime = (f) => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } };

/**
 * Ficheros de configuración candidatos, del preferido al menos preferido. `existe` indica si ya está.
 * Orden: los de Claude-Data (instalación de la tienda de Windows) que existan, el más reciente primero; después el de
 * %APPDATA%\Claude (instalación clásica, o macOS: ~/Library/Application Support/Claude).
 */
export function candidatos({ localAppData = process.env.LOCALAPPDATA, appData = process.env.APPDATA, home = os.homedir(), plataforma = process.platform } = {}) {
  const out = [];
  if (plataforma === "win32" && localAppData) {
    const base = path.join(localAppData, "Claude-Data");
    let dirs = [];
    try { dirs = fs.readdirSync(base, { withFileTypes: true }).filter((d) => d.isDirectory() && /^claude_/i.test(d.name)).map((d) => path.join(base, d.name)); } catch {}
    for (const d of dirs) {
      const f = path.join(d, FICHERO);
      if (fs.existsSync(f)) out.push({ ruta: f, tipo: "tienda", existe: true });
    }
    out.sort((a, b) => mtime(b.ruta) - mtime(a.ruta));
  }
  const clasica = plataforma === "darwin" ? path.join(home, "Library", "Application Support", "Claude", FICHERO) : appData ? path.join(appData, "Claude", FICHERO) : null;
  if (clasica) out.push({ ruta: clasica, tipo: "clasica", existe: fs.existsSync(clasica) });
  return out;
}

/**
 * Fichero que se usará: el primero que exista; si no existe ninguno, el de la instalación clásica, pero solo si su
 * carpeta existe (Claude Desktop instalado y abierto alguna vez). null si no se encuentra Claude Desktop.
 */
export function ficheroConfig(opts = {}) {
  const lista = candidatos(opts);
  const existente = lista.find((c) => c.existe);
  if (existente) return existente;
  const clasica = lista.find((c) => c.tipo === "clasica");
  if (clasica && fs.existsSync(path.dirname(clasica.ruta))) return clasica;
  return null;
}

function leer(ruta) {
  if (!fs.existsSync(ruta)) return {};
  const texto = fs.readFileSync(ruta, "utf8").replace(/^﻿/, "");
  if (!texto.trim()) return {};
  let json;
  try { json = JSON.parse(texto); } catch (e) { throw new ClaudeDesktopError(409, `${ruta} no es JSON válido (${e.message}): no se toca. Revísalo o regístralo a mano.`); }
  if (!json || typeof json !== "object" || Array.isArray(json)) throw new ClaudeDesktopError(409, `${ruta} no tiene el formato esperado: no se toca.`);
  return json;
}

function escribir(ruta, json) {
  fs.mkdirSync(path.dirname(ruta), { recursive: true });
  const tmp = `${ruta}.atalaya.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(json, null, 2) + "\n");
  fs.renameSync(tmp, ruta);
}

function copiaSeguridad(ruta) {
  if (!fs.existsSync(ruta)) return null;
  const copia = `${ruta}.antes-de-atalaya-${new Date().toISOString().replace(/[:.]/g, "-")}.bak`;
  fs.copyFileSync(ruta, copia);
  return copia;
}

/** Entrada mcpServers que lanza la pasarela de esta carpeta con este Node. */
export function entrada({ root = ROOT, nodeExe = process.execPath } = {}) {
  return { command: nodeExe, args: ["--no-warnings", path.join(root, "gateway", "index.mjs")], env: { ATALAYA_ROOT: root, ATALAYA_LANZADOR: "config" } };
}

/** Estado sin tocar nada: qué fichero, si Atalaya está registrado y si apunta a esta carpeta. No devuelve otros servidores. */
export function estado({ root = ROOT, ...opts } = {}) {
  const f = ficheroConfig(opts);
  if (!f) return { encontrado: false, registrado: false };
  let json = {};
  let error = null;
  try { json = leer(f.ruta); } catch (e) { error = e.message; }
  const actual = json?.mcpServers?.[NOMBRE] || null;
  const raizRegistrada = actual?.env?.ATALAYA_ROOT || null;
  return {
    encontrado: true, fichero: f.ruta, tipo: f.tipo, registrado: !!actual,
    estaCarpeta: !!raizRegistrada && path.resolve(raizRegistrada).toLowerCase() === path.resolve(root).toLowerCase(),
    ...(actual ? { comando: actual.command, raiz: raizRegistrada } : {}),
    otrosServidores: Object.keys(json?.mcpServers || {}).filter((k) => k !== NOMBRE).length,
    ...(error ? { error } : {}),
  };
}

/** Registra (o actualiza) Atalaya en la configuración de Claude Desktop. Devuelve { fichero, copia, cambiado }. */
export function registrar({ root = ROOT, nodeExe = process.execPath, ...opts } = {}) {
  const f = ficheroConfig(opts);
  if (!f) throw new ClaudeDesktopError(404, "No se encuentra Claude Desktop en este equipo (ni su carpeta de configuración). Instálalo y ábrelo una vez, o usa la extensión.");
  const json = leer(f.ruta);
  const nueva = entrada({ root, nodeExe });
  if (JSON.stringify(json.mcpServers?.[NOMBRE]) === JSON.stringify(nueva)) return { fichero: f.ruta, copia: null, cambiado: false };
  const copia = copiaSeguridad(f.ruta);
  const mcpServers = json.mcpServers && typeof json.mcpServers === "object" && !Array.isArray(json.mcpServers) ? json.mcpServers : {};
  escribir(f.ruta, { ...json, mcpServers: { ...mcpServers, [NOMBRE]: nueva } });
  return { fichero: f.ruta, copia, cambiado: true };
}

/** Quita Atalaya de la configuración de Claude Desktop (el resto queda igual). */
export function quitar(opts = {}) {
  const f = ficheroConfig(opts);
  if (!f) return { fichero: null, cambiado: false };
  const json = leer(f.ruta);
  if (!json.mcpServers?.[NOMBRE]) return { fichero: f.ruta, cambiado: false };
  const copia = copiaSeguridad(f.ruta);
  const { [NOMBRE]: _fuera, ...resto } = json.mcpServers;
  escribir(f.ruta, { ...json, mcpServers: resto });
  return { fichero: f.ruta, copia, cambiado: true };
}
