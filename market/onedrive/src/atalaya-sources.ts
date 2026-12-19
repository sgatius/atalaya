// «Añadir a Atalaya» / «Actualizar desde OneDrive»: copia ficheros y carpetas (recursivo) de OneDrive/SharePoint a
// sources/onedrive/<nombre> (sección Documentos de Atalaya, scope global) y registra su origen en un manifiesto oculto.
// Atalaya (tools/sources.mjs) ignora los nombres que empiezan por «.» o «~$», así que el manifiesto
// sources/onedrive/.onedrive-origin.json y los temporales de sources/.tmp/ no se procesan a memoria.
// Escritura atómica: temporal en sources/.tmp/ + rename, para que el watcher nunca vea ficheros a medio escribir.
import { promises as fs } from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import type { Loc } from "./graph.js";

export const MAX_BYTES = 50 * 1024 * 1024; // mismo límite que tools/sources.mjs
export const MANIFEST = ".onedrive-origin.json";
const MAX_FILES = 5000;

/** Lo que necesitamos de OneDrive (OneDrive cumple esta interfaz; los tests usan un doble). */
export interface Remote {
  info(p: string, loc?: Loc): Promise<any>;
  list(p: string, top?: number, loc?: Loc): Promise<any[]>;
  download(p: string, loc?: Loc): Promise<{ bytes: Buffer; name: string; mime: string }>;
}

export interface Origin {
  driveId?: string;
  itemId?: string;
  siteUrl?: string;
  /** Ruta relativa a la ubicación (driveId/itemId) */
  path: string;
}
export interface FileEntry {
  root: string; // rel de la raíz añadida (dentro de sources/onedrive)
  origin: Origin;
  webUrl?: string;
  version: string; // eTag o modified|size
  size?: number;
  modified?: string;
  syncedAt: string;
  deletedRemote?: boolean;
}
export interface RootEntry {
  origin: Origin;
  type: "file" | "folder";
  name: string;
  webUrl?: string;
  addedAt: string;
  updatedAt?: string;
  deletedRemote?: boolean;
}
export interface Manifest {
  version: 1;
  roots: Record<string, RootEntry>;
  files: Record<string, FileEntry>;
}
export interface SyncReport {
  root: string;
  added: string[];
  updated: string[];
  unchanged: number;
  skipped: { path: string; reason: string }[];
  deletedRemote: string[];
  errors: { path: string; error: string }[];
}

const now = () => new Date().toISOString();
export const versionOf = (i: any) => i?.eTag || i?.cTag || `${i?.modified || i?.lastModifiedDateTime || ""}|${i?.size ?? ""}`;
const joinRemote = (a: string, b: string) => `${a === "/" ? "" : a.replace(/\/$/, "")}/${b}`;
const originKey = (o: Origin) => `${o.driveId || ""}|${o.itemId || ""}|${(o.siteUrl || "").toLowerCase().replace(/\/+$/, "")}|${o.path.replace(/\/+$/, "") || "/"}`;

/** Nombre seguro para sources/: sin separadores ni caracteres reservados, sin «.»/«~$» iniciales (Atalaya los ignora). */
export function safeName(n: string): string {
  let s = String(n || "").normalize("NFC").replace(/[\\/:*?"<>|\0\x01-\x1f]/g, "_").trim();
  s = s.replace(/[. ]+$/, "");
  if (s.startsWith(".") || s.startsWith("~$")) s = "_" + s.replace(/^\.+|^~\$/, "");
  if (!s || s === "." || s === "..") s = "_";
  return s.slice(0, 200);
}

export class AtalayaSources {
  readonly sourcesDir: string;
  readonly baseDir: string;
  readonly tmpDir: string;
  readonly manifestFile: string;

  constructor(atalayaRoot: string, private od: Remote, private maxBytes = MAX_BYTES) {
    this.sourcesDir = path.join(atalayaRoot, "sources");
    this.baseDir = path.join(this.sourcesDir, "onedrive");
    this.tmpDir = path.join(this.sourcesDir, ".tmp");
    this.manifestFile = path.join(this.baseDir, MANIFEST);
  }

  async load(): Promise<Manifest> {
    try {
      const m = JSON.parse(await fs.readFile(this.manifestFile, "utf8"));
      return { version: 1, roots: m.roots || {}, files: m.files || {} };
    } catch {
      return { version: 1, roots: {}, files: {} };
    }
  }
  private async save(m: Manifest) {
    await this.atomicWrite(this.manifestFile, Buffer.from(JSON.stringify(m, null, 2) + "\n", "utf8"));
  }
  private async atomicWrite(abs: string, data: Buffer) {
    await fs.mkdir(this.tmpDir, { recursive: true });
    await fs.mkdir(path.dirname(abs), { recursive: true });
    const tmp = path.join(this.tmpDir, `onedrive-${process.pid}-${Date.now()}-${randomBytes(4).toString("hex")}`);
    await fs.writeFile(tmp, data);
    try {
      await fs.rename(tmp, abs);
    } catch (e) {
      await fs.rm(tmp, { force: true });
      throw e;
    }
  }
  /** Ruta absoluta de un rel dentro de sources/onedrive (sin salir de ella). */
  private abs(rel: string): string {
    const a = path.resolve(this.baseDir, ...rel.split("/"));
    if (!a.startsWith(this.baseDir + path.sep)) throw new Error("Ruta fuera de sources/onedrive");
    return a;
  }
  private async exists(rel: string) {
    return fs.access(this.abs(rel)).then(() => true, () => false);
  }

  /** Lista lo añadido (raíces y estado). */
  async linked() {
    const m = await this.load();
    return Object.entries(m.roots).map(([rel, r]) => {
      const files = Object.values(m.files).filter((f) => f.root === rel);
      return { rel, source: `sources/onedrive/${rel}`, ...r, files: files.length, deletedRemoteFiles: files.filter((f) => f.deletedRemote).length };
    });
  }

  /** Copia un fichero o carpeta (recursiva) de OneDrive a sources/onedrive/<nombre>. Si ya estaba añadido, actualiza. */
  async add(p: string, loc: Loc = {}): Promise<SyncReport> {
    const origin: Origin = { driveId: loc.driveId, itemId: loc.itemId, siteUrl: loc.siteUrl, path: p || "/" };
    const m = await this.load();
    const key = originKey(origin);
    const prev = Object.entries(m.roots).find(([, r]) => originKey(r.origin) === key);
    if (prev) return this.syncRoot(m, prev[0], true);
    const info = await this.od.info(origin.path, loc);
    const baseName = safeName(info.name || path.posix.basename(origin.path) || "onedrive");
    let rel = baseName;
    for (let n = 2; m.roots[rel] || Object.keys(m.roots).some((r) => rel.startsWith(r + "/") || r.startsWith(rel + "/")) || (await this.exists(rel)); n++) {
      const ext = info.type === "folder" ? "" : path.extname(baseName);
      rel = `${baseName.slice(0, baseName.length - ext.length)} (${n})${ext}`;
    }
    m.roots[rel] = { origin, type: info.type === "folder" ? "folder" : "file", name: info.name, webUrl: info.webUrl, addedAt: now() };
    return this.syncRoot(m, rel, true, info);
  }

  /** Actualiza desde OneDrive: rel = raíz (o fichero/carpeta dentro de una raíz); sin rel = todo lo añadido. */
  async update(rel?: string): Promise<SyncReport[]> {
    const m = await this.load();
    const clean = rel?.replace(/^sources\/onedrive\//, "").replace(/\/+$/, "");
    const roots = Object.keys(m.roots).filter((r) => !clean || r === clean || clean.startsWith(r + "/"));
    if (clean && !roots.length) throw new Error(`«${clean}» no se añadió desde OneDrive`);
    const out: SyncReport[] = [];
    for (const r of roots) out.push(await this.syncRoot(m, r, false));
    return out;
  }

  private async syncRoot(m: Manifest, rel: string, adding: boolean, info0?: any): Promise<SyncReport> {
    const root = m.roots[rel];
    const loc: Loc = { driveId: root.origin.driveId, itemId: root.origin.itemId, siteUrl: root.origin.siteUrl };
    const rep: SyncReport = { root: `sources/onedrive/${rel}`, added: [], updated: [], unchanged: 0, skipped: [], deletedRemote: [], errors: [] };
    let info = info0;
    if (!info) {
      try {
        info = await this.od.info(root.origin.path, loc);
      } catch (e) {
        if (/404|not ?found|no existe|itemNotFound/i.test(String((e as any)?.message) + String((e as any)?.status))) {
          root.deletedRemote = true;
          for (const [f, e2] of Object.entries(m.files)) if (e2.root === rel) {
            e2.deletedRemote = true;
            rep.deletedRemote.push(`sources/onedrive/${f}`);
          }
          await this.save(m);
          return rep;
        }
        throw e;
      }
    }
    delete root.deletedRemote;
    root.webUrl = info.webUrl || root.webUrl;
    // Recorre el remoto
    const remote: { rel: string; path: string; item: any }[] = [];
    if (info.type === "folder") await this.walk(root.origin.path, rel, loc, remote, rep);
    else remote.push({ rel, path: root.origin.path, item: info });
    const seen = new Set<string>();
    for (const r of remote) {
      seen.add(r.rel);
      const prev = m.files[r.rel];
      const ver = versionOf(r.item);
      if (r.item.size != null && r.item.size > this.maxBytes) {
        rep.skipped.push({ path: r.path, reason: `supera ${Math.round(this.maxBytes / 1048576)} MB (${r.item.size} bytes)` });
        continue;
      }
      if (prev && prev.version === ver && !prev.deletedRemote && (await this.exists(r.rel))) {
        rep.unchanged++;
        continue;
      }
      try {
        const f = await this.od.download(r.path, loc);
        if (f.bytes.length > this.maxBytes) {
          rep.skipped.push({ path: r.path, reason: `supera ${Math.round(this.maxBytes / 1048576)} MB` });
          continue;
        }
        await this.atomicWrite(this.abs(r.rel), f.bytes);
        m.files[r.rel] = { root: rel, origin: { ...loc, path: r.path }, webUrl: r.item.webUrl, version: ver, size: f.bytes.length, modified: r.item.modified, syncedAt: now() };
        (prev ? rep.updated : rep.added).push(`sources/onedrive/${r.rel}`);
      } catch (e) {
        rep.errors.push({ path: r.path, error: e instanceof Error ? e.message : String(e) });
      }
    }
    // Borrados en OneDrive: se avisa, no se borra en Atalaya
    for (const [f, e] of Object.entries(m.files)) {
      if (e.root !== rel || seen.has(f)) continue;
      if (!e.deletedRemote) e.deletedRemote = true;
      rep.deletedRemote.push(`sources/onedrive/${f}`);
    }
    for (const f of seen) if (m.files[f]) delete m.files[f].deletedRemote;
    if (!adding) root.updatedAt = now();
    await this.save(m);
    return rep;
  }

  private async walk(p: string, rel: string, loc: Loc, out: { rel: string; path: string; item: any }[], rep: SyncReport) {
    let items: any[];
    try {
      items = await this.od.list(p, MAX_FILES, loc);
    } catch (e) {
      rep.errors.push({ path: p, error: e instanceof Error ? e.message : String(e) });
      return;
    }
    const used = new Set<string>();
    for (const it of items) {
      if (out.length >= MAX_FILES) {
        rep.skipped.push({ path: p, reason: `límite de ${MAX_FILES} ficheros por copia` });
        return;
      }
      let n = safeName(it.name);
      for (let k = 2; used.has(n.toLowerCase()); k++) n = `${safeName(it.name)} (${k})`;
      used.add(n.toLowerCase());
      const rp = joinRemote(p, it.name);
      if (it.type === "folder") await this.walk(rp, `${rel}/${n}`, loc, out, rep);
      else out.push({ rel: `${rel}/${n}`, path: rp, item: it });
    }
  }
}
