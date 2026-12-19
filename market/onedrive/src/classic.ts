// Utilidades puras para la API REST clásica de SharePoint (/_api/web/...) usada como alternativa a /_api/v2.0
// cuando el tenant bloquea v2.0 con autenticación por cookie. Convierte las respuestas clásicas a forma Graph
// (driveItem) para que las tools mantengan su contrato.

const GUID_RE = /^\{?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\}?$/i;

/** Devuelve el GUID normalizado (minúsculas, sin llaves) o null. */
export function asGuid(s?: string): string | null {
  const m = s ? GUID_RE.exec(s.trim()) : null;
  return m ? m[1].toLowerCase() : null;
}

function guidToBytes(g: string): Buffer {
  const h = g.replace(/-/g, "");
  const b = Buffer.from(h, "hex");
  // Orden .NET: los tres primeros grupos en little-endian
  return Buffer.concat([Buffer.from(b.subarray(0, 4)).reverse(), Buffer.from(b.subarray(4, 6)).reverse(), Buffer.from(b.subarray(6, 8)).reverse(), b.subarray(8)]);
}
function bytesToGuid(b: Buffer): string {
  const r = (x: Buffer) => Buffer.from(x).reverse().toString("hex");
  const h = b.subarray(8, 16).toString("hex");
  return `${r(b.subarray(0, 4))}-${r(b.subarray(4, 6))}-${r(b.subarray(6, 8))}-${h.slice(0, 4)}-${h.slice(4)}`;
}

/** driveId de SharePoint (b!<base64url de siteId+webId+listId>) → GUIDs. null si no tiene ese formato. */
export function decodeDriveId(driveId?: string): { siteId: string; webId: string; listId: string } | null {
  if (!driveId || !driveId.startsWith("b!")) return null;
  const b = Buffer.from(driveId.slice(2).replace(/-/g, "+").replace(/_/g, "/"), "base64");
  if (b.length !== 48) return null;
  return { siteId: bytesToGuid(b.subarray(0, 16)), webId: bytesToGuid(b.subarray(16, 32)), listId: bytesToGuid(b.subarray(32, 48)) };
}
/** Inverso de decodeDriveId. */
export function encodeDriveId(siteId: string, webId: string, listId: string): string | undefined {
  const s = asGuid(siteId), w = asGuid(webId), l = asGuid(listId);
  if (!s || !w || !l) return undefined;
  return "b!" + Buffer.concat([guidToBytes(s), guidToBytes(w), guidToBytes(l)]).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Literal OData para ...ByServerRelativePath(decodedurl='<lit>'). */
export function pathLit(serverRelative: string): string {
  return encodeURIComponent(serverRelative.replace(/'/g, "''")).replace(/%2F/g, "/");
}

/** Une la carpeta raíz (relativa al servidor) con una ruta relativa normalizada ('/' = raíz). */
export function joinServer(root: string, rel: string): string {
  const r = root.replace(/\/+$/, "");
  return rel === "/" ? r : `${r}${rel}`;
}

const MIME: Record<string, string> = {
  txt: "text/plain", md: "text/markdown", csv: "text/csv", json: "application/json", xml: "application/xml", html: "text/html",
  pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", svg: "image/svg+xml",
  zip: "application/zip",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  doc: "application/msword", xls: "application/vnd.ms-excel", ppt: "application/vnd.ms-powerpoint",
};
export function mimeOf(name: string): string {
  const ext = (name.split(".").pop() || "").toLowerCase();
  return MIME[ext] || "application/octet-stream";
}

/** Codificación de parámetros del visor como la de SharePoint (también «_» y «.»). */
export function spEnc(s: string): string {
  return encodeURIComponent(s).replace(/_/g, "%5F").replace(/\./g, "%2E");
}

const OFFICE_RE = /\.(docx?|xlsx?|pptx?|docm|xlsm|pptm|xlsb)$/i;

/** Carpeta raíz de la biblioteca deducida de la ruta (/personal/u/Documents, /sites/s/Lib, /teams/t/Lib). */
export function guessLibRoot(sru: string): string {
  const seg = sru.split("/").filter(Boolean);
  if (seg.length >= 3 && /^(personal|sites|teams)$/i.test(seg[0])) return "/" + seg.slice(0, 3).join("/");
  return seg.length ? "/" + seg[0] : "/";
}

/** URL del visor web (no la descarga directa, que algunos tenants bloquean con AccessDenied) para un fichero o carpeta.
 *  OneDrive personal: <origin>/my?id=…&parent=…; bibliotecas de sitio: <lib>/Forms/AllItems.aspx?id=…&parent=…;
 *  documentos Office con UniqueId: <web>/_layouts/15/Doc.aspx?sourcedoc={guid}&action=default. */
export function viewerUrl(origin: string, sru: string, kind: "file" | "folder", libRoot?: string, uniqueId?: string): string | undefined {
  if (!sru) return undefined;
  const root = (libRoot || guessLibRoot(sru)).replace(/\/+$/, "");
  const personal = /^\/personal\//i.test(root);
  const web = root.slice(0, root.lastIndexOf("/")) || "";
  const guid = asGuid(uniqueId);
  if (kind === "file" && guid && OFFICE_RE.test(sru)) return `${origin}${encodeURI(web)}/_layouts/15/Doc.aspx?sourcedoc=%7B${guid}%7D&action=default`;
  const base = personal ? `${origin}/my` : `${origin}${encodeURI(root)}/Forms/AllItems.aspx`;
  if (kind === "folder" && sru.replace(/\/+$/, "").toLowerCase() === root.toLowerCase()) return base;
  const parent = sru.slice(0, sru.lastIndexOf("/")) || root;
  return kind === "file" ? `${base}?id=${spEnc(sru)}&parent=${spEnc(parent)}` : `${base}?id=${spEnc(sru)}`;
}

/** Fichero o carpeta de la API clásica (odata=nometadata) → driveItem con forma Graph.
 *  webUrl = visor web; directUrl = URL directa del fichero (descarga, puede estar bloqueada por política). */
export function classicToGraph(x: any, kind: "file" | "folder", origin: string, libRoot?: string): any {
  const sru: string = x.ServerRelativeUrl || "";
  const parent = sru.includes("/") ? sru.slice(0, sru.lastIndexOf("/")) || "/" : "/";
  const item: any = {
    id: asGuid(x.UniqueId) || x.UniqueId,
    name: x.Name,
    webUrl: viewerUrl(origin, sru, kind, libRoot, x.UniqueId),
    directUrl: sru && kind === "file" ? origin + encodeURI(sru) : undefined,
    lastModifiedDateTime: x.TimeLastModified,
    parentReference: { path: parent },
  };
  if (kind === "folder") item.folder = { childCount: x.ItemCount };
  else {
    item.size = x.Length !== undefined ? Number(x.Length) : undefined;
    item.file = { mimeType: mimeOf(x.Name || "") };
  }
  return item;
}

/** Fila de la API de búsqueda clásica → mapa clave/valor. */
export function searchCells(row: any): Record<string, string> {
  return Object.fromEntries((row?.Cells || []).map((c: any) => [c.Key, c.Value]));
}

/** Resultado de búsqueda clásica → driveItem con forma Graph. */
export function searchToGraph(c: Record<string, string>, libRoot?: string): any {
  const isFolder = String(c.IsContainer).toLowerCase() === "true" || c.ContentClass === "STS_ListItem_DocumentLibrary_Folder";
  const name = c.Filename || c.FileLeafRef || c.Title;
  let webUrl: string | undefined = c.Path;
  try {
    const u = new URL(c.Path);
    if (!/\.aspx$/i.test(u.pathname) && !u.search) webUrl = viewerUrl(u.origin, decodeURIComponent(u.pathname), isFolder ? "folder" : "file", libRoot, c.UniqueId);
  } catch {
    /* Path vacío o no URL: se deja tal cual */
  }
  return {
    id: asGuid(c.UniqueId) || c.UniqueId,
    name,
    webUrl,
    directUrl: isFolder ? undefined : c.Path,
    lastModifiedDateTime: c.LastModifiedTime,
    ...(isFolder ? { folder: {} } : { size: c.Size !== undefined && c.Size !== null ? Number(c.Size) : undefined, file: { mimeType: mimeOf(name || "") } }),
  };
}

/** Ruta relativa a una carpeta raíz a partir de una URL absoluta (o null si está fuera). */
export function relFromUrl(url: string, origin: string, root: string): string | null {
  let p: string;
  try {
    const u = new URL(url);
    if (u.origin.toLowerCase() !== origin.toLowerCase()) return null;
    p = decodeURIComponent(u.pathname);
  } catch {
    return null;
  }
  const r = root.replace(/\/+$/, "");
  if (p.toLowerCase() === r.toLowerCase()) return "/";
  if (!p.toLowerCase().startsWith(r.toLowerCase() + "/")) return null;
  return p.slice(r.length);
}

/** Tipo de enlace de SP.Sharing (ShareLink): 2/3 organización ver/editar, 4/5 anónimo ver/editar. */
export function linkKind(type: "view" | "edit", scope: "anonymous" | "organization"): number {
  return (scope === "anonymous" ? 4 : 2) + (type === "edit" ? 1 : 0);
}

/** Nombre alternativo para conflict=rename: «a.txt» → «a 1.txt». */
export function altName(name: string, n: number): string {
  const i = name.lastIndexOf(".");
  return i > 0 ? `${name.slice(0, i)} ${n}${name.slice(i)}` : `${name} ${n}`;
}
