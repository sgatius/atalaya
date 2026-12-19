// Accesos guardados (favoritos) y recientes de la pantalla, en plugins/onedrive/ (fuera de git):
// onedrive-favorites.json y onedrive-recents.json. Solo ubicaciones (nombre, siteUrl, driveId, itemId, ruta, enlace);
// nunca cookies, tokens ni datos de sesión.
import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

export type FavKind = "folder" | "file" | "site" | "library" | "team" | "channel" | "link";
export const FAV_KINDS: FavKind[] = ["folder", "file", "site", "library", "team", "channel", "link"];
export interface Location {
  label: string;
  kind?: FavKind;
  webUrl?: string;
  mimeType?: string;
  ext?: string;
  teamId?: string;
  groupId?: string;
  siteUrl?: string;
  driveId?: string;
  itemId?: string;
  path: string;
  link?: string;
}
export interface Favorite extends Location {
  id: string;
  createdAt: string;
  uses?: number;
  lastUsedAt?: string;
  /** Color del tile en Inicio (de FAV_COLORS); sin él, automático por tipo. */
  color?: FavColor;
}
export interface Recent extends Location {
  id: string;
  openedAt: string;
}

export const MAX_RECENTS = 15;
/** Paleta de colores de los tiles de Inicio (la pantalla tiene la misma lista en web/app.js). */
export const FAV_COLORS = ["blue", "indigo", "violet", "pink", "red", "orange", "amber", "green", "teal", "slate"] as const;
export type FavColor = (typeof FAV_COLORS)[number];
/** Valida un color: de la paleta, o undefined (automático). Cualquier otro valor es un error. */
export function cleanColor(v: unknown): FavColor | undefined {
  if (v == null || v === "" || v === "auto") return undefined;
  if (typeof v === "string" && (FAV_COLORS as readonly string[]).includes(v)) return v as FavColor;
  throw new Error("Color no válido");
}
const str = (v: unknown, max = 2048) => (typeof v === "string" && v.length <= max ? v : undefined);

/** Normaliza una ubicación recibida del navegador (descarta campos extra y enlaces no https). */
export function cleanLocation(b: any): Location {
  const link = str(b?.link);
  const webUrl = str(b?.webUrl);
  const kind = FAV_KINDS.includes(b?.kind) ? (b.kind as FavKind) : undefined;
  const name = (str(b?.label, 200) || "").trim();
  const ext = (str(b?.ext, 16) || (kind === "file" ? (/\.([A-Za-z0-9]{1,10})$/.exec(str(b?.path) || name)?.[1] ?? "") : "")).toLowerCase() || undefined;
  return {
    label: name,
    ...(kind ? { kind } : {}),
    ...(webUrl?.startsWith("https://") ? { webUrl } : {}),
    ...(str(b?.mimeType, 200) ? { mimeType: str(b?.mimeType, 200) } : {}),
    ...(ext ? { ext } : {}),
    ...(str(b?.teamId, 300) ? { teamId: str(b?.teamId, 300) } : {}),
    ...(str(b?.groupId, 100) ? { groupId: str(b?.groupId, 100) } : {}),
    siteUrl: str(b?.siteUrl),
    driveId: str(b?.driveId, 300),
    itemId: str(b?.itemId, 300),
    path: str(b?.path) || "/",
    link: link?.startsWith("https://") ? link : undefined,
  };
}

/** Clave de identidad de una ubicación (para deduplicar recientes). */
export function locationKey(l: Partial<Location>): string {
  if (l.driveId && l.itemId) return `i:${l.driveId}|${l.itemId}`;
  if (l.driveId || l.siteUrl) return `p:${l.siteUrl || ""}|${l.driveId || ""}|${l.path || "/"}`;
  if (l.link) return `l:${l.link}`;
  return `p:||${l.path || "/"}`;
}

/** Tipo de un favorito; los de versiones anteriores (sin tipo) son ubicaciones: sitio si solo hay siteUrl, si no carpeta. */
export function kindOf(l: Partial<Location>): FavKind {
  if (l.kind && FAV_KINDS.includes(l.kind)) return l.kind;
  if (l.siteUrl && !l.driveId && !l.itemId) return "site";
  if (!l.driveId && !l.siteUrl && !l.itemId && l.link) return "link";
  return "folder";
}

/** Identidad de un favorito (para deduplicar y pintar ★): tipo + elemento. */
export function favoriteKey(l: Partial<Location>): string {
  const k = kindOf(l);
  const low = (v?: string) => (v || "").toLowerCase().replace(/\/+$/, "");
  if (k === "site") return `site:${low(l.siteUrl || l.link)}`;
  if (k === "team") return `team:${low(l.teamId || l.groupId || l.siteUrl)}`;
  if (k === "link") return `link:${l.link || ""}`;
  const p = low(l.path || "/") || "/";
  const where = l.driveId || l.itemId ? `${l.driveId || ""}|${l.itemId || ""}` : low(l.siteUrl);
  return `${k === "file" ? "file" : "loc"}:${where}|${p}`;
}

/** Migra favoritos antiguos: añade `kind` y quita duplicados (se queda el primero, suma usos). */
export function migrateFavorites(list: any[]): Favorite[] {
  const out: Favorite[] = [];
  const seen = new Map<string, Favorite>();
  for (const raw of list) {
    if (!raw || typeof raw !== "object" || !raw.id) continue;
    const f: Favorite = { ...raw, kind: kindOf(raw) };
    if (f.color !== undefined && !(FAV_COLORS as readonly string[]).includes(f.color)) delete f.color;
    const k = favoriteKey(f);
    const prev = seen.get(k);
    if (prev) {
      prev.uses = (prev.uses || 0) + (f.uses || 0);
      if ((f.lastUsedAt || "") > (prev.lastUsedAt || "")) prev.lastUsedAt = f.lastUsedAt;
      continue;
    }
    seen.set(k, f);
    out.push(f);
  }
  return out;
}

export type FavGroup = "folders" | "files" | "places";
export const groupOf = (f: Partial<Location>): FavGroup => {
  const k = kindOf(f);
  return k === "folder" || k === "link" ? "folders" : k === "file" ? "files" : "places";
};
/** Agrupa favoritos para la pantalla de Inicio (manteniendo el orden recibido). */
export function groupFavorites(list: Favorite[]): Record<FavGroup, Favorite[]> {
  const g: Record<FavGroup, Favorite[]> = { folders: [], files: [], places: [] };
  for (const f of list) g[groupOf(f)].push(f);
  return g;
}

/** Inserta una ubicación al principio de los recientes, sin duplicados y con máximo `max`. */
export function pushRecent(list: Recent[], loc: Location, now = new Date().toISOString(), max = MAX_RECENTS): Recent[] {
  const k = locationKey(loc);
  const prev = list.find((r) => locationKey(r) === k);
  const entry: Recent = { ...loc, label: loc.label || prev?.label || loc.path, id: prev?.id || randomUUID(), openedAt: now };
  return [entry, ...list.filter((r) => locationKey(r) !== k)].slice(0, max);
}

/** Ordena favoritos: "manual" (orden guardado) o "uses" (más usados primero, empate por último uso). */
export function sortFavorites(list: Favorite[], by: "manual" | "uses" = "manual"): Favorite[] {
  if (by !== "uses") return [...list];
  return [...list].sort((a, b) => (b.uses || 0) - (a.uses || 0) || (b.lastUsedAt || "").localeCompare(a.lastUsedAt || ""));
}

/** Mueve un favorito una posición arriba (-1) o abajo (+1). */
export function moveFavorite(list: Favorite[], id: string, dir: -1 | 1): Favorite[] {
  const i = list.findIndex((f) => f.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return list;
  const out = [...list];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

async function readArr(file: string, key: string): Promise<any[]> {
  try {
    const d = JSON.parse(await fs.readFile(file, "utf8"));
    return Array.isArray(d[key]) ? d[key] : [];
  } catch {
    return [];
  }
}

export class Favorites {
  constructor(private dir: string) {}
  private get file() {
    return path.join(this.dir, "onedrive-favorites.json");
  }
  private get recentsFile() {
    return path.join(this.dir, "onedrive-recents.json");
  }
  private async write(file: string, data: unknown) {
    await fs.mkdir(this.dir, { recursive: true });
    await fs.writeFile(file, JSON.stringify(data, null, 2), { mode: 0o600 });
  }
  async list(sort: "manual" | "uses" = "manual"): Promise<Favorite[]> {
    return sortFavorites(migrateFavorites(await readArr(this.file, "favorites")), sort);
  }
  /** Favoritos con su clave de identidad (para que la pantalla pinte ★). */
  async listWithKeys(sort: "manual" | "uses" = "manual") {
    return (await this.list(sort)).map((f) => ({ ...f, key: favoriteKey(f) }));
  }
  /** Marca o desmarca un elemento como favorito en un clic. */
  async toggle(b: any): Promise<{ favorite: boolean; item?: Favorite }> {
    const loc = cleanLocation(b);
    const k = favoriteKey(loc);
    const all = await this.list();
    const hit = all.find((f) => favoriteKey(f) === k);
    if (hit) {
      await this.save(all.filter((f) => f.id !== hit.id));
      return { favorite: false };
    }
    return { favorite: true, item: await this.add(b) };
  }
  private save(f: Favorite[]) {
    return this.write(this.file, { favorites: f });
  }
  async add(b: any): Promise<Favorite> {
    const loc = cleanLocation(b);
    if (!loc.label) throw new Error("Falta el nombre del acceso");
    if (!loc.kind) loc.kind = kindOf(loc);
    const all = await this.list();
    const dup = all.find((f) => favoriteKey(f) === favoriteKey(loc));
    if (dup) return dup;
    if (all.length >= 200) throw new Error("Demasiados accesos guardados");
    const fav: Favorite = { ...loc, id: randomUUID(), createdAt: new Date().toISOString(), uses: 0 };
    await this.save([...all, fav]);
    return fav;
  }
  async remove(id: string) {
    await this.save((await this.list()).filter((f) => f.id !== id));
  }
  async rename(id: string, label: string) {
    const l = label.trim().slice(0, 200);
    if (!l) throw new Error("Nombre vacío");
    await this.save((await this.list()).map((f) => (f.id === id ? { ...f, label: l } : f)));
  }
  async setColor(id: string, color: unknown) {
    const c = cleanColor(color);
    await this.save((await this.list()).map((f) => {
      if (f.id !== id) return f;
      const { color: _old, ...rest } = f;
      return c ? { ...rest, color: c } : rest;
    }));
  }
  async move(id: string, dir: -1 | 1) {
    await this.save(moveFavorite(await this.list(), id, dir));
  }
  async use(id: string) {
    const now = new Date().toISOString();
    await this.save((await this.list()).map((f) => (f.id === id ? { ...f, uses: (f.uses || 0) + 1, lastUsedAt: now } : f)));
  }
  async recents(): Promise<Recent[]> {
    return readArr(this.recentsFile, "recents");
  }
  async addRecent(b: any): Promise<Recent[]> {
    const r = pushRecent(await this.recents(), cleanLocation(b));
    await this.write(this.recentsFile, { recents: r });
    return r;
  }
  async removeRecent(id?: string) {
    await this.write(this.recentsFile, { recents: id ? (await this.recents()).filter((r) => r.id !== id) : [] });
  }
}
