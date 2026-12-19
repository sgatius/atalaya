#!/usr/bin/env node
// Plugin Excalidraw para Atalaya: servidor MCP (stdio) + editor web Excalidraw servido en localhost.
// stdout es el canal MCP: trazas solo por stderr.
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { promises as fs } from "node:fs";
import { DiagramStore } from "./store.js";
import { sceneToSvg } from "./svg.js";
import { startHttp } from "./http.js";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const atalayaRoot = path.resolve(arg("--atalaya-root") || process.env.ATALAYA_ROOT || process.cwd());
const dirSetting = process.env.EXCALIDRAW_DIAGRAMS_DIR || "diagrams";
const port = Number(process.env.EXCALIDRAW_PORT || 4590);
const serveUi = /^(true|1|yes)$/i.test(process.env.EXCALIDRAW_SERVE_UI || "false");
const store = new DiagramStore(path.resolve(atalayaRoot, dirSetting));

const editorLink = (base: string, p?: string) => (p ? `${base}/?path=${encodeURIComponent(DiagramStore.diagramPath(p))}` : base);

if (process.argv.includes("--test-connection")) {
  try {
    await store.ensureRoot();
    const tree = await store.tree();
    const count = JSON.stringify(tree).split('"type":"diagram"').length - 1;
    console.log(`OK — ${store.root} — ${count} diagrama(s) — editor en http://localhost:${port}`);
    process.exit(0);
  } catch (err) {
    console.log(`ERROR — ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}

if (process.argv.includes("--ui")) {
  // Pantalla integrada en Atalaya: el dashboard asigna el puerto (ATALAYA_UI_PORT) y gestiona el proceso.
  await store.ensureRoot();
  const uiPort = Number(process.env.ATALAYA_UI_PORT);
  if (!uiPort) { console.error("Falta ATALAYA_UI_PORT"); process.exit(1); }
  const r = await startHttp(store, uiPort);
  if (!r.owned) { console.error(`El puerto ${uiPort} ya está en uso`); process.exit(1); }
  console.error(`Pantalla Diagramas en ${r.url} (diagramas en ${store.root})`);
} else if (process.argv.includes("--serve")) {
  await store.ensureRoot();
  const r = await startHttp(store, port);
  console.error(r.owned ? `Editor Excalidraw en ${r.url} (diagramas en ${store.root})` : `El puerto ${port} ya está en uso: ${r.url}`);
  if (!r.owned) process.exit(1);
} else {
  let httpUrl: string | null = null;
  const ensureHttp = async (): Promise<string> => {
    if (!httpUrl) httpUrl = (await startHttp(store, port)).url;
    return httpUrl;
  };
  if (serveUi) ensureHttp().catch((e) => console.error("excalidraw: no se pudo arrancar el editor:", e?.message));

  const text = (t: string, isError = false) => ({ content: [{ type: "text" as const, text: t }], isError });
  const guard = async (fn: () => Promise<ReturnType<typeof text>>) => {
    try {
      return await fn();
    } catch (err) {
      return text(`Error: ${err instanceof Error ? err.message : String(err)}`, true);
    }
  };

  const server = new McpServer({ name: "excalidraw", version: "0.3.2" });

  server.registerTool(
    "excalidraw_editor_url",
    {
      title: "URL del editor",
      description: "Devuelve la URL del editor web (y de un diagrama concreto) y arranca el servidor si no está levantado. En Atalaya, el usuario también lo tiene en Plugins → Excalidraw → Abrir Diagramas.",
      inputSchema: { path: z.string().optional().describe("Diagrama a abrir, p.ej. portal/arquitectura") },
    },
    async ({ path: p }) => guard(async () => text(editorLink(await ensureHttp(), p))),
  );

  server.registerTool(
    "excalidraw_list",
    { title: "Listar diagramas", description: "Lista el árbol de carpetas y diagramas (.excalidraw) guardados en Atalaya.", inputSchema: {} },
    async () =>
      guard(async () => {
        const lines: string[] = [];
        const walk = (nodes: Awaited<ReturnType<DiagramStore["tree"]>>, depth: number) => {
          for (const n of nodes) {
            lines.push(`${"  ".repeat(depth)}${n.type === "folder" ? "📁 " + n.name + "/" : "• " + n.path}`);
            if (n.children) walk(n.children, depth + 1);
          }
        };
        walk(await store.tree(), 0);
        return text(lines.length ? `Raíz: ${store.root}\n${lines.join("\n")}` : `Raíz: ${store.root}\n(sin diagramas)`);
      }),
  );

  server.registerTool(
    "excalidraw_read",
    {
      title: "Leer diagrama",
      description: "Lee un diagrama: resumen de sus elementos y textos, o el JSON completo.",
      inputSchema: {
        path: z.string().describe("Ruta relativa del diagrama (con o sin .excalidraw)"),
        full: z.boolean().optional().describe("true = devuelve el JSON completo"),
      },
    },
    async ({ path: p, full }) =>
      guard(async () => {
        const scene = (await store.read(p)) as { elements?: any[] };
        if (full) return text(JSON.stringify(scene, null, 2));
        const els = (scene.elements || []).filter((e) => !e.isDeleted);
        const byType: Record<string, number> = {};
        for (const e of els) byType[e.type] = (byType[e.type] || 0) + 1;
        const texts = els.filter((e) => e.type === "text" && e.text).map((e) => `- ${String(e.text).replace(/\n/g, " ")}`);
        return text(`${p}: ${els.length} elementos ${JSON.stringify(byType)}\nTextos:\n${texts.join("\n") || "(ninguno)"}`);
      }),
  );

  server.registerTool(
    "excalidraw_save",
    {
      title: "Guardar diagrama",
      description: "Crea o sobrescribe un diagrama .excalidraw en una carpeta (modifica ficheros de diagramas).",
      inputSchema: {
        path: z.string().describe("Ruta relativa, p.ej. portal/backend/flujo-alta"),
        scene: z.string().describe("JSON de una escena Excalidraw ({elements, appState, files}) o un array de elementos"),
        overwrite: z.boolean().optional().describe("Permitir sobrescribir si ya existe (por defecto false)"),
      },
    },
    async ({ path: p, scene, overwrite }) =>
      guard(async () => {
        if (!overwrite) {
          const exists = await store.read(p).then(() => true, () => false);
          if (exists) return text(`Ya existe ${DiagramStore.diagramPath(p)}; usa overwrite=true para sobrescribir.`, true);
        }
        const saved = await store.write(p, JSON.parse(scene));
        return text(`Guardado ${saved}\nAbrir: ${editorLink(httpUrl || `http://localhost:${port}`, saved)}`);
      }),
  );

  server.registerTool(
    "excalidraw_export",
    {
      title: "Exportar diagrama a SVG",
      description:
        "Exporta un diagrama a SVG dentro de changes/<id>/ para incrustarlo en una spec (![..](excalidraw/x.svg)). Usa la exportación del editor si está al día; si no, un render propio. Modifica ficheros del cambio.",
      inputSchema: {
        path: z.string().describe("Diagrama a exportar, p.ej. portal/backend/flujo-alta"),
        change: z.string().describe("Id del cambio, p.ej. CHG-123"),
        name: z.string().optional().describe("Nombre del fichero sin extensión (por defecto, el del diagrama)"),
      },
    },
    async ({ path: p, change, name }) =>
      guard(async () => {
        if (!/^[A-Za-z0-9._-]+$/.test(change)) throw new Error("Id de cambio no válido");
        const changeDir = path.join(atalayaRoot, "changes", change);
        await fs.access(changeDir).catch(() => { throw new Error(`No existe changes/${change}`); });
        const base = (name || path.basename(DiagramStore.diagramPath(p), ".excalidraw")).replace(/[^A-Za-z0-9._-]+/g, "-");
        const svg = (await store.readFreshSvg(p)) ?? sceneToSvg((await store.read(p)) as any);
        const dir = path.join(changeDir, "excalidraw");
        await fs.mkdir(dir, { recursive: true });
        await fs.writeFile(path.join(dir, `${base}.svg`), svg, "utf8");
        const rel = `excalidraw/${base}.svg`;
        return text(`Exportado changes/${change}/${rel}\nIncrústalo en la spec (ruta relativa a changes/${change}/):\n![${base}](${rel})\nFuente editable: ${DiagramStore.diagramPath(p)}`);
      }),
  );

  server.registerTool(
    "excalidraw_mkdir",
    {
      title: "Crear carpeta",
      description: "Crea una carpeta de diagramas (modifica ficheros de diagramas).",
      inputSchema: { path: z.string().describe("Ruta relativa de la carpeta") },
    },
    async ({ path: p }) => guard(async () => (await store.mkdir(p), text(`Carpeta creada: ${p}`))),
  );

  server.registerTool(
    "excalidraw_delete",
    {
      title: "Borrar",
      description: "Borra un diagrama o una carpeta vacía (modifica ficheros de diagramas).",
      inputSchema: { path: z.string().describe("Ruta relativa del diagrama (.excalidraw) o carpeta vacía") },
    },
    async ({ path: p }) => guard(async () => (await store.remove(p), text(`Borrado: ${p}`))),
  );

  await server.connect(new StdioServerTransport());
  console.error(`excalidraw MCP listo (stdio) — diagramas en ${store.root}`);
}
