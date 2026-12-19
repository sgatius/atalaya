// Vista previa de ficheros (0.10.0; texto con fallback de lectura y visor Markdown en 0.11.0): selección de método por tipo y construcción de URLs. Funciones puras (testeadas).
// Métodos por tipo (en orden, con fallback en la pantalla):
//   image  → miniatura servida por el proxy local (/api/preview-image): getpreview.ashx (cookies) o /thumbnails (Graph)
//   text   → contenido vía descarga ($value / content) por el proxy (/api/preview-text), máx. 256 KB
//   pdf/office → iframe del visor embebido de SharePoint (Doc.aspx?…&action=embedview) con la sesión del navegador
//   video/otros → tarjeta con metadatos y «Abrir en web»
import { asGuid, pathLit } from "./classic.js";

export type PreviewKind = "image" | "text" | "pdf" | "office" | "video" | "none";

const KIND_EXT: Record<Exclude<PreviewKind, "none">, string[]> = {
  image: ["png", "jpg", "jpeg", "gif", "bmp", "webp", "heic", "tif", "tiff", "svg"],
  text: ["txt", "md", "markdown", "json", "csv", "log", "xml", "yml", "yaml", "ini", "sql", "js", "ts", "java", "py", "sh", "css", "html", "properties"],
  pdf: ["pdf"],
  office: ["doc", "docx", "docm", "dot", "dotx", "rtf", "odt", "xls", "xlsx", "xlsm", "xlsb", "ods", "ppt", "pptx", "pptm", "pps", "ppsx", "odp", "vsdx"],
  video: ["mp4", "mov", "avi", "mkv", "webm", "wmv", "mp3", "wav", "m4a"],
};

export function extOf(name: string): string {
  const i = (name || "").lastIndexOf(".");
  return i > 0 ? name.slice(i + 1).toLowerCase() : "";
}

/** Tipo de vista previa por extensión (prioritaria) y, si no, por mime. */
export function previewKind(name: string, mime?: string): PreviewKind {
  const ext = extOf(name);
  for (const [k, list] of Object.entries(KIND_EXT)) if (list.includes(ext)) return k as PreviewKind;
  const m = (mime || "").toLowerCase();
  if (m.startsWith("image/")) return "image";
  if (m === "application/pdf") return "pdf";
  if (m.startsWith("text/") || m === "application/json" || m === "application/xml") return "text";
  if (m.startsWith("video/") || m.startsWith("audio/")) return "video";
  if (m.includes("officedocument") || m.includes("msword") || m.includes("ms-excel") || m.includes("ms-powerpoint")) return "office";
  return "none";
}

/** Método que usará la pantalla para cada tipo (documentado en PROMPT.md). */
export function previewMethod(kind: PreviewKind): "thumbnail" | "text" | "embed" | "card" {
  return kind === "image" ? "thumbnail" : kind === "text" ? "text" : kind === "pdf" || kind === "office" ? "embed" : "card";
}

/** Web (sitio/subsitio) que aloja un fichero a partir de su URL relativa al servidor (…/<web>/<biblioteca>/…). */
export function webOfServerPath(sru: string): string {
  const seg = (sru || "").split("/").filter(Boolean);
  if (seg.length >= 2 && /^(personal|sites|teams)$/i.test(seg[0])) return "/" + seg.slice(0, 2).join("/");
  return "";
}

/** Iframe embebible del visor de Office/PDF: <origin><web>/_layouts/15/Doc.aspx?sourcedoc={guid}&action=embedview. */
export function embedViewUrl(origin: string, sru: string, uniqueId?: string): string | undefined {
  const g = asGuid(uniqueId);
  if (!g || !/^https:\/\/[a-z0-9-]+\.sharepoint\.com$/i.test(origin)) return undefined;
  return `${origin}${encodeURI(webOfServerPath(sru))}/_layouts/15/Doc.aspx?sourcedoc=%7B${g}%7D&action=embedview`;
}

/** Miniatura clásica: <site>/_layouts/15/getpreview.ashx?path=<url absoluta>&resolution=<n>. */
export function getPreviewUrl(site: string, absFileUrl: string, resolution = 3): string {
  return `${site.replace(/\/+$/, "")}/_layouts/15/getpreview.ashx?path=${encodeURIComponent(absFileUrl)}&resolution=${resolution}`;
}

/** Mensaje para el 403 de descarga por política (accessremoved / acceso condicional): sin JSON crudo. */
export function downloadBlockedMessage(webUrl?: string): string {
  return `La descarga directa está bloqueada por la política del tenant (solo se permite el visor web).${webUrl ? ` Ábrelo en el navegador: ${webUrl}` : ""}`;
}

/** Formato de presentación del texto: Markdown (.md/.markdown) o texto plano (resto). */
export function textFormat(name: string): "markdown" | "plain" {
  return ["md", "markdown"].includes(extOf(name)) ? "markdown" : "plain";
}

/**
 * Vías de lectura del contenido (modo cookies), en orden. Si el tenant bloquea la descarga (403 accessremoved), en la
 * práctica todas las vías de descarga responden igual; se prueban por si la política solo afecta a alguna.
 */
export function textSourceUrls(site: string, sru: string, uniqueId?: string): string[] {
  const s = site.replace(/\/+$/, "");
  const g = asGuid(uniqueId);
  return [
    `${s}/_api/web/GetFileByServerRelativePath(decodedurl='${pathLit(sru)}')/$value`,
    ...(g ? [`${s}/_api/web/GetFileById('${g}')/$value`] : []),
    `${s}/_api/web/GetFileByServerRelativePath(decodedurl='${pathLit(sru)}')/OpenBinaryStream`,
    ...(g ? [`${s}/_layouts/15/download.aspx?UniqueId=${g}`] : []),
    `${s}/_layouts/15/download.aspx?SourceUrl=${encodeURIComponent(sru)}`,
  ];
}

/** URL de visor web para iframe cuando no se puede leer el contenido (texto): el visor de SharePoint del fichero. */
export function textViewerUrl(origin: string, sru: string, uniqueId?: string, webUrl?: string): string | undefined {
  return embedViewUrl(origin, sru, uniqueId) || (typeof webUrl === "string" && /^https:\/\//.test(webUrl) ? webUrl : undefined);
}
