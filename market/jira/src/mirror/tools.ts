// Tools MCP del espejo Markdown (jira_mirror_*).
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { formatPlan, type Mirror, type TreeNode } from "./sync.js";

type ToolResult = { content: Array<{ type: "text"; text: string }>; isError?: boolean };

const text = (t: string, isError = false): ToolResult => ({ content: [{ type: "text", text: t }], ...(isError ? { isError } : {}) });

async function guard(fn: () => Promise<ToolResult>): Promise<ToolResult> {
  try {
    return await fn();
  } catch (error) {
    return text(`Error: ${(error as Error).message}`, true);
  }
}

function renderTree(nodes: TreeNode[], depth = 0, out: string[] = []): string[] {
  for (const n of nodes) {
    const flags = `${n.dirty ? " ✎pendiente" : ""}${n.conflict ? " ⚠conflicto" : ""}`;
    out.push(`${"  ".repeat(depth)}${n.type === "dir" ? "📁 " + n.name + "/" : "📄 " + n.path}${flags}`);
    if (n.children) renderTree(n.children, depth + 1, out);
  }
  return out;
}

export function registerMirrorTools(server: McpServer, mirror: Mirror): void {
  const project = z.string().optional().describe("Clave de proyecto de Jira (p.ej. CORE; usa jira_list_projects si no la sabes)");
  const needProject = (p?: string): string => {
    const v = (p || "").trim().toUpperCase();
    if (!v) throw new Error("Indica el proyecto (clave de Jira). Usa jira_list_projects para ver los disponibles.");
    return v;
  };

  server.registerTool(
    "jira_mirror_pull",
    {
      title: "Bajar Jira al espejo Markdown",
      description:
        "Baja a la carpeta local del espejo (Markdown) las issues de UN proyecto (obligatorio salvo que indiques key), " +
        "opcionalmente solo las de un tablero (board) de ese proyecto, o una épica (con sus historias) o una historia " +
        "(con sus subtareas). Nunca baja todos los proyectos a la vez. No sobrescribe ficheros con cambios locales sin subir: " +
        "si además cambiaron en Jira, los marca en conflicto. Solo lee de Jira (escribe en disco local).",
      inputSchema: {
        project,
        board: z.number().int().positive().optional().describe("Id del tablero (jira_list_boards) para bajar solo sus historias/épicas/tareas"),
        key: z.string().optional().describe("Clave de épica, historia o tarea (opcional)"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    },
    async (args) =>
      guard(async () => {
        const r = await mirror.pull({ project: args.key ? undefined : needProject(args.project), key: args.key, board: args.key ? undefined : args.board });
        return text(
          [
            `Espejo ${r.project}${r.board ? ` (tablero ${r.board})` : ""} (${mirror.root}): ${r.total} fichero(s) de épica/historia procesados.`,
            `- Escritos: ${r.written.length}${r.written.length ? ` (${r.written.slice(0, 30).join(", ")}${r.written.length > 30 ? "…" : ""})` : ""}`,
            `- Sin cambios: ${r.unchanged}`,
            `- No sobrescritos por cambios locales: ${r.skippedDirty.length}${r.skippedDirty.length ? ` (${r.skippedDirty.join(", ")})` : ""}`,
            `- En conflicto: ${r.conflicts.length}${r.conflicts.length ? ` (${r.conflicts.join(", ")})` : ""}`,
          ].join("\n")
        );
      })
  );

  server.registerTool(
    "jira_mirror_tree",
    {
      title: "Árbol del espejo Markdown",
      description: "Lista el árbol del espejo local (épicas, carpetas con historias) con marcas de cambios pendientes y conflictos. Solo lectura.",
      inputSchema: { project },
      annotations: { readOnlyHint: true },
    },
    async (args) =>
      guard(async () => {
        const p = needProject(args.project);
        const lines = renderTree(await mirror.tree(p));
        return text(lines.length ? `Espejo ${p}:\n${lines.join("\n")}` : `El espejo de ${p} está vacío: usa jira_mirror_pull.`);
      })
  );

  server.registerTool(
    "jira_mirror_read",
    {
      title: "Leer fichero del espejo",
      description: "Lee el Markdown local de una épica o historia del espejo, por ruta relativa o por clave de issue. Solo lectura.",
      inputSchema: {
        path: z.string().optional().describe("Ruta relativa al espejo, p.ej. CORE/CORE-100 Título.md"),
        key: z.string().optional().describe("Clave de issue (épica, historia o subtarea)"),
      },
      annotations: { readOnlyHint: true },
    },
    async (args) =>
      guard(async () => {
        let rel = args.path;
        if (!rel && args.key) rel = (await mirror.locate(args.key))?.file;
        if (!rel) return text("Indica path o una key que esté en el espejo (baja antes con jira_mirror_pull).", true);
        const f = await mirror.read(rel);
        return text(`<!-- ${f.path}${f.dirty ? " · cambios pendientes de subir" : ""}${f.conflict ? " · CONFLICTO" : ""} -->\n${f.text}`);
      })
  );

  server.registerTool(
    "jira_mirror_push_preview",
    {
      title: "Previsualizar subida del espejo",
      description:
        "Calcula, sin escribir en Jira, qué cambios campo a campo se subirían desde el espejo (ficheros indicados o todos los modificados del proyecto), " +
        "con conflictos y avisos (solo actualiza las marcas de conflicto en el .sync.json local). " +
        "Devuelve un planId válido 10 minutos para jira_mirror_push_apply. Enseña el plan al usuario.",
      inputSchema: {
        project,
        paths: z.array(z.string()).optional().describe("Rutas relativas de ficheros a subir (por defecto, todos los modificados)"),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) =>
      guard(async () => {
        const plan = await mirror.preview({ paths: args.paths, project: args.paths?.length ? args.project?.toUpperCase() : needProject(args.project) });
        if (plan.ops.length === 0) return text(`No hay cambios que subir.${plan.warnings.length ? "\n" + formatPlan(plan) : ""}`);
        return text(formatPlan(plan) + `\n\nPara aplicarlo (modifica Jira) pide confirmación explícita al usuario y llama a jira_mirror_push_apply con planId=${plan.planId}.`);
      })
  );

  server.registerTool(
    "jira_mirror_push_apply",
    {
      title: "Aplicar subida del espejo (modifica Jira)",
      description:
        "Aplica en Jira un plan generado por jira_mirror_push_preview (actualiza campos y crea subtareas «### NUEVA:»). Modifica Jira: " +
        "úsalo SOLO tras enseñar el plan y recibir confirmación explícita del usuario. Los issues en conflicto no se suben.",
      inputSchema: { planId: z.string().describe("planId devuelto por jira_mirror_push_preview (caduca a los 10 min)") },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args) =>
      guard(async () => {
        const r = await mirror.apply(args.planId);
        const lines = [
          `Aplicados: ${r.applied.length}${r.applied.map((a) => `\n  - ${a.key}: ${a.fields.join(", ")}`).join("")}`,
          `Creadas: ${r.created.length}${r.created.map((c) => `\n  - ${c.key} «${c.summary}» (en ${c.parent})`).join("")}`,
          `Omitidos: ${r.skipped.length}${r.skipped.map((s) => `\n  - ${s.key}: ${s.reason}`).join("")}`,
          `Errores: ${r.errors.length}${r.errors.map((e) => `\n  - ${e.key}: ${e.error}`).join("")}`,
        ];
        return text(lines.join("\n"), r.errors.length > 0 && r.applied.length + r.created.length === 0);
      })
  );
}
