// Windows: libera la carpeta plugins/<id> antes de sustituirla o borrarla. Windows bloquea el rename/rm de una carpeta
// mientras un proceso tiene ficheros abiertos dentro (EBUSY/EPERM): p.ej. el MCP del plugin que lanzó opencode
// (`atalaya plugin run <id>` y el node de plugins/<id>/dist) o su servidor de pantallas. En mac/linux no hace nada.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

export const isWindows = (platform = process.platform) => platform === "win32";
const norm = (s) => String(s || "").replace(/\//g, "\\").toLowerCase();

/** Procesos del plugin `id` instalado en `dir`: `atalaya plugin run|ui <id>` (kind "run") o un `node` que ejecuta un
 * script dentro de la carpeta (kind "script"). Nunca editores, terminales ni git abiertos en la carpeta. Puro: testeable. */
export function matchPluginProcesses(procs, { id, dir, selfPid = process.pid }) {
  const d = norm(dir).replace(/\\+$/, "") + "\\";
  const runRe = new RegExp(`\\bplugin\\s+(run|ui)\\s+"?${id.replace(/[-]/g, "\\-")}"?(\\s|$)`, "i");
  const nodeRe = /^\s*"?(?:[^"]*\\)?node(?:\.exe)?"?\s+(?:--?[\w-]+(?:=\S+)?\s+)*"?([^"\s]+)/i;
  const out = [];
  for (const p of procs) {
    if (!p.pid || p.pid === selfPid) continue;
    const m = nodeRe.exec(String(p.cmd || "").replace(/\//g, "\\"));
    if (!m) continue;
    if (/atalaya/i.test(p.cmd) && runRe.test(p.cmd)) out.push({ ...p, kind: "run" });
    else if (norm(m[1]).startsWith(d)) out.push({ ...p, kind: "script" });
  }
  return out;
}

function listProcesses() {
  const ps = "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine } | Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress";
  const out = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps], { encoding: "utf8", windowsHide: true, timeout: 20000, maxBuffer: 32 * 1024 * 1024 });
  const j = JSON.parse(out || "[]");
  return (Array.isArray(j) ? j : [j]).map((p) => ({ pid: p.ProcessId, cmd: p.CommandLine }));
}

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Para los procesos del plugin (solo Windows). Devuelve los PID parados. Nunca lanza. */
export function stopPluginProcesses(id, dir, { platform = process.platform, log = () => {} } = {}) {
  if (!isWindows(platform)) return [];
  let found = [];
  try { found = matchPluginProcesses(listProcesses(), { id, dir }); } catch (e) { log(`No se pudieron listar procesos: ${e.message}`); return []; }
  const killed = [];
  for (const p of found) {
    try { execFileSync("taskkill", ["/PID", String(p.pid), ...(p.kind === "run" ? ["/T"] : []), "/F"], { stdio: "ignore", windowsHide: true, timeout: 10000 }); killed.push(p.pid); } catch {}
  }
  if (killed.length) { log(`Parados procesos del plugin ${id}: ${killed.join(", ")}`); sleep(500); }
  return killed;
}

const BUSY = new Set(["EBUSY", "EPERM", "EACCES", "ENOTEMPTY"]);

/** fs.renameSync con reintentos ante bloqueos de Windows. */
export function renameRetry(from, to, { platform = process.platform, tries = 10, delay = 300 } = {}) {
  for (let i = 0; ; i++) {
    try { return fs.renameSync(from, to); } catch (e) {
      if (!isWindows(platform) || !BUSY.has(e.code) || i >= tries - 1) throw e;
      sleep(delay);
    }
  }
}

/** fs.rmSync recursivo con reintentos (Windows). */
export function rmRetry(dir, { platform = process.platform } = {}) {
  fs.rmSync(dir, { recursive: true, force: true, ...(isWindows(platform) ? { maxRetries: 10, retryDelay: 300 } : {}) });
}

/** Prepara plugins/<id> para sustituirlo/borrarlo: en Windows para sus procesos. */
export function releasePluginDir(id, dir, opts = {}) {
  if (!fs.existsSync(dir)) return [];
  return stopPluginProcesses(id, path.resolve(dir), opts);
}
