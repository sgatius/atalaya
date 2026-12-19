// Aviso de versión nueva: consulta la última versión publicada del repositorio (la página de releases de GitHub, que es
// pública) y la compara con la instalada. No envía nada tuyo: solo una petición de lectura con un nombre de cliente
// genérico. Se guarda el resultado 6 horas y, si no hay red, se calla y se reintenta en una hora.
// El repositorio sale de (en este orden): ATALAYA_REPOSITORIO, `repositorio` en .pm/ajustes.json o `atalaya.actualizaciones`
// en package.json ("usuario/repo"). Sin repositorio, no hace nada. Se desactiva con el ajuste avisarActualizaciones.
import fs from "node:fs";
import path from "node:path";
import { ROOT, pmDir } from "./root.mjs";
import { compareVersions } from "./plugins.mjs";
import { leerAjustes } from "./app-auto.mjs";

const REPO_RE = /^(?!\.)[A-Za-z0-9_.-]+\/(?!\.)[A-Za-z0-9_.-]+$/;
const VIGENCIA_MS = 6 * 3600e3;
const REINTENTO_MS = 3600e3;
const cache = (root) => path.join(pmDir(root), "actualizacion.json");
const leer = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };

export const versionInstalada = (root = ROOT) => leer(path.join(root, "package.json"))?.version ?? "0.0.0";

/** "usuario/repo" del que mirar las versiones, o null. */
export function repositorio(root = ROOT, env = process.env) {
  const r = env.ATALAYA_REPOSITORIO || leerAjustes(root).repositorio || leer(path.join(root, "package.json"))?.atalaya?.actualizaciones;
  return REPO_RE.test(String(r || "")) ? String(r) : null;
}

const limpiar = (v) => String(v ?? "").replace(/^v/i, "").trim();

/**
 * { activo, actual, ultima?, hay, url?, notas?, comprobado? }. No lanza nunca: un fallo de red deja la última respuesta
 * guardada. `forzar` ignora la vigencia (botón «Buscar ahora»).
 */
export async function comprobar(root = ROOT, { forzar = false, ahora = Date.now(), pedir = fetch, env = process.env } = {}) {
  const actual = versionInstalada(root);
  const repo = repositorio(root, env);
  if (!repo || leerAjustes(root).avisarActualizaciones === false) return { activo: false, actual, hay: false };
  const previo = leer(cache(root));
  const reciente = previo?.repo === repo && ahora - (previo.proximo ?? 0) < 0;
  let datos = previo?.repo === repo ? previo : null;
  if (forzar || !reciente) {
    try {
      const base = env.ATALAYA_API_ACTUALIZACIONES || "https://api.github.com";
      const r = await pedir(`${base}/repos/${repo}/releases/latest`, { headers: { accept: "application/vnd.github+json", "user-agent": "atalaya-app" }, signal: AbortSignal.timeout(5000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = await r.json();
      const url = /^https?:\/\//.test(String(j.html_url)) ? j.html_url : null;
      datos = { repo, ultima: limpiar(j.tag_name), url, notas: String(j.body ?? "").slice(0, 1200), comprobado: new Date(ahora).toISOString(), proximo: ahora + VIGENCIA_MS };
    } catch {
      datos = { ...(datos ?? { repo }), error: true, proximo: ahora + REINTENTO_MS };
    }
    try { fs.mkdirSync(pmDir(root), { recursive: true }); fs.writeFileSync(cache(root), JSON.stringify(datos) + "\n"); } catch {}
  }
  const hay = !!datos?.ultima && compareVersions(datos.ultima, actual) > 0;
  return { activo: true, actual, ultima: datos?.ultima, hay, ...(hay ? { url: datos.url, notas: datos.notas } : {}), comprobado: datos?.comprobado };
}
