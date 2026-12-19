import { promises as fs } from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export interface TreeNode {
  name: string;
  path: string; // relativo a la raíz, con "/" (las notas sin extensión)
  type: "folder" | "note";
  children?: TreeNode[];
  mtime?: string;
}

export interface TrashItem {
  id: string;
  path: string;
  type: "folder" | "note";
  deletedAt: string;
}

export interface Version {
  id: string; // nombre del snapshot
  date: string;
  size: number;
}

export const EXT = ".html";
const HIDDEN = new Set([".history", ".trash", ".assets", ".gitignore", ".DS_Store"]);
const DAY = 24 * 3600 * 1000;

/** Quita lo peligroso del HTML de una nota (scripts, iframes, manejadores on*, javascript:). */
export function sanitizeHtml(html: string): string {
  return String(html ?? "")
    .replace(/<\s*(script|iframe|object|embed|form)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, "")
    .replace(/<\s*\/?\s*(script|iframe|object|embed|form|meta|link|base)\b[^>]*>/gi, "")
    .replace(/<[a-z][^>]*>/gi, (tag) =>
      tag
        .replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
        .replace(/(href|src)\s*=\s*(["'])\s*(javascript|vbscript):[^"']*\2/gi, '$1="#"'),
    );
}

/** Texto plano aproximado de una nota HTML (para agentes y búsquedas). */
export function htmlToText(html: string): string {
  return String(html || "")
    .replace(/<(br|\/p|\/div|\/h[1-6]|\/li|\/blockquote|\/tr)\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>/gi, "- ")
    .replace(/<img[^>]*data-excalidraw="([^"]*)"[^>]*>/gi, "[diagrama: $1]")
    .replace(/<img[^>]*>/gi, "[imagen]")
    .replace(/<video[\s\S]*?<\/video>/gi, "[vídeo]")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export class NoteStore {
  constructor(readonly root: string, readonly opts: { trashDays: number; historyMax: number; historyIntervalSec: number }) {}

  /** Resuelve una ruta relativa impidiendo salir de la raíz y entrar en carpetas internas. */
  resolve(rel: string): string {
    const clean = String(rel || "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
    if (clean.split("/").some((s) => s.startsWith("."))) throw new Error("Ruta no válida");
    const abs = path.resolve(this.root, clean);
    if (abs !== this.root && !abs.startsWith(this.root + path.sep)) throw new Error("Ruta fuera del cuaderno");
    return abs;
  }

  static notePath(rel: string): string {
    const clean = String(rel || "").trim().replace(/^\/+|\/+$/g, "");
    if (!clean) throw new Error("Falta la ruta de la nota");
    return clean.endsWith(EXT) ? clean.slice(0, -EXT.length) : clean;
  }

  private noteFile(rel: string): string {
    return this.resolve(NoteStore.notePath(rel) + EXT);
  }

  private historyDir(rel: string): string {
    this.resolve(NoteStore.notePath(rel)); // valida la ruta
    return path.join(this.root, ".history", NoteStore.notePath(rel));
  }

  async ensureRoot(): Promise<void> {
    await fs.mkdir(this.root, { recursive: true });
    for (const d of [".history", ".trash", ".assets"]) await fs.mkdir(path.join(this.root, d), { recursive: true });
    // Cuaderno personal: nunca se versiona, aunque la carpeta configurada esté dentro de un repo.
    const gi = path.join(this.root, ".gitignore");
    await fs.access(gi).catch(() => fs.writeFile(gi, "# Cuaderno personal de atalaya-notes: no se versiona\n*\n", "utf8"));
  }

  async tree(rel = ""): Promise<TreeNode[]> {
    await this.ensureRoot();
    const dir = this.resolve(rel);
    const entries = await fs.readdir(dir, { withFileTypes: true });
    const nodes: TreeNode[] = [];
    for (const e of entries) {
      if (e.name.startsWith(".") || HIDDEN.has(e.name)) continue;
      if (e.isDirectory()) {
        const childRel = rel ? `${rel}/${e.name}` : e.name;
        nodes.push({ name: e.name, path: childRel, type: "folder", children: await this.tree(childRel) });
      } else if (e.isFile() && e.name.endsWith(EXT)) {
        const name = e.name.slice(0, -EXT.length);
        const st = await fs.stat(path.join(dir, e.name));
        nodes.push({ name, path: rel ? `${rel}/${name}` : name, type: "note", mtime: st.mtime.toISOString() });
      }
    }
    return nodes.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name, "es") : a.type === "folder" ? -1 : 1));
  }

  async read(rel: string): Promise<{ path: string; html: string; mtime: string }> {
    const abs = this.noteFile(rel);
    const [html, st] = await Promise.all([fs.readFile(abs, "utf8"), fs.stat(abs)]);
    return { path: NoteStore.notePath(rel), html, mtime: st.mtime.toISOString() };
  }

  async exists(rel: string): Promise<boolean> {
    return fs.access(this.resolve(rel)).then(() => true, () => false);
  }

  async noteExists(rel: string): Promise<boolean> {
    return fs.access(this.noteFile(rel)).then(() => true, () => false);
  }

  /** Guarda una nota. Antes guarda la versión anterior en el historial si hace más de historyIntervalSec del último snapshot. */
  async write(rel: string, html: string, opts: { forceSnapshot?: boolean } = {}): Promise<string> {
    const p = NoteStore.notePath(rel);
    const abs = this.noteFile(p);
    const clean = sanitizeHtml(html);
    const prev = await fs.readFile(abs, "utf8").catch(() => null);
    if (prev !== null && prev === clean) return p;
    if (prev !== null && prev.trim()) await this.snapshot(p, prev, opts.forceSnapshot);
    await fs.mkdir(path.dirname(abs), { recursive: true });
    const tmp = `${abs}.${process.pid}.tmp`;
    await fs.writeFile(tmp, clean, "utf8");
    await fs.rename(tmp, abs);
    return p;
  }

  private async snapshot(p: string, content: string, force = false): Promise<void> {
    const dir = this.historyDir(p);
    await fs.mkdir(dir, { recursive: true });
    const list = (await fs.readdir(dir)).filter((f) => f.endsWith(EXT)).sort();
    const last = list[list.length - 1];
    if (!force && last) {
      const st = await fs.stat(path.join(dir, last));
      if (Date.now() - st.mtimeMs < this.opts.historyIntervalSec * 1000) return;
    }
    const id = new Date().toISOString().replace(/[:.]/g, "-") + EXT;
    await fs.writeFile(path.join(dir, id), content, "utf8");
    list.push(id);
    const extra = list.length - this.opts.historyMax;
    for (let i = 0; i < extra; i++) await fs.unlink(path.join(dir, list[i])).catch(() => undefined);
  }

  async history(rel: string): Promise<Version[]> {
    const dir = this.historyDir(rel);
    const files = await fs.readdir(dir).catch(() => [] as string[]);
    const out: Version[] = [];
    for (const f of files.filter((x) => x.endsWith(EXT)).sort().reverse()) {
      const st = await fs.stat(path.join(dir, f));
      out.push({ id: f.slice(0, -EXT.length), date: st.mtime.toISOString(), size: st.size });
    }
    return out;
  }

  async readVersion(rel: string, id: string): Promise<string> {
    if (!/^[0-9TZ-]+$/.test(id)) throw new Error("Versión no válida");
    return fs.readFile(path.join(this.historyDir(rel), id + EXT), "utf8");
  }

  /** Restaura una versión: la actual pasa al historial (siempre) y la versión elegida pasa a ser la actual. */
  async restoreVersion(rel: string, id: string): Promise<void> {
    const html = await this.readVersion(rel, id);
    await this.write(rel, html, { forceSnapshot: true });
  }

  async mkdir(rel: string): Promise<void> {
    if (!String(rel || "").trim()) throw new Error("Falta la carpeta");
    await fs.mkdir(this.resolve(rel), { recursive: true });
  }

  /** Nombre de borrador libre en una carpeta: «Borrador 2026-11-07 18-20». */
  async draftName(folder = ""): Promise<string> {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const base = `Borrador ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}-${pad(d.getMinutes())}`;
    for (let i = 1; ; i++) {
      const name = i === 1 ? base : `${base} (${i})`;
      const rel = folder ? `${folder}/${name}` : name;
      if (!(await this.noteExists(rel))) return rel;
    }
  }

  async rename(from: string, to: string): Promise<string> {
    const isNote = await this.noteExists(from);
    const src = isNote ? this.noteFile(from) : this.resolve(from);
    await fs.stat(src);
    const target = isNote ? NoteStore.notePath(to) : String(to).replace(/^\/+|\/+$/g, "");
    const dst = isNote ? this.noteFile(target) : this.resolve(target);
    if (dst === src) return target;
    await fs.access(dst).then(() => { throw new Error("Ya existe el destino"); }, () => undefined);
    await fs.mkdir(path.dirname(dst), { recursive: true });
    await fs.rename(src, dst);
    // El historial acompaña a la nota (o a todas las notas de la carpeta).
    const hSrc = path.join(this.root, ".history", isNote ? NoteStore.notePath(from) : from);
    const hDst = path.join(this.root, ".history", target);
    if (await fs.access(hSrc).then(() => true, () => false)) {
      await fs.mkdir(path.dirname(hDst), { recursive: true });
      await fs.rename(hSrc, hDst).catch(() => undefined);
    }
    return target;
  }

  /** Mueve una nota o carpeta (con su historial) a la papelera. */
  async trash(rel: string): Promise<TrashItem> {
    const isNote = await this.noteExists(rel);
    const p = isNote ? NoteStore.notePath(rel) : String(rel).replace(/^\/+|\/+$/g, "");
    const src = isNote ? this.noteFile(p) : this.resolve(p);
    if (src === this.root) throw new Error("No se puede borrar la raíz");
    await fs.stat(src);
    const id = `${Date.now()}-${crypto.randomBytes(3).toString("hex")}`;
    const dir = path.join(this.root, ".trash", id);
    await fs.mkdir(dir, { recursive: true });
    await fs.rename(src, path.join(dir, "item"));
    const hSrc = path.join(this.root, ".history", p);
    await fs.rename(hSrc, path.join(dir, "history")).catch(() => undefined);
    const item: TrashItem = { id, path: p, type: isNote ? "note" : "folder", deletedAt: new Date().toISOString() };
    await fs.writeFile(path.join(dir, "meta.json"), JSON.stringify(item, null, 2), "utf8");
    return item;
  }

  async listTrash(): Promise<TrashItem[]> {
    const base = path.join(this.root, ".trash");
    const out: TrashItem[] = [];
    for (const id of await fs.readdir(base).catch(() => [] as string[])) {
      try {
        out.push(JSON.parse(await fs.readFile(path.join(base, id, "meta.json"), "utf8")));
      } catch { /* entrada corrupta: se ignora */ }
    }
    return out.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
  }

  private trashDir(id: string): string {
    if (!/^[0-9]+-[0-9a-f]+$/.test(id)) throw new Error("Elemento de papelera no válido");
    return path.join(this.root, ".trash", id);
  }

  /** Restaura desde la papelera; si la ruta original está ocupada, añade « (restaurada)». */
  async restoreTrash(id: string): Promise<string> {
    const dir = this.trashDir(id);
    const meta: TrashItem = JSON.parse(await fs.readFile(path.join(dir, "meta.json"), "utf8"));
    let target = meta.path;
    const abs = (t: string) => (meta.type === "note" ? this.noteFile(t) : this.resolve(t));
    for (let i = 1; await fs.access(abs(target)).then(() => true, () => false); i++) target = `${meta.path} (restaurada${i > 1 ? " " + i : ""})`;
    await fs.mkdir(path.dirname(abs(target)), { recursive: true });
    await fs.rename(path.join(dir, "item"), abs(target));
    const hDst = path.join(this.root, ".history", target);
    await fs.mkdir(path.dirname(hDst), { recursive: true });
    await fs.rename(path.join(dir, "history"), hDst).catch(() => undefined);
    await fs.rm(dir, { recursive: true, force: true });
    return target;
  }

  async deleteTrash(id: string): Promise<void> {
    await fs.rm(this.trashDir(id), { recursive: true, force: true });
  }

  /** Vacía la papelera: todo, o solo lo borrado hace más de `olderThanDays` días. Devuelve cuántos elementos eliminó. */
  async emptyTrash(olderThanDays?: number): Promise<number> {
    let n = 0;
    for (const it of await this.listTrash()) {
      if (olderThanDays !== undefined && Date.now() - Date.parse(it.deletedAt) < olderThanDays * DAY) continue;
      await this.deleteTrash(it.id);
      n++;
    }
    return n;
  }

  async purgeOldTrash(): Promise<number> {
    return this.emptyTrash(this.opts.trashDays);
  }

  /** Guarda un fichero adjunto (imagen/vídeo) y devuelve su nombre. */
  async saveAsset(data: Buffer, ext: string): Promise<string> {
    const clean = ext.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "bin";
    const name = `${Date.now()}-${crypto.randomBytes(4).toString("hex")}.${clean}`;
    await fs.writeFile(path.join(this.root, ".assets", name), data);
    return name;
  }

  assetFile(name: string): string {
    if (!/^[0-9]+-[0-9a-f]+\.[a-z0-9]{1,5}$/.test(name)) throw new Error("Adjunto no válido");
    return path.join(this.root, ".assets", name);
  }

  async search(query: string, limit = 30): Promise<Array<{ path: string; snippet: string }>> {
    const q = query.toLowerCase().trim();
    if (!q) return [];
    const out: Array<{ path: string; snippet: string }> = [];
    const walk = async (nodes: TreeNode[]) => {
      for (const n of nodes) {
        if (out.length >= limit) return;
        if (n.type === "folder") { await walk(n.children || []); continue; }
        const text = htmlToText((await this.read(n.path)).html);
        const i = text.toLowerCase().indexOf(q);
        if (i >= 0 || n.path.toLowerCase().includes(q)) {
          out.push({ path: n.path, snippet: i >= 0 ? text.slice(Math.max(0, i - 60), i + 100).replace(/\s+/g, " ") : "" });
        }
      }
    };
    await walk(await this.tree());
    return out;
  }
}
