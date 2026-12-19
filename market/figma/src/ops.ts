// Operaciones del plugin (compartidas por las tools MCP y la pantalla del dashboard).
import { promises as fs, existsSync } from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import {
  api,
  download,
  parseFigmaRef,
  normalizeNodeId,
  summarizeNode,
  collect,
  outlineMd,
  slug,
  colorToCss,
  FigmaError,
} from "./figma.js";

export const ctx = { root: process.cwd() };

const CHANGE_ID = /^CHG-[A-Za-z0-9._-]{3,120}$/;
const cacheDir = () => path.join(ctx.root, ".atalaya", "figma");

async function readJson<T>(file: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await fs.readFile(file, "utf8")) as T;
  } catch {
    return fallback;
  }
}
async function writeJson(file: string, data: unknown) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(data, null, 2) + "\n", "utf8");
}

/** Carpeta changes/<id>/figma del cambio (el cambio debe existir). */
export function changeDir(changeId: string): string {
  if (!CHANGE_ID.test(changeId)) throw new FigmaError(0, `Id de cambio no válido: ${changeId}`);
  const dir = path.join(ctx.root, "changes", changeId);
  if (!existsSync(dir)) throw new FigmaError(0, `No existe changes/${changeId}`);
  return path.join(dir, "figma");
}

/** Ruta dentro de la raíz de Atalaya (para comparar con el código). */
export function insideRoot(rel: string): string {
  const abs = path.resolve(ctx.root, rel);
  const r = path.relative(ctx.root, abs);
  if (r.startsWith("..") || path.isAbsolute(r)) throw new FigmaError(0, "La ruta debe estar dentro de la raíz de Atalaya");
  return abs;
}

const relRoot = (p: string) => path.relative(ctx.root, p).split(path.sep).join("/");

// ---------- Básicas ----------

export async function me() {
  const m = await api("/v1/me");
  return { id: m.id, handle: m.handle, email: m.email };
}

export async function fileMeta(fileKey: string) {
  const f = await api(`/v1/files/${fileKey}?depth=1`);
  return { name: f.name, version: f.version, lastModified: f.lastModified, editorType: f.editorType, role: f.role };
}

export async function outline(file: string, depth = 2) {
  const ref = parseFigmaRef(file);
  const d = Math.max(1, Math.min(depth, 4));
  const f = await api(`/v1/files/${ref.fileKey}?depth=${d}`);
  const pages = (f.document?.children || []).map((p: any) => ({
    id: p.id,
    name: p.name,
    frames: (p.children || []).map((c: any) => ({
      id: c.id,
      name: c.name,
      type: c.type,
      ...(d > 2 && c.children ? { children: c.children.map((x: any) => ({ id: x.id, name: x.name, type: x.type })) } : {}),
    })),
  }));
  return { fileKey: ref.fileKey, name: f.name, version: f.version, lastModified: f.lastModified, pages };
}

export async function nodes(file: string, nodeIds: string[] | undefined, depth = 4) {
  const ref = parseFigmaRef(file);
  const ids = (nodeIds?.length ? nodeIds : ref.nodeId ? [ref.nodeId] : []).map(normalizeNodeId);
  if (!ids.length) throw new FigmaError(0, "Indica node_ids o una URL con ?node-id=");
  const d = Math.max(1, Math.min(depth, 12));
  const r = await api(`/v1/files/${ref.fileKey}/nodes?ids=${encodeURIComponent(ids.join(","))}&depth=${d}`);
  const out: any[] = [];
  for (const id of ids) {
    const n = r.nodes?.[id];
    if (!n?.document) {
      out.push({ id, error: "nodo no encontrado" });
      continue;
    }
    out.push({ raw: n.document, components: n.components || {}, summary: summarizeNode(n.document, { depth: d, components: n.components }) });
  }
  return { fileKey: ref.fileKey, fileName: r.name, lastModified: r.lastModified, nodes: out };
}

export async function renderUrls(fileKey: string, ids: string[], format = "png", scale = 2): Promise<Record<string, string | null>> {
  const r = await api(
    `/v1/images/${fileKey}?ids=${encodeURIComponent(ids.join(","))}&format=${format}${format === "png" || format === "jpg" ? `&scale=${scale}` : ""}`,
  );
  if (r.err) throw new FigmaError(0, String(r.err));
  return r.images || {};
}

export async function render(file: string, nodeIds: string[] | undefined, format: string, scale: number, changeId?: string) {
  const ref = parseFigmaRef(file);
  const ids = (nodeIds?.length ? nodeIds : ref.nodeId ? [ref.nodeId] : []).map(normalizeNodeId);
  if (!ids.length) throw new FigmaError(0, "Indica node_ids o una URL con ?node-id=");
  const urls = await renderUrls(ref.fileKey, ids, format, scale);
  const dir = changeId ? path.join(changeDir(changeId), "renders") : path.join(cacheDir(), "renders", ref.fileKey);
  await fs.mkdir(dir, { recursive: true });
  const files: { id: string; path?: string; error?: string }[] = [];
  for (const id of ids) {
    const u = urls[id];
    if (!u) {
      files.push({ id, error: "Figma no pudo renderizar el nodo" });
      continue;
    }
    const p = path.join(dir, `${id.replace(/[:;]/g, "-")}.${format}`);
    await fs.writeFile(p, await download(u));
    files.push({ id, path: relRoot(p) });
  }
  return files;
}

/** Miniatura cacheada en .atalaya/figma/thumbs (para la pantalla). */
export async function thumbnail(fileKey: string, id: string): Promise<Buffer> {
  if (!/^[A-Za-z0-9]+$/.test(fileKey) || !/^[0-9:;I-]+$/.test(id)) throw new FigmaError(0, "Parámetros no válidos");
  const p = path.join(cacheDir(), "thumbs", fileKey, `${id.replace(/[:;]/g, "-")}.png`);
  try {
    return await fs.readFile(p);
  } catch {
    const urls = await renderUrls(fileKey, [id], "png", 0.5);
    if (!urls[id]) throw new FigmaError(404, "Sin miniatura");
    const buf = await download(urls[id]!);
    await fs.mkdir(path.dirname(p), { recursive: true });
    await fs.writeFile(p, buf);
    return buf;
  }
}

// ---------- Volcado al cambio ----------

interface DumpEntry {
  id: string;
  name: string;
  fileKey: string;
  fileName: string;
  url: string;
  md: string;
  json: string;
  render?: string;
  at: string;
}

function frameMd(e: { name: string; id: string; url: string; fileName: string; lastModified: string }, summary: any, raw: any, comps: any) {
  const c = collect(raw, comps);
  const lines = [
    `# ${e.name}`,
    "",
    `- Archivo: ${e.fileName} · nodo \`${e.id}\``,
    `- Enlace: ${e.url}`,
    `- Última modificación del archivo: ${e.lastModified}`,
    `- Volcado: ${new Date().toISOString()}`,
    "",
  ];
  if (c.components.size) {
    lines.push("## Componentes usados", "");
    for (const [k, v] of [...c.components].sort((a, b) => b[1] - a[1])) lines.push(`- ${k} ×${v}`);
    lines.push("");
  }
  if (c.colors.size) {
    lines.push("## Colores", "");
    lines.push([...c.colors].sort((a, b) => b[1] - a[1]).map(([k, v]) => `\`${k}\` ×${v}`).join(" · "), "");
  }
  if (c.fonts.size) lines.push("## Tipografías", "", ...[...c.fonts].map((f) => `- ${f}`), "");
  if (c.texts.length) {
    lines.push("## Textos", "");
    for (const t of c.texts) lines.push(`- ${t.replace(/\n/g, " ⏎ ")}`);
    lines.push("");
  }
  lines.push("## Estructura", "", ...outlineMd(summary), "");
  return lines.join("\n");
}

async function writeIndex(dir: string, entries: DumpEntry[]) {
  const lines = [
    "# Figma",
    "",
    "Material traído de Figma por el plugin `figma`. Cada frame tiene su resumen en Markdown (estructura, componentes,",
    "colores, tipografías y textos), el JSON resumido y, si se pidió, el render.",
    "",
    "| Frame | Archivo | Resumen | JSON | Render | Volcado |",
    "|---|---|---|---|---|---|",
    ...entries.map(
      (e) =>
        `| [${e.name}](${e.url}) | ${e.fileName} | [md](${e.md}) | [json](${e.json}) | ${e.render ? `![](${e.render})` : "-"} | ${e.at} |`,
    ),
    "",
  ];
  if (existsSync(path.join(dir, "tokens.json")) || existsSync(path.join(dir, "tokens.css")))
    lines.push("Tokens: ver `tokens.*` en esta carpeta.", "");
  if (existsSync(path.join(dir, "components.md"))) lines.push("Componentes: ver `components.md`.", "");
  await fs.writeFile(path.join(dir, "README.md"), lines.join("\n"), "utf8");
}

export async function dumpToChange(changeId: string, file: string, nodeIds: string[] | undefined, opts: { renders: boolean; depth: number }) {
  const dir = changeDir(changeId);
  const ref = parseFigmaRef(file);
  let ids = (nodeIds?.length ? nodeIds : ref.nodeId ? [ref.nodeId] : []).map(normalizeNodeId);
  if (!ids.length) {
    // Sin nodo: frames de primer nivel de todas las páginas (máx. 20)
    const o = await outline(ref.fileKey, 2);
    ids = o.pages.flatMap((p: any) => p.frames.filter((f: any) => ["FRAME", "SECTION", "COMPONENT_SET", "COMPONENT"].includes(f.type)).map((f: any) => f.id)).slice(0, 20);
    if (!ids.length) throw new FigmaError(0, "El archivo no tiene frames de primer nivel");
  }
  const r = await nodes(ref.fileKey, ids, opts.depth);
  await fs.mkdir(path.join(dir, "frames"), { recursive: true });
  const index = await readJson<DumpEntry[]>(path.join(dir, "index.json"), []);
  const urls = opts.renders ? await renderUrls(ref.fileKey, ids, "png", 2).catch(() => ({} as Record<string, string | null>)) : {};
  const written: DumpEntry[] = [];
  for (let i = 0; i < ids.length; i++) {
    const n = r.nodes[i];
    if (!n.raw) continue;
    const id = ids[i];
    const base = `${slug(n.raw.name)}-${id.replace(/[:;]/g, "-")}`;
    const url = `https://www.figma.com/design/${ref.fileKey}/?node-id=${id.replace(/:/g, "-")}`;
    const meta = { name: n.raw.name, id, url, fileName: r.fileName, lastModified: r.lastModified };
    await fs.writeFile(path.join(dir, "frames", `${base}.md`), frameMd(meta, n.summary, n.raw, n.components), "utf8");
    await writeJson(path.join(dir, "frames", `${base}.json`), { ...meta, fileKey: ref.fileKey, node: n.summary });
    let renderRel: string | undefined;
    const u = (urls as any)[id];
    if (u) {
      await fs.mkdir(path.join(dir, "renders"), { recursive: true });
      await fs.writeFile(path.join(dir, "renders", `${base}.png`), await download(u));
      renderRel = `renders/${base}.png`;
    }
    const entry: DumpEntry = {
      id,
      name: n.raw.name,
      fileKey: ref.fileKey,
      fileName: r.fileName,
      url,
      md: `frames/${base}.md`,
      json: `frames/${base}.json`,
      render: renderRel,
      at: new Date().toISOString().slice(0, 16).replace("T", " "),
    };
    const k = index.findIndex((x) => x.fileKey === ref.fileKey && x.id === id);
    if (k >= 0) index[k] = entry;
    else index.push(entry);
    written.push(entry);
  }
  await writeJson(path.join(dir, "index.json"), index);
  await writeIndex(dir, index);
  return { dir: relRoot(dir), frames: written.map((e) => ({ name: e.name, md: e.md, render: e.render })) };
}

// ---------- Tokens ----------

export interface Token {
  name: string;
  type: string;
  values: Record<string, string | number | boolean>;
  source: "variables" | "styles";
}

const tokenName = (s: string) => s.split("/").map((p) => slug(p)).filter(Boolean).join("-");

export async function tokens(file: string): Promise<{ source: string; modes: string[]; tokens: Token[]; note?: string }> {
  const ref = parseFigmaRef(file);
  try {
    const r = await api(`/v1/files/${ref.fileKey}/variables/local`);
    const vars = r.meta?.variables || {};
    const cols = r.meta?.variableCollections || {};
    const modes = new Set<string>();
    const byId: Record<string, any> = vars;
    const resolve = (v: any, modeId: string, depth = 0): any => {
      if (v && typeof v === "object" && v.type === "VARIABLE_ALIAS") {
        const t = byId[v.id];
        return t ? `{${tokenName(t.name)}}` : "{alias}";
      }
      if (v && typeof v === "object" && "r" in v) return colorToCss(v);
      return v;
    };
    const out: Token[] = [];
    for (const v of Object.values<any>(vars)) {
      if (v.remote) continue;
      const col = cols[v.variableCollectionId];
      const values: Record<string, any> = {};
      for (const m of col?.modes || []) {
        modes.add(m.name);
        if (v.valuesByMode?.[m.modeId] !== undefined) values[m.name] = resolve(v.valuesByMode[m.modeId], m.modeId);
      }
      out.push({ name: tokenName(`${col?.name ? col.name + "/" : ""}${v.name}`), type: String(v.resolvedType).toLowerCase(), values, source: "variables" });
    }
    if (out.length) return { source: "variables", modes: [...modes], tokens: out };
  } catch (err) {
    if (!(err instanceof FigmaError) || ![403, 404].includes(err.status)) throw err;
  }
  // Degradación: estilos publicados del archivo (planes sin Variables API)
  const st = await api(`/v1/files/${ref.fileKey}/styles`);
  const styles: any[] = st.meta?.styles || [];
  if (!styles.length)
    return {
      source: "none",
      modes: [],
      tokens: [],
      note: "Sin acceso a Variables API (plan/scope) y el archivo no tiene estilos publicados en la librería.",
    };
  const out: Token[] = [];
  for (let i = 0; i < styles.length; i += 100) {
    const batch = styles.slice(i, i + 100);
    const r = await api(`/v1/files/${ref.fileKey}/nodes?ids=${encodeURIComponent(batch.map((s) => s.node_id).join(","))}&depth=1`);
    for (const s of batch) {
      const n = r.nodes?.[s.node_id]?.document;
      if (!n) continue;
      const name = tokenName(s.name);
      if (s.style_type === "FILL") {
        const p = (n.fills || []).find((f: any) => f.type === "SOLID");
        if (p) out.push({ name: `color-${name}`, type: "color", values: { default: colorToCss(p.color, p.opacity ?? 1) }, source: "styles" });
      } else if (s.style_type === "TEXT" && n.style) {
        const t = n.style;
        out.push({ name: `font-${name}-family`, type: "string", values: { default: t.fontFamily }, source: "styles" });
        out.push({ name: `font-${name}-size`, type: "float", values: { default: t.fontSize }, source: "styles" });
        out.push({ name: `font-${name}-weight`, type: "float", values: { default: t.fontWeight }, source: "styles" });
        if (t.lineHeightPx) out.push({ name: `font-${name}-line-height`, type: "float", values: { default: Math.round(t.lineHeightPx * 100) / 100 }, source: "styles" });
      } else if (s.style_type === "EFFECT") {
        const e = (n.effects || []).find((x: any) => x.type?.includes("SHADOW"));
        if (e)
          out.push({
            name: `shadow-${name}`,
            type: "string",
            values: { default: `${e.type === "INNER_SHADOW" ? "inset " : ""}${e.offset?.x ?? 0}px ${e.offset?.y ?? 0}px ${e.radius ?? 0}px ${e.spread ?? 0}px ${colorToCss(e.color)}` },
            source: "styles",
          });
      }
    }
  }
  return { source: "styles", modes: ["default"], tokens: out, note: "Tokens extraídos de estilos publicados (Variables API no disponible o vacía)." };
}

const isPx = (t: Token) => t.type === "float" && !/weight|opacity|z-?index|line-height/.test(t.name);
const cssVal = (t: Token, v: any) => (typeof v === "string" && v.startsWith("{") ? `var(--${v.slice(1, -1)})` : isPx(t) && typeof v === "number" ? `${v}px` : String(v));

export function formatTokens(r: { modes: string[]; tokens: Token[] }, format: string): string {
  if (format === "css") {
    const [first, ...rest] = r.modes.length ? r.modes : ["default"];
    const block = (sel: string, mode: string) =>
      `${sel} {\n${r.tokens.filter((t) => t.values[mode] !== undefined).map((t) => `  --${t.name}: ${cssVal(t, t.values[mode])};`).join("\n")}\n}`;
    return [block(":root", first), ...rest.map((m) => block(`[data-theme="${slug(m)}"]`, m))].join("\n\n") + "\n";
  }
  if (format === "tailwind") {
    const mode = r.modes[0] || "default";
    const theme: Record<string, Record<string, string>> = { colors: {}, spacing: {}, borderRadius: {}, fontSize: {}, boxShadow: {} };
    for (const t of r.tokens) {
      const v = cssVal(t, t.values[mode]);
      if (t.type === "color") theme.colors[t.name.replace(/^colou?rs?-/, "")] = `var(--${t.name}, ${v})`;
      else if (/radius|radii|corner/.test(t.name)) theme.borderRadius[t.name.replace(/^.*?(radius|radii|corner)-?/, "") || "DEFAULT"] = v;
      else if (/spac|gap|padding|margin|size-/.test(t.name) && isPx(t)) theme.spacing[t.name.replace(/^.*?(spacing|space|gap|padding|margin)-?/, "")] = v;
      else if (/font.*size/.test(t.name)) theme.fontSize[t.name.replace(/^font-|-size$/g, "")] = v;
      else if (/shadow/.test(t.name)) theme.boxShadow[t.name.replace(/^shadow-/, "")] = v;
    }
    return `// Generado por el plugin figma (modo «${mode}»)\nexport default {\n  theme: {\n    extend: ${JSON.stringify(theme, null, 2).replace(/\n/g, "\n    ")}\n  }\n};\n`;
  }
  // json (estilo Design Tokens: $type / $value por modo)
  const obj: Record<string, any> = {};
  for (const t of r.tokens) obj[t.name] = { $type: t.type, $value: r.modes.length <= 1 ? Object.values(t.values)[0] : t.values, $source: t.source };
  return JSON.stringify(obj, null, 2) + "\n";
}

// ---------- Componentes ----------

export async function components(file: string) {
  const ref = parseFigmaRef(file);
  const [c, s] = await Promise.all([
    api(`/v1/files/${ref.fileKey}/components`).catch(() => ({ meta: { components: [] } })),
    api(`/v1/files/${ref.fileKey}/component_sets`).catch(() => ({ meta: { component_sets: [] } })),
  ]);
  let comps: any[] = c.meta?.components || [];
  let sets: any[] = s.meta?.component_sets || [];
  let source = "published";
  if (!comps.length && !sets.length) {
    // Degradación: componentes locales (no publicados) recorriendo el documento
    source = "local";
    const f = await api(`/v1/files/${ref.fileKey}?depth=4`);
    const walk = (n: any, page: string) => {
      if (n.type === "COMPONENT_SET") sets.push({ node_id: n.id, name: n.name, description: n.description, page });
      else if (n.type === "COMPONENT") comps.push({ node_id: n.id, name: n.name, description: n.description, page });
      if (n.type !== "COMPONENT_SET") (n.children || []).forEach((x: any) => walk(x, page));
    };
    for (const p of f.document?.children || []) walk(p, p.name);
  }
  // Propiedades / variantes de cada set
  const defs: Record<string, any> = {};
  const ids = sets.map((x) => x.node_id);
  for (let i = 0; i < ids.length; i += 50) {
    const r = await api(`/v1/files/${ref.fileKey}/nodes?ids=${encodeURIComponent(ids.slice(i, i + 50).join(","))}&depth=1`).catch(() => ({ nodes: {} }));
    for (const [id, n] of Object.entries<any>(r.nodes || {})) defs[id] = n?.document;
  }
  const setList = sets.map((x) => {
    const d = defs[x.node_id];
    const props = d?.componentPropertyDefinitions
      ? Object.fromEntries(
          Object.entries<any>(d.componentPropertyDefinitions).map(([k, v]) => [k.replace(/#\d+:\d+$/, ""), v.type === "VARIANT" ? v.variantOptions : v.type.toLowerCase()]),
        )
      : undefined;
    return { id: x.node_id, name: x.name, description: x.description || undefined, page: x.containing_frame?.pageName || x.page, variants: d?.children?.length, props };
  });
  const setIds = new Set(sets.map((x) => x.node_id));
  const standalone = comps
    .filter((x) => !x.containing_frame?.containingComponentSet && !setIds.has(x.containing_frame?.nodeId))
    .filter((x) => !/=/.test(x.name))
    .map((x) => ({ id: x.node_id, name: x.name, description: x.description || undefined, page: x.containing_frame?.pageName || x.page }));
  return { fileKey: ref.fileKey, source, componentSets: setList, components: standalone };
}

export function componentsMd(r: Awaited<ReturnType<typeof components>>): string {
  const l = [`# Componentes de Figma (${r.source === "published" ? "librería publicada" : "locales"})`, ""];
  if (r.componentSets.length) {
    l.push("## Sets (con variantes)", "", "| Componente | Variantes | Propiedades | Página |", "|---|---|---|---|");
    for (const s of r.componentSets)
      l.push(`| ${s.name} | ${s.variants ?? "?"} | ${s.props ? Object.entries(s.props).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join("/") : v}`).join("; ") : "-"} | ${s.page || ""} |`);
    l.push("");
  }
  if (r.components.length) {
    l.push("## Componentes sueltos", "", ...r.components.map((c) => `- ${c.name}${c.description ? ` — ${c.description}` : ""}`), "");
  }
  return l.join("\n");
}

// ---------- Deriva Figma ↔ código ----------

const CODE_EXT = /\.(tsx|jsx|vue|svelte|ts|js)$/;
const STYLE_EXT = /\.(css|scss|sass|less|ts|js|json)$/;
const SKIP = new Set(["node_modules", "dist", "build", ".git", ".next", "coverage", "out", ".angular"]);

async function walkFiles(dir: string, max = 8000): Promise<string[]> {
  const out: string[] = [];
  const rec = async (d: string) => {
    if (out.length >= max) return;
    let ents: import("node:fs").Dirent[];
    try {
      ents = await fs.readdir(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of ents) {
      if (SKIP.has(e.name) || e.name.startsWith(".")) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) await rec(p);
      else out.push(p);
    }
  };
  await rec(dir);
  return out;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

export async function drift(file: string, codeDir: string) {
  const dir = insideRoot(codeDir);
  if (!existsSync(dir)) throw new FigmaError(0, `No existe ${codeDir}`);
  const files = await walkFiles(dir);
  // Componentes: por nombre de fichero / carpeta
  const codeComps = new Map<string, string>();
  for (const f of files) {
    if (!CODE_EXT.test(f) || /\.(test|spec|stories)\./.test(f)) continue;
    let b = path.basename(f).replace(CODE_EXT, "");
    if (b === "index") b = path.basename(path.dirname(f));
    if (/^[A-Z]/.test(b) || f.endsWith(".vue") || f.endsWith(".svelte")) codeComps.set(norm(b), relRoot(f));
  }
  const [c, t] = await Promise.all([components(file), tokens(file).catch((e) => ({ source: "error", modes: [], tokens: [] as Token[], note: String(e.message) }))]);
  const figmaComps = [...c.componentSets, ...c.components].map((x) => x.name.split("/").pop()!.trim());
  const figmaNorm = new Set(figmaComps.map(norm));
  // Tokens: nombres de CSS vars y valores de color presentes en el código
  const vars = new Set<string>();
  const hexes = new Map<string, number>();
  for (const f of files) {
    if (!STYLE_EXT.test(f)) continue;
    let txt: string;
    try {
      const st = await fs.stat(f);
      if (st.size > 512 * 1024) continue;
      txt = await fs.readFile(f, "utf8");
    } catch {
      continue;
    }
    for (const m of txt.matchAll(/--([a-zA-Z0-9-_]+)\s*:/g)) vars.add(m[1].toLowerCase());
    for (const m of txt.matchAll(/#[0-9a-fA-F]{6}\b/g)) hexes.set(m[0].toLowerCase(), (hexes.get(m[0].toLowerCase()) || 0) + 1);
  }
  const tokenNames = t.tokens.map((x) => x.name);
  const tokenColors = new Set(t.tokens.filter((x) => x.type === "color").flatMap((x) => Object.values(x.values).map((v) => String(v).toLowerCase().slice(0, 7))));
  return {
    codeDir: relRoot(dir),
    components: {
      inFigmaNotInCode: figmaComps.filter((n) => !codeComps.has(norm(n))),
      inCodeNotInFigma: [...codeComps.entries()].filter(([k]) => !figmaNorm.has(k)).map(([, v]) => v).slice(0, 200),
      matched: figmaComps.filter((n) => codeComps.has(norm(n))).map((n) => ({ figma: n, code: codeComps.get(norm(n)) })),
    },
    tokens: {
      source: t.source,
      note: (t as any).note,
      inFigmaNotInCode: vars.size ? tokenNames.filter((n) => !vars.has(n)) : "el código no define CSS custom properties",
      hardcodedColorsNotInTokens: [...hexes.entries()].filter(([h]) => !tokenColors.has(h)).sort((a, b) => b[1] - a[1]).slice(0, 50).map(([h, n]) => `${h} ×${n}`),
    },
  };
}

// ---------- Comentarios y versiones ----------

export async function comments(file: string, includeResolved: boolean) {
  const ref = parseFigmaRef(file);
  const r = await api(`/v1/files/${ref.fileKey}/comments`);
  return (r.comments || [])
    .filter((c: any) => includeResolved || !c.resolved_at)
    .map((c: any) => ({
      id: c.id,
      parent: c.parent_id || undefined,
      author: c.user?.handle,
      at: c.created_at,
      resolved: !!c.resolved_at,
      node: c.client_meta?.node_id,
      message: c.message,
    }));
}

export async function versions(file: string, limit: number) {
  const ref = parseFigmaRef(file);
  const r = await api(`/v1/files/${ref.fileKey}/versions`);
  return (r.versions || []).slice(0, limit).map((v: any) => ({ id: v.id, at: v.created_at, label: v.label || undefined, description: v.description || undefined, user: v.user?.handle }));
}

// ---------- Enlaces por activo (personal: .atalaya/figma/links.json) ----------

export interface Link {
  fileKey: string;
  name: string;
  asset?: string;
  url: string;
  addedAt: string;
}

const linksFile = () => path.join(cacheDir(), "links.json");
export const listLinks = () => readJson<Link[]>(linksFile(), []);

export async function addLink(file: string, asset?: string) {
  const ref = parseFigmaRef(file);
  const m = await fileMeta(ref.fileKey);
  const links = await listLinks();
  const l: Link = { fileKey: ref.fileKey, name: m.name, asset: asset || undefined, url: `https://www.figma.com/design/${ref.fileKey}/`, addedAt: new Date().toISOString() };
  const i = links.findIndex((x) => x.fileKey === ref.fileKey);
  if (i >= 0) links[i] = { ...links[i], ...l };
  else links.push(l);
  await writeJson(linksFile(), links);
  return l;
}

export async function removeLink(file: string) {
  const ref = parseFigmaRef(file);
  const links = (await listLinks()).filter((x) => x.fileKey !== ref.fileKey);
  await writeJson(linksFile(), links);
  return links;
}

// ---------- Vigilancia de cambios de diseño (sondeo; alternativa a webhooks) ----------

interface Watch {
  fileKey: string;
  name: string;
  changeId?: string;
  version: string;
  lastModified: string;
  checkedAt: string;
}
const watchFile = () => path.join(cacheDir(), "watch.json");
export const listWatches = () => readJson<Watch[]>(watchFile(), []);

export async function addWatch(file: string, changeId?: string) {
  const ref = parseFigmaRef(file);
  if (changeId) changeDir(changeId);
  const m = await fileMeta(ref.fileKey);
  const ws = (await listWatches()).filter((w) => !(w.fileKey === ref.fileKey && w.changeId === changeId));
  const w: Watch = { fileKey: ref.fileKey, name: m.name, changeId, version: m.version, lastModified: m.lastModified, checkedAt: new Date().toISOString() };
  ws.push(w);
  await writeJson(watchFile(), ws);
  return w;
}

export async function removeWatch(file: string, changeId?: string) {
  const ref = parseFigmaRef(file);
  const ws = (await listWatches()).filter((w) => !(w.fileKey === ref.fileKey && (!changeId || w.changeId === changeId)));
  await writeJson(watchFile(), ws);
  return ws;
}

export async function checkWatches() {
  const ws = await listWatches();
  const changed: any[] = [];
  for (const w of ws) {
    try {
      const m = await fileMeta(w.fileKey);
      if (m.version !== w.version) {
        const vs = await versions(w.fileKey, 20).catch(() => []);
        const since = vs.filter((v: any) => v.at > w.lastModified);
        changed.push({ fileKey: w.fileKey, name: m.name, changeId: w.changeId, lastModified: m.lastModified, newVersions: since });
        if (w.changeId) {
          try {
            const dir = changeDir(w.changeId);
            await fs.mkdir(dir, { recursive: true });
            const line = `- ${new Date().toISOString()} · ${m.name} cambió (versión ${m.version}, modificado ${m.lastModified})${since.length ? ": " + since.map((v: any) => v.label || v.description || v.id).join("; ") : ""}\n`;
            await fs.appendFile(path.join(dir, "design-changes.md"), line, "utf8");
          } catch {
            /* el cambio ya no existe */
          }
        }
        w.version = m.version;
        w.lastModified = m.lastModified;
      }
      w.checkedAt = new Date().toISOString();
    } catch (err) {
      changed.push({ fileKey: w.fileKey, error: err instanceof Error ? err.message : String(err) });
    }
  }
  await writeJson(watchFile(), ws);
  return { watched: ws.length, changed };
}

// ---------- Webhooks (API v2; requieren plan con webhooks y endpoint público) ----------

export async function webhooksList(opts: { teamId?: string; file?: string }) {
  if (opts.file) {
    const ref = parseFigmaRef(opts.file);
    return (await api(`/v2/webhooks?context=file&context_id=${ref.fileKey}`)).webhooks || [];
  }
  if (opts.teamId) return (await api(`/v2/teams/${encodeURIComponent(opts.teamId)}/webhooks`)).webhooks || [];
  return (await api(`/v2/webhooks`)).webhooks || [];
}

export async function webhookCreate(o: { eventType: string; endpoint: string; passcode: string; file?: string; teamId?: string; description?: string }) {
  if (!/^https:\/\//.test(o.endpoint)) throw new FigmaError(0, "El endpoint debe ser una URL https pública");
  const body: any = { event_type: o.eventType, endpoint: o.endpoint, passcode: o.passcode, description: o.description || "Atalaya" };
  if (o.file) {
    body.context = "file";
    body.context_id = parseFigmaRef(o.file).fileKey;
  } else if (o.teamId) body.team_id = o.teamId;
  else throw new FigmaError(0, "Indica file o team_id");
  const r = await api(`/v2/webhooks`, { method: "POST", body });
  return { id: r.id, event_type: r.event_type, status: r.status, endpoint: r.endpoint, context: r.context, context_id: r.context_id };
}

export async function webhookDelete(id: string) {
  await api(`/v2/webhooks/${encodeURIComponent(id)}`, { method: "DELETE" });
  return { deleted: id };
}

// ---------- Cambios de Atalaya (para la pantalla) ----------

export async function listChanges() {
  const base = path.join(ctx.root, "changes");
  let ents: import("node:fs").Dirent[] = [];
  try {
    ents = await fs.readdir(base, { withFileTypes: true });
  } catch {
    return [];
  }
  const out: { id: string; title: string; state: string }[] = [];
  for (const e of ents) {
    if (!e.isDirectory() || !CHANGE_ID.test(e.name)) continue;
    const cj = await readJson<any>(path.join(base, e.name, "change.json"), {});
    if (["delivered", "cancelled"].includes(cj.state)) continue;
    out.push({ id: e.name, title: cj.title || e.name, state: cj.state || "" });
  }
  return out.sort((a, b) => b.id.localeCompare(a.id));
}

function runAtalaya(args: string[]): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [path.join(ctx.root, "bin", "atalaya"), ...args], { cwd: ctx.root, windowsHide: true });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (out += d));
    p.on("close", (code) => resolve({ code: code ?? 1, out }));
    p.on("error", (e) => resolve({ code: 1, out: e.message }));
  });
}

/** Crea un cambio de Atalaya a partir de un frame: atalaya change new + request.md + volcado. */
export async function changeFromFrame(title: string, file: string, nodeId: string) {
  const t = String(title || "").trim();
  if (!t) throw new FigmaError(0, "Falta el título");
  const d = new Date();
  const id = `CHG-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}-${slug(t).slice(0, 40)}`;
  const r = await runAtalaya(["change", "new", id, "--title", t]);
  if (r.code !== 0) throw new FigmaError(0, `atalaya change new falló: ${r.out.trim().slice(0, 300)}`);
  const dump = await dumpToChange(id, file, [nodeId], { renders: true, depth: 6 });
  const ref = parseFigmaRef(file);
  const url = `https://www.figma.com/design/${ref.fileKey}/?node-id=${normalizeNodeId(nodeId).replace(/:/g, "-")}`;
  const req = path.join(ctx.root, "changes", id, "request.md");
  const prev = existsSync(req) ? await fs.readFile(req, "utf8") : `# ${t}\n`;
  await fs.writeFile(
    req,
    `${prev.trimEnd()}\n\n## Fuentes\n\n- Diseño en Figma: ${url}\n- Volcado: \`figma/README.md\` (${dump.frames.map((f) => f.name).join(", ")})\n`,
    "utf8",
  );
  return { id, dump };
}
