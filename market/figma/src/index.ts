#!/usr/bin/env node
// Plugin MCP de Figma para Atalaya.
// stdout es el canal MCP (stdio): nada de console.log en modo servidor; trazas por console.error.
import path from "node:path";
import { promises as fs } from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { parseFigmaRef, outlineMd } from "./figma.js";
import * as ops from "./ops.js";

const argv = process.argv;
const rootIdx = argv.indexOf("--atalaya-root");
ops.ctx.root = path.resolve(rootIdx > 0 && argv[rootIdx + 1] ? argv[rootIdx + 1] : process.cwd());

if (argv.includes("--test-connection")) {
  // Botón «Probar conexión»: aquí sí se escribe en stdout. Nunca se imprime el token.
  try {
    const m = await ops.me();
    console.log(`OK — Figma conectado como ${m.handle}${m.email ? ` (${m.email})` : ""}`);
    process.exit(0);
  } catch (err) {
    console.log(`ERROR — ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}

if (argv.includes("--ui")) {
  const { startUi } = await import("./http.js");
  const port = Number(process.env.ATALAYA_UI_PORT || 4591);
  await startUi(port);
} else {
  await startMcp();
}

type Out = { content: { type: "text"; text: string }[]; isError?: boolean };
const MAX = 60000;
function text(v: unknown): Out {
  let s = typeof v === "string" ? v : JSON.stringify(v, null, 2);
  if (s.length > MAX) s = s.slice(0, MAX) + `\n… [recortado: ${s.length - MAX} caracteres más; reduce depth o vuelca al cambio]`;
  return { content: [{ type: "text", text: s }] };
}
function wrap<A>(fn: (a: A) => Promise<unknown>) {
  return async (a: A): Promise<Out> => {
    try {
      return text(await fn(a));
    } catch (err) {
      return { content: [{ type: "text", text: `Error: ${err instanceof Error ? err.message : String(err)}` }], isError: true };
    }
  };
}

async function startMcp() {
  const server = new McpServer({ name: "figma", version: "0.1.0" });
  const file = z.string().describe("URL de Figma (design/file/proto, admite ?node-id=) o fileKey");
  const nodeIds = z.array(z.string()).optional().describe("Ids de nodo (1:2 o 1-2). Si se omiten se usa el node-id de la URL");
  const changeId = z.string().describe("Id del cambio de Atalaya, p.ej. CHG-20261124-alta");

  server.registerTool(
    "figma_me",
    { title: "Usuario de Figma", description: "Comprueba el token y devuelve el usuario de Figma conectado (solo lectura).", inputSchema: {} },
    wrap(async () => ops.me()),
  );

  server.registerTool(
    "figma_open",
    {
      title: "Abrir URL de Figma",
      description: "Resuelve una URL de Figma a fileKey + nodeId y devuelve nombre, versión y última modificación del archivo (solo lectura).",
      inputSchema: { url: file },
    },
    wrap(async ({ url }: { url: string }) => {
      const ref = parseFigmaRef(url);
      return { ...ref, ...(await ops.fileMeta(ref.fileKey)) };
    }),
  );

  server.registerTool(
    "figma_file_outline",
    {
      title: "Estructura del archivo",
      description: "Páginas y frames de primer nivel (con depth 3, también sus hijos) con nombres e ids (solo lectura).",
      inputSchema: { file, depth: z.number().int().min(1).max(4).optional().describe("Profundidad (1-4, por defecto 2)") },
    },
    wrap(async ({ file, depth }: { file: string; depth?: number }) => ops.outline(file, depth ?? 2)),
  );

  server.registerTool(
    "figma_node",
    {
      title: "Detalle de nodo",
      description:
        "Resumen de uno o varios nodos para implementarlos: auto-layout, tamaños, colores, radios, sombras, tipografías, textos, instancias de componentes y variables enlazadas. format=markdown (por defecto) o json (solo lectura).",
      inputSchema: {
        file,
        node_ids: nodeIds,
        depth: z.number().int().min(1).max(12).optional().describe("Profundidad del árbol (por defecto 4)"),
        format: z.enum(["markdown", "json"]).optional(),
      },
    },
    wrap(async ({ file, node_ids, depth, format }: any) => {
      const r = await ops.nodes(file, node_ids, depth ?? 4);
      if (format === "json") return { fileKey: r.fileKey, fileName: r.fileName, nodes: r.nodes.map((n) => n.summary ?? n) };
      return r.nodes.map((n) => (n.summary ? outlineMd(n.summary).join("\n") : `- ${n.id}: ${n.error}`)).join("\n\n");
    }),
  );

  server.registerTool(
    "figma_render",
    {
      title: "Renderizar nodos",
      description:
        "Exporta nodos a PNG/JPG/SVG/PDF. Con change_id los guarda en changes/<id>/figma/renders/ (modifica ficheros del cambio); sin él, en la caché .atalaya/figma/renders/.",
      inputSchema: {
        file,
        node_ids: nodeIds,
        format: z.enum(["png", "jpg", "svg", "pdf"]).optional(),
        scale: z.number().min(0.01).max(4).optional().describe("Escala para png/jpg (por defecto 2)"),
        change_id: changeId.optional(),
      },
    },
    wrap(async ({ file, node_ids, format, scale, change_id }: any) => ops.render(file, node_ids, format ?? "png", scale ?? 2, change_id)),
  );

  server.registerTool(
    "figma_dump_to_change",
    {
      title: "Volcar al cambio",
      description:
        "Vuelca frames de Figma a changes/<id>/figma/: un .md por frame (estructura, componentes, colores, tipografías, textos), JSON resumido, render PNG y README.md índice. Sin nodos, vuelca los frames de primer nivel (máx. 20). Modifica ficheros del cambio.",
      inputSchema: {
        change_id: changeId,
        file,
        node_ids: nodeIds,
        renders: z.boolean().optional().describe("Incluir PNG (por defecto true)"),
        depth: z.number().int().min(1).max(12).optional().describe("Profundidad (por defecto 6)"),
      },
    },
    wrap(async ({ change_id, file, node_ids, renders, depth }: any) =>
      ops.dumpToChange(change_id, file, node_ids, { renders: renders ?? true, depth: depth ?? 6 }),
    ),
  );

  server.registerTool(
    "figma_tokens",
    {
      title: "Tokens de diseño",
      description:
        "Extrae los tokens del archivo (Variables API; si el plan no la permite, desde los estilos publicados) en json, css o tailwind. Con change_id escribe changes/<id>/figma/tokens.<ext> (modifica ficheros del cambio).",
      inputSchema: { file, format: z.enum(["json", "css", "tailwind"]).optional(), change_id: changeId.optional() },
    },
    wrap(async ({ file, format, change_id }: any) => {
      const fmt = format ?? "json";
      const r = await ops.tokens(file);
      const out = ops.formatTokens(r, fmt);
      const head = `Fuente: ${r.source} · ${r.tokens.length} tokens · modos: ${r.modes.join(", ") || "-"}${r.note ? `\nNota: ${r.note}` : ""}`;
      if (change_id) {
        const dir = ops.changeDir(change_id);
        await fs.mkdir(dir, { recursive: true });
        const ext = fmt === "tailwind" ? "tailwind.js" : fmt;
        await fs.writeFile(path.join(dir, `tokens.${ext}`), out, "utf8");
        return `${head}\nEscrito en changes/${change_id}/figma/tokens.${ext}`;
      }
      return `${head}\n\n${out}`;
    }),
  );

  server.registerTool(
    "figma_components",
    {
      title: "Componentes",
      description:
        "Inventario de componentes y sets de variantes (propiedades y opciones). Usa la librería publicada y, si no hay, los componentes locales. Con change_id escribe changes/<id>/figma/components.md (modifica ficheros del cambio).",
      inputSchema: { file, change_id: changeId.optional() },
    },
    wrap(async ({ file, change_id }: any) => {
      const r = await ops.components(file);
      const md = ops.componentsMd(r);
      if (change_id) {
        const dir = ops.changeDir(change_id);
        await fs.mkdir(dir, { recursive: true });
        await fs.writeFile(path.join(dir, "components.md"), md, "utf8");
        return `${r.componentSets.length} sets y ${r.components.length} componentes sueltos → changes/${change_id}/figma/components.md`;
      }
      return md;
    }),
  );

  server.registerTool(
    "figma_drift",
    {
      title: "Deriva diseño ↔ código",
      description:
        "Compara componentes y tokens de Figma con una carpeta de código dentro de Atalaya (p.ej. projects/<asset>-frontend/src o su worktree): componentes que faltan en cada lado, tokens sin CSS var y colores hex hardcodeados que no son tokens (solo lectura).",
      inputSchema: { file, code_dir: z.string().describe("Carpeta relativa a la raíz de Atalaya") },
    },
    wrap(async ({ file, code_dir }: any) => ops.drift(file, code_dir)),
  );

  server.registerTool(
    "figma_comments",
    {
      title: "Comentarios",
      description: "Comentarios del archivo (autor, fecha, nodo y mensaje); por defecto solo los no resueltos (solo lectura).",
      inputSchema: { file, include_resolved: z.boolean().optional() },
    },
    wrap(async ({ file, include_resolved }: any) => ops.comments(file, !!include_resolved)),
  );

  server.registerTool(
    "figma_versions",
    {
      title: "Versiones",
      description: "Historial de versiones del archivo (fecha, etiqueta, descripción y autor) (solo lectura).",
      inputSchema: { file, limit: z.number().int().min(1).max(100).optional() },
    },
    wrap(async ({ file, limit }: any) => ops.versions(file, limit ?? 20)),
  );

  server.registerTool(
    "figma_links",
    {
      title: "Archivos enlazados",
      description:
        "Lista, añade o quita archivos de Figma enlazados a un activo de Atalaya (personal, .atalaya/figma/links.json). Los muestra la pantalla Figma. add/remove modifican solo ese fichero local.",
      inputSchema: {
        action: z.enum(["list", "add", "remove"]),
        file: file.optional(),
        asset: z.string().optional().describe("Activo de Atalaya al que pertenece el diseño"),
      },
    },
    wrap(async ({ action, file, asset }: any) => {
      if (action === "list") return ops.listLinks();
      if (!file) throw new Error("Falta file");
      return action === "add" ? ops.addLink(file, asset) : ops.removeLink(file);
    }),
  );

  server.registerTool(
    "figma_watch",
    {
      title: "Vigilar cambios de diseño",
      description:
        "Vigila archivos por sondeo (funciona en cualquier plan, sin endpoint público): add/remove/list y check, que detecta versiones nuevas y, si el archivo está ligado a un cambio, lo anota en changes/<id>/figma/design-changes.md. Prográmalo con una automatización. Modifica .atalaya/figma/watch.json.",
      inputSchema: {
        action: z.enum(["list", "add", "remove", "check"]),
        file: file.optional(),
        change_id: changeId.optional(),
      },
    },
    wrap(async ({ action, file, change_id }: any) => {
      if (action === "list") return ops.listWatches();
      if (action === "check") return ops.checkWatches();
      if (!file) throw new Error("Falta file");
      return action === "add" ? ops.addWatch(file, change_id) : ops.removeWatch(file, change_id);
    }),
  );

  server.registerTool(
    "figma_webhooks",
    {
      title: "Webhooks de Figma",
      description:
        "Gestiona webhooks de Figma (API v2: FILE_VERSION_UPDATE, FILE_COMMENT, FILE_UPDATE, LIBRARY_PUBLISH…). list es lectura; create y delete MODIFICAN Figma y exigen confirm=true tras la confirmación explícita del usuario. Requieren un plan con webhooks y un endpoint https público; si no, usa figma_watch.",
      inputSchema: {
        action: z.enum(["list", "create", "delete"]),
        file: file.optional(),
        team_id: z.string().optional(),
        event_type: z.enum(["FILE_VERSION_UPDATE", "FILE_COMMENT", "FILE_UPDATE", "FILE_DELETE", "LIBRARY_PUBLISH", "DEV_MODE_STATUS_UPDATE"]).optional(),
        endpoint: z.string().optional().describe("URL https pública que recibirá los eventos"),
        passcode: z.string().optional().describe("Código que Figma devuelve en cada evento para verificarlo (no se muestra)"),
        webhook_id: z.string().optional(),
        confirm: z.boolean().optional().describe("true solo tras confirmación explícita del usuario"),
      },
    },
    wrap(async (a: any) => {
      if (a.action === "list") return ops.webhooksList({ teamId: a.team_id, file: a.file });
      if (a.action === "create") {
        if (!a.event_type || !a.endpoint || !a.passcode) throw new Error("create requiere event_type, endpoint y passcode");
        if (!a.confirm)
          return `Previsualización (sin cambios): crear webhook ${a.event_type} → ${a.endpoint} en ${a.file ? "archivo " + parseFigmaRef(a.file).fileKey : "equipo " + a.team_id}. Pide confirmación al usuario y repite con confirm=true.`;
        return ops.webhookCreate({ eventType: a.event_type, endpoint: a.endpoint, passcode: a.passcode, file: a.file, teamId: a.team_id });
      }
      if (!a.webhook_id) throw new Error("delete requiere webhook_id");
      if (!a.confirm) return `Previsualización (sin cambios): borrar webhook ${a.webhook_id}. Pide confirmación al usuario y repite con confirm=true.`;
      return ops.webhookDelete(a.webhook_id);
    }),
  );

  await server.connect(new StdioServerTransport());
  console.error("figma MCP listo (stdio)");
}
