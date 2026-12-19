// Parser puro de enlaces de SharePoint/OneDrive (sin red). Formatos soportados:
//  - Enlaces «de compartir» con ruta: https://<t>.sharepoint.com/:f:/r/sites/<sitio>/<biblioteca>/<carpeta>?d=…&e=…
//    (tipo: f carpeta, x Excel, w Word, p PowerPoint, b PDF, t texto, i imagen, u otro, v vídeo)
//  - Enlaces con token: https://<t>.sharepoint.com/:f:/s/<sitio>/<token>?e=… (/:x:/g/personal/<u>/<token>): requieren
//    seguir la redirección con la sesión para conocer la ruta (needsRedirect)
//  - URL directa de carpeta/fichero: https://<t>.sharepoint.com/sites/<sitio>/Shared%20Documents/…
//  - Vista de biblioteca: …/Forms/AllItems.aspx?id=<ruta>[&RootFolder=…] y …/my?id=<ruta> (OneDrive)
//  - Documento de Office online: …/_layouts/15/Doc.aspx?sourcedoc={guid}&file=…
// Nunca contiene ni devuelve datos de sesión.

export type LinkKind = "folder" | "file" | "unknown";

export interface ParsedLink {
  host: string; // <tenant>.sharepoint.com o <tenant>-my.sharepoint.com
  siteUrl: string; // https://host[/sites|teams|personal/<x>]
  /** Ruta relativa al servidor (decodificada) de la carpeta/fichero, si se conoce */
  serverRelativePath?: string;
  /** GUID del documento (Doc.aspx?sourcedoc=) si se conoce */
  sourceDoc?: string;
  /** Pista de tipo por el prefijo /:f:/ etc. */
  kind: LinkKind;
  /** Enlace con token: hay que seguir la redirección con sesión para obtener la ruta */
  needsRedirect: boolean;
  format: "share-path" | "share-token" | "direct" | "library-view" | "doc";
}

const HOST_RE = /^[a-z0-9-]+\.sharepoint\.com$/i;
const SITE_SEGS = new Set(["sites", "teams", "personal"]);
const FILE_TYPES = new Set(["x", "w", "p", "b", "t", "i", "u", "v", "o"]);

function dec(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** Sitio a partir de los segmentos decodificados de la ruta. */
function siteOfSegs(host: string, segs: string[]): { siteUrl: string; rest: string[] } {
  if (segs.length >= 2 && SITE_SEGS.has(segs[0].toLowerCase()))
    return { siteUrl: `https://${host}/${segs[0].toLowerCase()}/${encodeURIComponent(segs[1])}`, rest: segs.slice(2) };
  return { siteUrl: `https://${host}`, rest: segs };
}

const toPath = (segs: string[]) => "/" + segs.join("/");

/** Analiza un enlace de SharePoint/OneDrive. Lanza Error si no es de *.sharepoint.com. */
export function parseSharePointLink(raw: string): ParsedLink {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    throw new Error("Enlace no válido");
  }
  const host = u.host.toLowerCase();
  if (u.protocol !== "https:" || !HOST_RE.test(host)) throw new Error("El enlace debe ser https://<tenant>.sharepoint.com/… o https://<tenant>-my.sharepoint.com/…");
  const rawSegs = u.pathname.split("/").filter(Boolean);
  const segs = rawSegs.map(dec);

  // Enlaces de compartir /:f:/r/… o /:f:/s/…/<token>
  const m = /^:([a-z]):$/i.exec(rawSegs[0] || "");
  if (m && rawSegs.length >= 2) {
    const t = m[1].toLowerCase();
    const kind: LinkKind = t === "f" ? "folder" : FILE_TYPES.has(t) ? "file" : "unknown";
    const mode = rawSegs[1].toLowerCase();
    const after = segs.slice(2);
    if (mode === "r") {
      const { siteUrl } = siteOfSegs(host, after);
      return { host, siteUrl, serverRelativePath: toPath(after), kind, needsRedirect: false, format: "share-path" };
    }
    // s (/sites/<x>), t (/teams/<x>), g (ruta completa, p.ej. personal/<u>): el último segmento es el token
    const prefix = mode === "s" ? ["sites"] : mode === "t" ? ["teams"] : [];
    const { siteUrl } = siteOfSegs(host, [...prefix, ...after.slice(0, -1)]);
    return { host, siteUrl, kind, needsRedirect: true, format: "share-token" };
  }

  const last = (segs[segs.length - 1] || "").toLowerCase();
  // Doc.aspx?sourcedoc={guid}
  if (last === "doc.aspx" || last === "doc2.aspx" || last === "wopiframe.aspx") {
    const { siteUrl } = siteOfSegs(host, segs);
    const g = /\{?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\}?/i.exec(u.searchParams.get("sourcedoc") || "");
    return { host, siteUrl, sourceDoc: g ? g[1].toLowerCase() : undefined, kind: "file", needsRedirect: !g, format: "doc" };
  }
  // Vistas de biblioteca: AllItems.aspx?id=… / onedrive.aspx?id=… / my?id=…
  const id = u.searchParams.get("id") || u.searchParams.get("RootFolder");
  if (id && id.startsWith("/") && (last.endsWith(".aspx") || last === "my")) {
    const p = id.replace(/\/+$/, "");
    const { siteUrl } = siteOfSegs(host, p.split("/").filter(Boolean));
    return { host, siteUrl, serverRelativePath: p, kind: "unknown", needsRedirect: false, format: "library-view" };
  }
  // URL directa
  const { siteUrl, rest } = siteOfSegs(host, segs);
  if (!rest.length || rest[0].startsWith("_")) {
    return { host, siteUrl, kind: "folder", needsRedirect: false, format: "direct" };
  }
  return { host, siteUrl, serverRelativePath: toPath(segs), kind: "unknown", needsRedirect: false, format: "direct" };
}

// ---------- enlaces de Microsoft Teams ----------
// https://teams.microsoft.com/l/team/<threadId>/conversations?groupId=<guid>&tenantId=<guid>
// https://teams.cloud.microsoft/l/team/…            (mismo formato, dominio nuevo)
// https://teams.microsoft.com/l/channel/<threadId>/<nombre canal>?groupId=<guid>&tenantId=<guid>
// https://teams.microsoft.com/l/channel/<threadId>/?groupId=…&channelName=<nombre>
// tenantId se ignora siempre (no se usa para nada).
export interface TeamsLink {
  kind: "team" | "channel";
  groupId: string; // GUID del grupo de M365 (minúsculas)
  threadId?: string; // 19:…@thread.* (id del canal/equipo en Teams)
  channelName?: string;
}

const TEAMS_HOST_RE = /^(teams\.microsoft\.com|teams\.cloud\.microsoft|teams\.live\.com)$/i;
const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** true si el texto parece un enlace de Teams (no valida el resto). */
export function isTeamsLink(raw: string): boolean {
  try {
    return TEAMS_HOST_RE.test(new URL(raw.trim()).host);
  } catch {
    return false;
  }
}

/** Analiza un enlace de equipo o canal de Teams. Lanza Error si no lo es o no trae groupId. */
export function parseTeamsLink(raw: string): TeamsLink {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    throw new Error("Enlace no válido");
  }
  if (u.protocol !== "https:" || !TEAMS_HOST_RE.test(u.host)) throw new Error("No es un enlace de Microsoft Teams");
  const segs = u.pathname.split("/").filter(Boolean).map(dec);
  const i = segs.findIndex((s) => s.toLowerCase() === "team" || s.toLowerCase() === "channel");
  if (i < 0 || segs[i - 1]?.toLowerCase() !== "l") throw new Error("Enlace de Teams no soportado: usa «Obtener vínculo al equipo» o «Obtener vínculo al canal»");
  const groupId = (u.searchParams.get("groupId") || "").trim();
  if (!GUID_RE.test(groupId)) throw new Error("El enlace de Teams no trae un groupId válido");
  const kind = segs[i].toLowerCase() as "team" | "channel";
  const threadId = segs[i + 1] && /^19:.+@thread\./i.test(segs[i + 1]) ? segs[i + 1] : undefined;
  let channelName: string | undefined = (u.searchParams.get("channelName") || "").trim() || undefined;
  if (!channelName && kind === "channel" && segs[i + 2]) channelName = segs[i + 2];
  return { kind: channelName ? "channel" : kind, groupId: groupId.toLowerCase(), threadId, channelName };
}

/** Ruta relativa a la carpeta raíz de una biblioteca, o null si no cuelga de ella (comparación sin mayúsculas). */
export function relToRoot(serverPath: string, root: string): string | null {
  const p = serverPath.replace(/\/+$/, "");
  const r = root.replace(/\/+$/, "");
  if (p.toLowerCase() === r.toLowerCase()) return "/";
  if (!p.toLowerCase().startsWith(r.toLowerCase() + "/")) return null;
  return p.slice(r.length);
}

/** Elige la biblioteca cuya carpeta raíz es el prefijo más largo de la ruta. */
export function pickLibrary<T extends { root: string }>(serverPath: string, libs: T[]): (T & { rel: string }) | null {
  let best: (T & { rel: string }) | null = null;
  for (const l of libs) {
    const rel = relToRoot(serverPath, l.root);
    if (rel !== null && (!best || l.root.length > best.root.length)) best = { ...l, rel };
  }
  return best;
}
