// Cliente mínimo de la API REST de Figma (https://www.figma.com/developers/api).
// Nunca devuelve ni registra el token.

export const API = "https://api.figma.com";

export class FigmaError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export const settings = {
  token: () => process.env.FIGMA_TOKEN || "",
  timeoutMs: () => Number(process.env.FIGMA_TIMEOUT_MS || 30000),
  maxRetries: () => Number(process.env.FIGMA_MAX_RETRIES || 3),
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function explain(status: number, body: string): string {
  let msg = body;
  try {
    const j = JSON.parse(body);
    msg = j.err || j.message || j.error || body;
  } catch {
    /* texto plano */
  }
  msg = String(msg).slice(0, 300);
  if (status === 401) return `401 token inválido o caducado (${msg})`;
  if (status === 403)
    return `403 sin permiso: el token no tiene el scope necesario o el plan de Figma no incluye esta API (${msg})`;
  if (status === 404) return `404 no encontrado: revisa la URL/fileKey o que el token tenga acceso al archivo (${msg})`;
  if (status === 429) return `429 límite de peticiones de Figma alcanzado; inténtalo más tarde (${msg})`;
  return `HTTP ${status}: ${msg}`;
}

/** Llamada a la API con reintentos en 429/5xx respetando Retry-After. */
export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = settings.token();
  if (!token) throw new FigmaError(0, "Falta el token de Figma (configura TOKEN en el plugin)");
  const max = settings.maxRetries();
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(API + path, {
        method: opts.method || "GET",
        headers: {
          "X-Figma-Token": token,
          ...(opts.body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal: AbortSignal.timeout(settings.timeoutMs()),
      });
    } catch (err) {
      if (attempt < max) {
        await sleep(1000 * (attempt + 1));
        continue;
      }
      throw new FigmaError(0, `Error de red: ${err instanceof Error ? err.message : String(err)}`);
    }
    if ((res.status === 429 || res.status >= 500) && attempt < max) {
      const ra = Number(res.headers.get("retry-after"));
      await sleep(Math.min(Number.isFinite(ra) && ra > 0 ? ra * 1000 : 2000 * 2 ** attempt, 60000));
      continue;
    }
    const text = await res.text();
    if (!res.ok) throw new FigmaError(res.status, explain(res.status, text));
    return (text ? JSON.parse(text) : {}) as T;
  }
}

/** Descarga binaria (renders: URLs firmadas de Figma, sin token). */
export async function download(url: string): Promise<Buffer> {
  const res = await fetch(url, { signal: AbortSignal.timeout(settings.timeoutMs() * 2) });
  if (!res.ok) throw new FigmaError(res.status, `No se pudo descargar el render (HTTP ${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}

export interface FigmaRef {
  fileKey: string;
  nodeId?: string;
  kind: string;
  name?: string;
}

/** Acepta una URL de Figma (file/design/proto/board, ramas incluidas) o un fileKey suelto. */
export function parseFigmaRef(input: string): FigmaRef {
  const s = String(input || "").trim();
  if (!s) throw new FigmaError(0, "Indica una URL de Figma o un fileKey");
  if (/^[A-Za-z0-9]{10,64}$/.test(s)) return { fileKey: s, kind: "key" };
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    throw new FigmaError(0, "No es una URL de Figma ni un fileKey válido");
  }
  if (!/(^|\.)figma\.com$/.test(u.hostname)) throw new FigmaError(0, "La URL no es de figma.com");
  const parts = u.pathname.split("/").filter(Boolean);
  const kind = parts[0] || "";
  if (!["file", "design", "proto", "board", "slides", "make"].includes(kind) || !parts[1])
    throw new FigmaError(0, "URL de Figma no reconocida (esperado /design/<key>/… o /file/<key>/…)");
  let fileKey = parts[1];
  let name = parts[2];
  const bi = parts.indexOf("branch");
  if (bi > 0 && parts[bi + 1]) {
    fileKey = parts[bi + 1];
    name = parts[bi + 2];
  }
  const raw = u.searchParams.get("node-id") || u.searchParams.get("starting-point-node-id") || undefined;
  const nodeId = raw ? normalizeNodeId(raw) : undefined;
  return { fileKey, nodeId, kind, name: name ? decodeURIComponent(name) : undefined };
}

export function normalizeNodeId(id: string): string {
  return decodeURIComponent(id).trim().replace(/-/g, ":");
}

// ---------- Resumen de nodos ----------

const hex2 = (n: number) => Math.round(n * 255).toString(16).padStart(2, "0");
export function colorToCss(c: { r: number; g: number; b: number; a?: number }, opacity = 1): string {
  const a = (c.a ?? 1) * opacity;
  const hex = `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}`;
  return a >= 0.999 ? hex : `${hex}${hex2(a)}`;
}

function paints(list: any[] | undefined): string[] | undefined {
  if (!Array.isArray(list) || !list.length) return undefined;
  const out = list
    .filter((p) => p && p.visible !== false)
    .map((p) => {
      if (p.type === "SOLID" && p.color) return colorToCss(p.color, p.opacity ?? 1);
      if (p.type?.startsWith("GRADIENT"))
        return `${p.type.toLowerCase()}(${(p.gradientStops || []).map((s: any) => colorToCss(s.color)).join(", ")})`;
      if (p.type === "IMAGE") return "image";
      return String(p.type || "?").toLowerCase();
    });
  return out.length ? out : undefined;
}

function effects(list: any[] | undefined): string[] | undefined {
  if (!Array.isArray(list) || !list.length) return undefined;
  return list
    .filter((e) => e.visible !== false)
    .map((e) =>
      e.type?.includes("SHADOW")
        ? `${e.type === "INNER_SHADOW" ? "inset " : ""}${e.offset?.x ?? 0}px ${e.offset?.y ?? 0}px ${e.radius ?? 0}px ${e.spread ?? 0}px ${e.color ? colorToCss(e.color) : ""}`.trim()
        : `${String(e.type).toLowerCase()}(${e.radius ?? 0}px)`,
    );
}

function clean<T extends Record<string, any>>(o: T): T {
  for (const k of Object.keys(o)) if (o[k] === undefined || (Array.isArray(o[k]) && !o[k].length)) delete o[k];
  return o;
}

export interface SummaryOpts {
  depth: number;
  maxChildren?: number;
  components?: Record<string, { name: string }>;
}

/** Convierte un nodo de Figma en un resumen compacto útil para implementar (layout, estilos, textos). */
export function summarizeNode(n: any, opts: SummaryOpts, level = 0): any {
  if (!n) return null;
  const bb = n.absoluteBoundingBox;
  const out: any = clean({
    id: n.id,
    name: n.name,
    type: n.type,
    hidden: n.visible === false ? true : undefined,
    size: bb ? { w: Math.round(bb.width), h: Math.round(bb.height) } : undefined,
    layout: n.layoutMode && n.layoutMode !== "NONE"
      ? clean({
          mode: n.layoutMode,
          wrap: n.layoutWrap === "WRAP" ? true : undefined,
          gap: n.itemSpacing,
          padding: [n.paddingTop ?? 0, n.paddingRight ?? 0, n.paddingBottom ?? 0, n.paddingLeft ?? 0].join(" "),
          main: n.primaryAxisAlignItems,
          cross: n.counterAxisAlignItems,
        })
      : undefined,
    sizing: n.layoutSizingHorizontal || n.layoutSizingVertical
      ? `${n.layoutSizingHorizontal ?? "-"}/${n.layoutSizingVertical ?? "-"}`
      : undefined,
    fills: paints(n.fills),
    strokes: paints(n.strokes),
    strokeWeight: n.strokes?.length ? n.strokeWeight : undefined,
    radius: n.cornerRadius ?? (n.rectangleCornerRadii ? n.rectangleCornerRadii.join(" ") : undefined),
    opacity: n.opacity !== undefined && n.opacity < 1 ? n.opacity : undefined,
    effects: effects(n.effects),
    text: n.type === "TEXT" ? n.characters : undefined,
    font: n.type === "TEXT" && n.style
      ? clean({
          family: n.style.fontFamily,
          weight: n.style.fontWeight,
          size: n.style.fontSize,
          lineHeight: n.style.lineHeightPx ? Math.round(n.style.lineHeightPx * 100) / 100 : undefined,
          letterSpacing: n.style.letterSpacing || undefined,
          align: n.style.textAlignHorizontal,
        })
      : undefined,
    component: n.type === "INSTANCE" && n.componentId
      ? opts.components?.[n.componentId]?.name || n.componentId
      : undefined,
    props: n.componentProperties
      ? Object.fromEntries(Object.entries(n.componentProperties).map(([k, v]: any) => [k.replace(/#\d+:\d+$/, ""), v?.value]))
      : undefined,
    variables: n.boundVariables && Object.keys(n.boundVariables).length ? Object.keys(n.boundVariables) : undefined,
    styles: n.styles && Object.keys(n.styles).length ? n.styles : undefined,
  });
  const kids: any[] = Array.isArray(n.children) ? n.children : [];
  if (kids.length) {
    if (level < opts.depth) {
      const max = opts.maxChildren ?? 60;
      out.children = kids.slice(0, max).map((c) => summarizeNode(c, opts, level + 1));
      if (kids.length > max) out.moreChildren = kids.length - max;
    } else out.childCount = kids.length;
  }
  return out;
}

/** Recorre un nodo y recoge textos, componentes usados y colores. */
export function collect(n: any, components?: Record<string, { name: string }>) {
  const texts: string[] = [];
  const comps = new Map<string, number>();
  const colors = new Map<string, number>();
  const fonts = new Set<string>();
  const walk = (x: any) => {
    if (!x || x.visible === false) return;
    if (x.type === "TEXT" && x.characters) {
      texts.push(x.characters);
      if (x.style) fonts.add(`${x.style.fontFamily} ${x.style.fontWeight} ${x.style.fontSize}px`);
    }
    if (x.type === "INSTANCE") {
      const name = components?.[x.componentId]?.name || x.name;
      comps.set(name, (comps.get(name) || 0) + 1);
    }
    for (const c of [...(paints(x.fills) || []), ...(paints(x.strokes) || [])])
      if (c.startsWith("#")) colors.set(c, (colors.get(c) || 0) + 1);
    (x.children || []).forEach(walk);
  };
  walk(n);
  return { texts, components: comps, colors, fonts };
}

/** Markdown legible del árbol resumido. */
export function outlineMd(s: any, level = 0, lines: string[] = []): string[] {
  if (!s) return lines;
  const bits = [`**${s.name}**`, `\`${s.type}\``, `id \`${s.id}\``];
  if (s.size) bits.push(`${s.size.w}×${s.size.h}`);
  if (s.layout) bits.push(`auto-layout ${s.layout.mode} gap ${s.layout.gap ?? 0} pad ${s.layout.padding}`);
  if (s.component) bits.push(`instancia de «${s.component}»`);
  if (s.fills) bits.push(`fill ${s.fills.join(", ")}`);
  if (s.radius !== undefined) bits.push(`radio ${s.radius}`);
  if (s.text) bits.push(`texto «${String(s.text).replace(/\s+/g, " ").slice(0, 120)}»`);
  if (s.font) bits.push(`${s.font.family} ${s.font.weight} ${s.font.size}px`);
  lines.push(`${"  ".repeat(level)}- ${bits.join(" · ")}`);
  (s.children || []).forEach((c: any) => outlineMd(c, level + 1, lines));
  if (s.childCount) lines.push(`${"  ".repeat(level + 1)}- … ${s.childCount} hijos más (aumenta depth)`);
  if (s.moreChildren) lines.push(`${"  ".repeat(level + 1)}- … ${s.moreChildren} hijos más`);
  return lines;
}

export function slug(s: string): string {
  return (
    String(s)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "nodo"
  );
}
