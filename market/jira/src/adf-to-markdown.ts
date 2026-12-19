import { createHash } from "node:crypto";
import { markdownToAdf } from "./markdown-to-adf.js";

// ADF (Atlassian Document Format) → Markdown estable para el espejo.
// Lo que no tiene equivalente exacto en Markdown (imágenes, paneles, menciones, colores…) se representa como texto
// y el resultado se marca `lossy`: ese campo no debe subirse porque se perdería contenido en Jira.

interface Node {
  type?: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
  content?: Node[];
}

export interface AdfToMarkdownResult {
  markdown: string;
  /** true si había nodos sin equivalente exacto en Markdown */
  lossy: boolean;
  /** Tipos de nodo/marca no representables encontrados */
  unsupported: string[];
}

const LOSSLESS_MARKS = new Set(["strong", "em", "strike", "code", "link"]);

class Ctx {
  unsupported = new Set<string>();
  lossy(kind: string) {
    this.unsupported.add(kind);
  }
}

function escapeText(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/([*`[\]<>|~])/g, "\\$1")
    .replace(/(^|\W)_|_(?=\W|$)/g, (m) => m.replace("_", "\\_"));
}

// Escapes at the beginning of a line that would turn text into a block
function escapeLineStart(line: string): string {
  return line
    .replace(/^(\s*)(#{1,6}\s|>|[-+]\s|=+\s*$)/, "$1\\$2")
    .replace(/^(\s*\d+)([.)]\s)/, "$1\\$2");
}

function sameMarks(a: Node, b: Node): boolean {
  return JSON.stringify(a.marks || []) === JSON.stringify(b.marks || []);
}

function renderInline(nodes: Node[] = [], ctx: Ctx): string {
  // Join adjacent text nodes with identical marks: `**a****b**` would not parse back
  const merged: Node[] = [];
  for (const n of nodes) {
    const last = merged[merged.length - 1];
    if (n.type === "text" && last?.type === "text" && sameMarks(last, n)) {
      merged[merged.length - 1] = { ...last, text: (last.text || "") + (n.text || "") };
    } else merged.push(n);
  }

  return merged
    .map((n) => {
      switch (n.type) {
        case "text":
          return renderText(n, ctx);
        case "hardBreak":
          return "\\\n";
        case "mention":
          ctx.lossy("mention");
          return escapeText(String(n.attrs?.text ?? "@usuario"));
        case "emoji":
          return String(n.attrs?.text ?? n.attrs?.shortName ?? "");
        case "date": {
          ctx.lossy("date");
          const d = new Date(Number(n.attrs?.timestamp));
          return isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10);
        }
        case "status":
          ctx.lossy("status");
          return escapeText(String(n.attrs?.text ?? ""));
        case "inlineCard": {
          const url = String(n.attrs?.url ?? "");
          return url ? `[${escapeText(url)}](${url})` : "";
        }
        case "mediaInline":
          ctx.lossy("media");
          return `[adjunto: ${escapeText(String(n.attrs?.alt ?? n.attrs?.id ?? ""))}]`;
        default:
          if (n.type) ctx.lossy(n.type);
          return renderInline(n.content, ctx);
      }
    })
    .join("");
}

function renderText(n: Node, ctx: Ctx): string {
  const raw = n.text || "";
  if (!raw) return "";
  const marks = n.marks || [];
  for (const m of marks) if (!LOSSLESS_MARKS.has(m.type)) ctx.lossy(`mark:${m.type}`);

  const code = marks.some((m) => m.type === "code");
  let inner: string;
  if (code) {
    const fence = raw.includes("`") ? "``" : "`";
    const pad = raw.startsWith("`") || raw.endsWith("`") ? " " : "";
    inner = `${fence}${pad}${raw}${pad}${fence}`;
  } else {
    inner = escapeText(raw);
  }

  // Leading/trailing spaces must stay outside the emphasis markers
  const lead = code ? "" : (inner.match(/^\s+/)?.[0] ?? "");
  const trail = code ? "" : (inner.match(/\s+$/)?.[0] ?? "");
  let core = code ? inner : inner.trim();
  if (!core) return inner;

  if (!code) {
    if (marks.some((m) => m.type === "strike")) core = `~~${core}~~`;
    if (marks.some((m) => m.type === "em")) core = `*${core}*`;
    if (marks.some((m) => m.type === "strong")) core = `**${core}**`;
  }
  const link = marks.find((m) => m.type === "link");
  if (link) core = `[${core}](${String(link.attrs?.href ?? "")})`;
  return lead + core + trail;
}

function indent(text: string, spaces: number): string {
  const pad = " ".repeat(spaces);
  return text
    .split("\n")
    .map((line, i) => (i === 0 || line === "" ? line : pad + line))
    .join("\n");
}

function renderBlocks(nodes: Node[] = [], ctx: Ctx): string {
  return nodes
    .map((n) => renderBlock(n, ctx))
    .filter((b) => b !== "")
    .join("\n\n");
}

function renderListItem(item: Node, ctx: Ctx): string {
  // Tight lists: blocks of an item separated by a single line break
  return (item.content || [])
    .map((child) => renderBlock(child, ctx))
    .filter((b) => b !== "")
    .join("\n");
}

function renderBlock(n: Node, ctx: Ctx): string {
  switch (n.type) {
    case "paragraph":
      return renderInline(n.content, ctx)
        .split("\n")
        .map(escapeLineStart)
        .join("\n");
    case "heading": {
      const level = Math.min(6, Math.max(1, Number(n.attrs?.level) || 1));
      return `${"#".repeat(level)} ${renderInline(n.content, ctx).replace(/\\\n/g, " ")}`;
    }
    case "bulletList":
      return (n.content || []).map((item) => `- ${indent(renderListItem(item, ctx), 2)}`).join("\n");
    case "orderedList": {
      const start = Number(n.attrs?.order) || 1;
      return (n.content || [])
        .map((item, i) => {
          const prefix = `${start + i}. `;
          return prefix + indent(renderListItem(item, ctx), prefix.length);
        })
        .join("\n");
    }
    case "taskList":
      ctx.lossy("taskList");
      return (n.content || [])
        .map((item) => {
          const done = item.attrs?.state === "DONE";
          const text = item.type === "taskItem" ? renderInline(item.content, ctx) : renderListItem(item, ctx);
          return `- [${done ? "x" : " "}] ${indent(text, 2)}`;
        })
        .join("\n");
    case "codeBlock": {
      const text = (n.content || []).map((c) => c.text || "").join("");
      const lang = n.attrs?.language ? String(n.attrs.language) : "";
      const fence = text.includes("```") ? "~~~~" : "```";
      return `${fence}${lang}\n${text}\n${fence}`;
    }
    case "blockquote":
      return renderBlocks(n.content, ctx)
        .split("\n")
        .map((line) => (line ? `> ${line}` : ">"))
        .join("\n");
    case "rule":
      return "---";
    case "table":
      return renderTable(n, ctx);
    case "blockCard":
    case "embedCard": {
      const url = String(n.attrs?.url ?? "");
      return url ? `[${escapeText(url)}](${url})` : "";
    }
    case "mediaSingle":
    case "mediaGroup":
    case "media": {
      ctx.lossy("media");
      const media = n.type === "media" ? [n] : n.content || [];
      return media.map((m) => `\\[adjunto: ${escapeText(String(m.attrs?.alt ?? m.attrs?.id ?? "imagen"))}\\]`).join("\n");
    }
    case "text":
    case "hardBreak":
    case "mention":
    case "emoji":
    case "inlineCard":
      return renderInline([n], ctx);
    default:
      // panel, expand, layoutSection, decisionList… → su contenido, marcado como no representable
      if (n.type) ctx.lossy(n.type);
      return renderBlocks(n.content, ctx);
  }
}

function renderTable(n: Node, ctx: Ctx): string {
  const rows = (n.content || []).map((row) =>
    (row.content || []).map((cell) => {
      if (Number(cell.attrs?.colspan) > 1 || Number(cell.attrs?.rowspan) > 1) ctx.lossy("table:span");
      const blocks = cell.content || [];
      if (blocks.length > 1 || blocks.some((b) => b.type !== "paragraph")) ctx.lossy("table:block");
      return blocks
        .map((b) => (b.type === "paragraph" ? renderInline(b.content, ctx) : renderBlock(b, ctx)))
        .join(" ")
        .replace(/\\\n|\n/g, " ")
        .trim();
    })
  );
  if (rows.length === 0) return "";
  const width = Math.max(...rows.map((r) => r.length));
  const line = (cells: string[]) =>
    `| ${Array.from({ length: width }, (_, i) => cells[i] ?? "").join(" | ")} |`;
  return [line(rows[0]), `| ${Array(width).fill("---").join(" | ")} |`, ...rows.slice(1).map(line)].join("\n");
}

export function adfToMarkdown(adf: unknown): AdfToMarkdownResult {
  if (adf === null || adf === undefined || adf === "") return { markdown: "", lossy: false, unsupported: [] };
  if (typeof adf === "string") return { markdown: adf.trim(), lossy: false, unsupported: [] };
  if (typeof adf !== "object") return { markdown: String(adf), lossy: false, unsupported: [] };
  const ctx = new Ctx();
  const node = adf as Node;
  const markdown = (node.type === "doc" ? renderBlocks(node.content, ctx) : renderBlock(node, ctx)).trim();
  return { markdown, lossy: ctx.unsupported.size > 0, unsupported: [...ctx.unsupported].sort() };
}

/** Forma canónica de un Markdown (ida y vuelta por ADF) para comparar sin falsos cambios. */
export function normalizeMarkdown(markdown: string): string {
  const text = (markdown || "").replace(/\r\n/g, "\n").trim();
  if (!text) return "";
  return adfToMarkdown(markdownToAdf(text)).markdown.trim();
}

export function hashText(text: string): string {
  return createHash("sha1").update(text, "utf8").digest("hex").slice(0, 16);
}
