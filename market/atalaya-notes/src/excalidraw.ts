// Puente con el plugin Excalidraw (si está instalado en <atalaya>/plugins/excalidraw).
// - Lista y lee los diagramas (.excalidraw + .svg) de su carpeta de diagramas.
// - Arranca bajo demanda SU editor (`dist/index.js --ui`) en un puerto libre de 127.0.0.1 para editar un diagrama
//   desde una nota, sin depender del dashboard.
import { spawn, type ChildProcess } from "node:child_process";
import { promises as fs, existsSync, readFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";

export interface DiagramEntry { path: string; name: string }

export class ExcalidrawBridge {
  private child: ChildProcess | null = null;
  private url: string | null = null;

  constructor(readonly atalayaRoot: string, private readonly dirOverride?: string) {}

  get pluginDir(): string {
    return path.join(this.atalayaRoot, "plugins", "excalidraw");
  }

  /** Instalado = existe su servidor compilado. */
  get installed(): boolean {
    return existsSync(path.join(this.pluginDir, "dist", "index.js"));
  }

  /** Carpeta de diagramas: la configurada aquí, o la del plugin Excalidraw (config.json → DIAGRAMS_DIR), o «diagrams». */
  get diagramsRoot(): string {
    let dir = this.dirOverride;
    if (!dir) {
      try {
        const c = JSON.parse(readFileSync(path.join(this.pluginDir, "config.json"), "utf8"));
        dir = c?.values?.DIAGRAMS_DIR;
      } catch { /* sin config */ }
    }
    return path.resolve(this.atalayaRoot, dir || "diagrams");
  }

  private resolve(rel: string, ext: string): string {
    const clean = String(rel || "").replace(/\\/g, "/").replace(/^\/+/, "").replace(/\.(excalidraw|svg)$/, "");
    if (!clean) throw new Error("Falta el diagrama");
    const root = this.diagramsRoot;
    const abs = path.resolve(root, clean + ext);
    if (!abs.startsWith(root + path.sep)) throw new Error("Ruta fuera de la carpeta de diagramas");
    return abs;
  }

  async list(): Promise<DiagramEntry[]> {
    const root = this.diagramsRoot;
    const out: DiagramEntry[] = [];
    const walk = async (rel: string) => {
      const entries = await fs.readdir(path.join(root, rel), { withFileTypes: true }).catch(() => []);
      for (const e of entries) {
        if (e.name.startsWith(".")) continue;
        const r = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) await walk(r);
        else if (e.name.endsWith(".excalidraw")) out.push({ path: r.slice(0, -".excalidraw".length), name: e.name.slice(0, -".excalidraw".length) });
      }
    };
    await walk("");
    return out.sort((a, b) => a.path.localeCompare(b.path, "es"));
  }

  /** SVG exportado por el editor Excalidraw (junto al .excalidraw), o null si aún no existe. */
  async svg(rel: string): Promise<string | null> {
    return fs.readFile(this.resolve(rel, ".svg"), "utf8").catch(() => null);
  }

  /** Crea un diagrama vacío (si no existe) para dibujarlo desde una nota. */
  async create(rel: string): Promise<string> {
    const abs = this.resolve(rel, ".excalidraw");
    if (existsSync(abs)) throw new Error("Ya existe ese diagrama");
    await fs.mkdir(path.dirname(abs), { recursive: true });
    const scene = { type: "excalidraw", version: 2, source: "atalaya-notes", elements: [], appState: { gridSize: null, viewBackgroundColor: "#ffffff" }, files: {} };
    await fs.writeFile(abs, JSON.stringify(scene, null, 2), "utf8");
    return path.relative(this.diagramsRoot, abs).replace(/\\/g, "/").replace(/\.excalidraw$/, "");
  }

  /** URL del editor Excalidraw (lo arranca la primera vez). */
  async editorUrl(): Promise<string> {
    if (this.url && this.child && this.child.exitCode === null) return this.url;
    if (!this.installed) throw new Error("El plugin Excalidraw no está instalado (Plugins → Market → Excalidraw)");
    const port = await freePort();
    const child = spawn(process.execPath, [path.join(this.pluginDir, "dist", "index.js"), "--ui", "--atalaya-root", this.atalayaRoot], {
      env: { PATH: process.env.PATH || "", ATALAYA_UI_PORT: String(port), EXCALIDRAW_DIAGRAMS_DIR: this.diagramsRoot },
      stdio: ["ignore", "ignore", "pipe"],
    });
    child.stderr?.on("data", () => undefined);
    this.child = child;
    const url = `http://localhost:${port}`;
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      if (child.exitCode !== null) throw new Error("El editor Excalidraw no arrancó");
      const ok = await fetch(url + "/").then((r) => r.status < 500, () => false);
      if (ok) return (this.url = url);
      await new Promise((r) => setTimeout(r, 200));
    }
    child.kill();
    throw new Error("El editor Excalidraw no respondió a tiempo");
  }

  stop(): void {
    this.child?.kill();
    this.child = null;
    this.url = null;
  }
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const port = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(port));
    });
  });
}
