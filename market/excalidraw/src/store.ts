import { promises as fs } from "node:fs";
import path from "node:path";

export interface TreeNode {
  name: string;
  path: string; // relativo a la raíz, con "/"
  type: "folder" | "diagram";
  children?: TreeNode[];
  mtime?: string;
}

export const EXT = ".excalidraw";
export const DEFAULT_BG = "#f5faff";
/** Exportación SVG junto al diagrama (la escribe el editor web al guardar). */
export const svgSidecar = (p: string) => p.slice(0, -EXT.length) + ".svg";

export class DiagramStore {
  constructor(readonly root: string) {}

  /** Resuelve una ruta relativa impidiendo salir de la raíz. */
  resolve(rel: string): string {
    const clean = String(rel || "").replace(/\\/g, "/").replace(/^\/+/, "");
    const abs = path.resolve(this.root, clean);
    if (abs !== this.root && !abs.startsWith(this.root + path.sep)) throw new Error("Ruta fuera de la carpeta de diagramas");
    return abs;
  }

  static diagramPath(rel: string): string {
    const clean = String(rel || "").trim();
    if (!clean) throw new Error("Falta la ruta del diagrama");
    return clean.endsWith(EXT) ? clean : clean + EXT;
  }

  async ensureRoot(): Promise<void> {
    await fs.mkdir(this.root, { recursive: true });
  }

  async tree(rel = ""): Promise<TreeNode[]> {
    await this.ensureRoot();
    const dir = this.resolve(rel);
    const entries = await fs.readdir(dir, { withFileTypes: true });
    const nodes: TreeNode[] = [];
    for (const e of entries) {
      if (e.name.startsWith(".")) continue;
      const childRel = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        nodes.push({ name: e.name, path: childRel, type: "folder", children: await this.tree(childRel) });
      } else if (e.isFile() && e.name.endsWith(EXT)) {
        const st = await fs.stat(path.join(dir, e.name));
        nodes.push({ name: e.name.slice(0, -EXT.length), path: childRel, type: "diagram", mtime: st.mtime.toISOString() });
      }
    }
    return nodes.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name, "es") : a.type === "folder" ? -1 : 1));
  }

  async read(rel: string): Promise<unknown> {
    const raw = await fs.readFile(this.resolve(DiagramStore.diagramPath(rel)), "utf8");
    return JSON.parse(raw);
  }

  async write(rel: string, scene: unknown): Promise<string> {
    const p = DiagramStore.diagramPath(rel);
    const abs = this.resolve(p);
    const data = normalizeScene(scene);
    await fs.mkdir(path.dirname(abs), { recursive: true });
    const tmp = `${abs}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(data, null, 2), "utf8");
    await fs.rename(tmp, abs);
    return p;
  }

  /** Guarda la exportación SVG del editor junto al diagrama. */
  async writeSvg(rel: string, svg: string): Promise<void> {
    if (!/^\s*(<\?xml[^>]*>\s*)?<svg[\s>/]/i.test(svg)) throw new Error("SVG no válido");
    const abs = this.resolve(svgSidecar(DiagramStore.diagramPath(rel)));
    await fs.writeFile(abs, svg, "utf8");
  }

  /** SVG del editor si es igual o más reciente que el diagrama; si no, null. */
  async readFreshSvg(rel: string): Promise<string | null> {
    const abs = this.resolve(DiagramStore.diagramPath(rel));
    try {
      const [d, s] = await Promise.all([fs.stat(abs), fs.stat(svgSidecar(abs))]);
      return s.mtimeMs + 1000 >= d.mtimeMs ? await fs.readFile(svgSidecar(abs), "utf8") : null;
    } catch {
      return null;
    }
  }

  async mkdir(rel: string): Promise<void> {
    await fs.mkdir(this.resolve(rel), { recursive: true });
  }

  async remove(rel: string, recursive = false): Promise<void> {
    const abs = this.resolve(rel);
    if (abs === this.root) throw new Error("No se puede borrar la raíz");
    const st = await fs.stat(abs);
    if (st.isDirectory()) {
      if (!recursive) return fs.rmdir(abs); // solo vacías
      // Recursivo solo si dentro no hay más que diagramas, sus SVG y carpetas.
      const check = async (dir: string): Promise<void> => {
        for (const e of await fs.readdir(dir, { withFileTypes: true })) {
          if (e.isDirectory()) await check(path.join(dir, e.name));
          else if (!/\.(excalidraw|svg)$/.test(e.name) && e.name !== ".DS_Store") throw new Error(`La carpeta contiene otros ficheros (${e.name})`);
        }
      };
      await check(abs);
      return fs.rm(abs, { recursive: true });
    }
    else if (abs.endsWith(EXT)) {
      await fs.unlink(abs);
      await fs.unlink(svgSidecar(abs)).catch(() => undefined);
    }
    else throw new Error("Solo se borran diagramas .excalidraw o carpetas vacías");
  }

  async rename(from: string, to: string): Promise<string> {
    const src = this.resolve(from);
    const st = await fs.stat(src);
    const target = st.isDirectory() ? to : DiagramStore.diagramPath(to);
    const dst = this.resolve(target);
    await fs.access(dst).then(
      () => { throw new Error("Ya existe el destino"); },
      () => undefined,
    );
    await fs.mkdir(path.dirname(dst), { recursive: true });
    await fs.rename(src, dst);
    if (!st.isDirectory()) await fs.rename(svgSidecar(src), svgSidecar(dst)).catch(() => undefined);
    return target;
  }
}

/** Acepta una escena Excalidraw completa o solo un array de elementos. */
export function normalizeScene(scene: unknown): Record<string, unknown> {
  const s = (Array.isArray(scene) ? { elements: scene } : scene) as Record<string, unknown> | null;
  if (!s || typeof s !== "object" || !Array.isArray(s.elements)) throw new Error("La escena debe tener 'elements' (array)");
  const appState = (s.appState as Record<string, unknown>) || {};
  return {
    type: "excalidraw",
    version: 2,
    source: "atalaya-excalidraw",
    elements: s.elements,
    appState: { gridSize: appState.gridSize ?? null, viewBackgroundColor: appState.viewBackgroundColor ?? DEFAULT_BG },
    files: (s.files as object) || {},
  };
}
