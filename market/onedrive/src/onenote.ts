// OneNote de escritorio (solo Windows y solo lectura), a través de scripts/onenote.ps1. No usa la nube ni Graph: lee los
// cuadernos abiertos en este equipo, limitados a los de ONENOTE_CUADERNOS si se indica.
import { execFile } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const GUION = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "scripts", "onenote.ps1");
const ID_RE = /^\{[0-9A-Fa-f-]{36}\}\{\d+\}\{[0-9A-Za-z]+\}$/;

export type Nodo = { tipo: "cuaderno" | "grupo" | "seccion" | "pagina"; id: string; nombre: string; nivel?: number; modificada?: string; protegida?: boolean; hijos?: Nodo[] };
export type Arbol = { cuadernos: Nodo[]; limitado: string[] };
export type Pagina = { titulo: string; modificada: string; texto: string };

function ejecutar<T>(args: string[]): Promise<T> {
  if (process.platform !== "win32") return Promise.reject(new Error("OneNote solo se puede leer en Windows, con OneNote de escritorio"));
  return new Promise((resolve, reject) => {
    execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", GUION, ...args], { encoding: "utf8", timeout: 60000, maxBuffer: 32 * 1024 * 1024, windowsHide: true }, (error, stdout, stderr) => {
      if (error) {
        const m = String(stderr || error.message).trim().split("\n")[0];
        return reject(new Error(/80040154|REGDB_E_CLASSNOTREG|ComObject/i.test(m) ? "No se encuentra OneNote de escritorio en este equipo" : m));
      }
      try { resolve(JSON.parse(stdout) as T); } catch { reject(new Error("OneNote no ha devuelto una respuesta válida")); }
    });
  });
}

export const arbol = () => ejecutar<Arbol>(["-Accion", "arbol"]);

export function pagina(id: string): Promise<Pagina> {
  if (!ID_RE.test(id)) return Promise.reject(new Error("Identificador de página no válido"));
  return ejecutar<Pagina>(["-Accion", "pagina", "-Id", id]);
}

/** Páginas modificadas en los últimos `dias`, de la más reciente a la más antigua, con dónde están. */
export function recientes(a: Arbol, dias: number, ahora = Date.now()): { id: string; nombre: string; donde: string; modificada: string }[] {
  const desde = ahora - dias * 864e5;
  const out: { id: string; nombre: string; donde: string; modificada: string }[] = [];
  const recorre = (n: Nodo, ruta: string[]) => {
    if (n.tipo === "pagina") { if (Date.parse(n.modificada ?? "") >= desde) out.push({ id: n.id, nombre: n.nombre, donde: ruta.join(" › "), modificada: n.modificada! }); return; }
    for (const h of n.hijos ?? []) recorre(h, [...ruta, n.nombre]);
  };
  for (const c of a.cuadernos) recorre(c, []);
  return out.sort((x, y) => y.modificada.localeCompare(x.modificada));
}
