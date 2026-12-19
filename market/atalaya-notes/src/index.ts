#!/usr/bin/env node
// Plugin atalaya-notes: cuaderno personal de notas (árbol de carpetas, editor enriquecido, historial y papelera).
// Servidor MCP (stdio) + pantalla web (--ui) servida en 127.0.0.1. stdout es el canal MCP: trazas solo por stderr.
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { NoteStore, htmlToText, type TreeNode } from "./store.js";
import { ExcalidrawBridge } from "./excalidraw.js";
import { startHttp } from "./http.js";

const VERSION = "0.2.0";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const num = (v: string | undefined, def: number, min: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= min ? n : def;
};

const atalayaRoot = path.resolve(arg("--atalaya-root") || process.env.ATALAYA_ROOT || process.cwd());
const store = new NoteStore(path.resolve(atalayaRoot, process.env.ATALAYA_NOTES_DIR || ".atalaya/notes"), {
  trashDays: num(process.env.ATALAYA_NOTES_TRASH_DAYS, 7, 1),
  historyMax: num(process.env.ATALAYA_NOTES_HISTORY_MAX, 100, 1),
  historyIntervalSec: num(process.env.ATALAYA_NOTES_HISTORY_INTERVAL, 60, 0),
});
const excalidraw = new ExcalidrawBridge(atalayaRoot, process.env.ATALAYA_NOTES_EXCALIDRAW_DIR || undefined);

const countNotes = (nodes: TreeNode[]): number => nodes.reduce((n, x) => n + (x.type === "note" ? 1 : countNotes(x.children || [])), 0);
const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
/** Texto plano → HTML de nota (párrafos; líneas «- » como lista). */
function textToHtml(text: string): string {
  return text
    .split(/\n{2,}/)
    .map((block) => {
      const lines = block.split("\n");
      if (lines.every((l) => /^\s*[-*] /.test(l))) return `<ul>${lines.map((l) => `<li>${escapeHtml(l.replace(/^\s*[-*] /, ""))}</li>`).join("")}</ul>`;
      const h = /^(#{1,3}) (.*)$/.exec(block);
      if (h && lines.length === 1) return `<h${h[1].length}>${escapeHtml(h[2])}</h${h[1].length}>`;
      return `<p>${lines.map(escapeHtml).join("<br>")}</p>`;
    })
    .join("\n");
}

if (process.argv.includes("--test-connection")) {
  try {
    await store.ensureRoot();
    const purged = await store.purgeOldTrash();
    const notes = countNotes(await store.tree());
    const trash = (await store.listTrash()).length;
    console.log(`OK — ${store.root} — ${notes} nota(s), ${trash} en papelera${purged ? ` (${purged} purgada(s))` : ""} — Excalidraw ${excalidraw.installed ? "disponible" : "no instalado"}`);
    process.exit(0);
  } catch (err) {
    console.log(`ERROR — ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}

/** Purga automática de la papelera (al arrancar y cada hora). */
function schedulePurge(): void {
  const run = () => store.purgeOldTrash().then((n) => n && console.error(`atalaya-notes: ${n} elemento(s) purgado(s) de la papelera`), () => undefined);
  run();
  setInterval(run, 3600 * 1000).unref();
}

if (process.argv.includes("--ui") || process.argv.includes("--serve")) {
  await store.ensureRoot();
  const uiPort = process.argv.includes("--ui") ? Number(process.env.ATALAYA_UI_PORT) : num(process.env.ATALAYA_NOTES_PORT, 4591, 1);
  if (!uiPort) { console.error("Falta ATALAYA_UI_PORT"); process.exit(1); }
  const r = await startHttp(store, excalidraw, uiPort);
  if (!r.owned) { console.error(`El puerto ${uiPort} ya está en uso`); process.exit(1); }
  schedulePurge();
  const stop = () => { excalidraw.stop(); process.exit(0); };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  console.error(`Cuaderno de notas en ${r.url} (notas en ${store.root})`);
} else {
  await store.ensureRoot();
  schedulePurge();
  const text = (t: string, isError = false) => ({ content: [{ type: "text" as const, text: t }], isError });
  const guard = async (fn: () => Promise<ReturnType<typeof text>>) => {
    try {
      return await fn();
    } catch (err) {
      return text(`Error: ${err instanceof Error ? err.message : String(err)}`, true);
    }
  };

  const server = new McpServer({ name: "atalaya-notes", version: VERSION });

  server.registerTool(
    "atalaya_notes_list",
    { title: "Listar notas", description: "Lista el árbol de carpetas y notas del cuaderno personal.", inputSchema: {} },
    async () =>
      guard(async () => {
        const lines: string[] = [];
        const walk = (nodes: TreeNode[], depth: number) => {
          for (const n of nodes) {
            lines.push(`${"  ".repeat(depth)}${n.type === "folder" ? "📁 " + n.name + "/" : "📝 " + n.path}`);
            if (n.children) walk(n.children, depth + 1);
          }
        };
        walk(await store.tree(), 0);
        return text(lines.length ? lines.join("\n") : "(cuaderno vacío)");
      }),
  );

  server.registerTool(
    "atalaya_notes_read",
    {
      title: "Leer nota",
      description: "Lee una nota del cuaderno: texto plano (por defecto) o el HTML completo.",
      inputSchema: {
        path: z.string().describe("Ruta de la nota sin extensión, p.ej. proyectos/ideas"),
        html: z.boolean().optional().describe("true = devuelve el HTML tal cual"),
      },
    },
    async ({ path: p, html }) =>
      guard(async () => {
        const n = await store.read(p);
        return text(`# ${n.path} (modificada ${n.mtime})\n\n${html ? n.html : htmlToText(n.html)}`);
      }),
  );

  server.registerTool(
    "atalaya_notes_search",
    {
      title: "Buscar notas",
      description: "Busca texto en los nombres y el contenido de las notas.",
      inputSchema: { query: z.string().describe("Texto a buscar (sin distinguir mayúsculas)") },
    },
    async ({ query }) =>
      guard(async () => {
        const r = await store.search(query);
        return text(r.length ? r.map((x) => `- ${x.path}${x.snippet ? `: …${x.snippet}…` : ""}`).join("\n") : "Sin resultados");
      }),
  );

  server.registerTool(
    "atalaya_notes_write",
    {
      title: "Escribir nota",
      description:
        "Crea una nota, la sobrescribe o le añade contenido al final (modifica el cuaderno; la versión anterior queda en el historial). Sin path crea un borrador.",
      inputSchema: {
        path: z.string().optional().describe("Ruta sin extensión, p.ej. reuniones/2026-11-07. Vacío = «Borrador <fecha>» en la raíz"),
        content: z.string().describe("Contenido: texto plano (párrafos, «- » listas, «# » títulos) o HTML si format=html"),
        format: z.enum(["text", "html"]).optional().describe("Formato de content (por defecto text)"),
        mode: z.enum(["create", "overwrite", "append"]).optional().describe("create (por defecto, falla si existe), overwrite o append"),
      },
    },
    async ({ path: p, content, format, mode }) =>
      guard(async () => {
        const html = format === "html" ? content : textToHtml(content);
        const rel = p?.trim() ? NoteStore.notePath(p) : await store.draftName();
        const exists = await store.noteExists(rel);
        const m = mode || "create";
        if (m === "create" && exists) return text(`Ya existe la nota ${rel}; usa mode=overwrite o mode=append.`, true);
        if (m !== "create" && !exists) return text(`No existe la nota ${rel}; usa mode=create.`, true);
        const final = m === "append" ? (await store.read(rel)).html + "\n" + html : html;
        return text(`Guardada ${await store.write(rel, final, { forceSnapshot: m !== "create" })}`);
      }),
  );

  server.registerTool(
    "atalaya_notes_mkdir",
    {
      title: "Crear carpeta",
      description: "Crea una carpeta (o subcarpetas) en el cuaderno (modifica el cuaderno).",
      inputSchema: { path: z.string().describe("Ruta de la carpeta, p.ej. proyectos/atalaya") },
    },
    async ({ path: p }) => guard(async () => (await store.mkdir(p), text(`Carpeta creada: ${p}`))),
  );

  server.registerTool(
    "atalaya_notes_trash",
    {
      title: "Enviar a la papelera",
      description: "Mueve una nota o carpeta a la papelera (modifica el cuaderno; se puede restaurar hasta que se vacíe).",
      inputSchema: { path: z.string().describe("Ruta de la nota (sin extensión) o de la carpeta") },
    },
    async ({ path: p }) =>
      guard(async () => {
        const it = await store.trash(p);
        return text(`En la papelera: ${it.path} (se vacía automáticamente a los ${store.opts.trashDays} días)`);
      }),
  );

  server.registerTool(
    "atalaya_notes_history",
    {
      title: "Historial de una nota",
      description: "Lista las versiones anteriores de una nota o lee una versión concreta (solo lectura).",
      inputSchema: {
        path: z.string().describe("Ruta de la nota sin extensión"),
        version: z.string().optional().describe("Id de versión a leer (de la lista)"),
      },
    },
    async ({ path: p, version }) =>
      guard(async () => {
        if (version) return text(htmlToText(await store.readVersion(p, version)));
        const v = await store.history(p);
        return text(v.length ? v.map((x) => `- ${x.id} (${x.date}, ${x.size} B)`).join("\n") : "Sin versiones anteriores");
      }),
  );

  server.registerTool(
    "atalaya_notes_restore",
    {
      title: "Restaurar versión",
      description: "Restaura una versión anterior de una nota (modifica el cuaderno; la versión actual queda en el historial).",
      inputSchema: {
        path: z.string().describe("Ruta de la nota sin extensión"),
        version: z.string().describe("Id de versión (de atalaya_notes_history)"),
      },
    },
    async ({ path: p, version }) => guard(async () => (await store.restoreVersion(p, version), text(`Restaurada ${p} a la versión ${version}`))),
  );

  await server.connect(new StdioServerTransport());
  console.error(`atalaya-notes MCP listo (stdio) — notas en ${store.root}`);
}
