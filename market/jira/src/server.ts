import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { loadConfig } from "./config.js";
import { displayName, JiraClient } from "./jira-client.js";
import { createSessionManager } from "./session.js";
import { registerMirrorTools } from "./mirror/tools.js";
import { createMirror, atalayaRoot } from "./mirror/index.js";
import { registerDocTools } from "./doc-tools.js";
import { registerGestionTools } from "./gestion-tools.js";
import { registerTrabajoTools } from "./trabajo.js";
import { childrenMarkdown, epicChildren } from "./gestion.js";

// ─── Resolve token: CLI arg > env var ───────────────────────────────────────

const tokenArg = process.argv.find((a) => a.startsWith("--token="));
const tokenOverride = tokenArg ? tokenArg.slice("--token=".length) : undefined;

const config = loadConfig(tokenOverride);

const jira = new JiraClient(config);

// ─── On-demand login ────────────────────────────────────────────────────────

const session = createSessionManager(jira, config.sessionToken);
const handleSessionExpired = session.handleSessionExpired;

jira.setSessionExpiredHandler(handleSessionExpired);

// ─── MCP Server ─────────────────────────────────────────────────────────────

const server = new McpServer(
  {
    name: "atalaya-jira",
    version: "2.26.0",
  },
  {
    capabilities: {
      tools: {},
    },
    instructions: `Este servidor MCP permite interactuar con Jira (${config.jiraBaseUrl || "URL sin configurar: configúrala en Plugins → Jira"}).

Puedes usar lenguaje natural para:
- "Muéstrame los issues del board 42" -> usa jira_board_issues
- "Dame el detalle del issue PROJ-123" -> usa jira_issue_detail
- "Quiero ver los issues de las épicas PROJ-10 y PROJ-20" -> usa jira_board_issues con epicKeys
- "Lista los boards disponibles" -> usa jira_list_boards
- "Busca issues con JQL: assignee = currentUser()" -> usa jira_search
- "Dame las subtareas de PROJ-123" -> usa jira_subtasks
- "Muéstrame los comentarios de PROJ-123" -> usa jira_comments
- "Qué archivos adjuntos tiene PROJ-123?" -> usa jira_attachments
- "Crea una Story en PROJ con esta especificación" -> usa jira_create_issue (pide confirmación antes de crear)
- "A qué estados puede pasar PROJ-123?" -> usa jira_list_transitions
- "Pasa PROJ-123 a En proceso" -> usa jira_transition_issue
- "Añade un comentario a PROJ-123 con este análisis" -> usa jira_add_comment
- "Actualiza la descripción de PROJ-123 con esta spec" -> usa jira_update_issue
- "Asigna PROJ-123 a Lorena" -> usa jira_search_users primero, luego jira_assign_issue
- "Busca el usuario Carlos" -> usa jira_search_users

- "Conéctame a Jira" -> usa jira_login
- "Baja el backlog de CORE a Markdown" -> usa jira_mirror_pull; "qué hay en el espejo" -> jira_mirror_tree / jira_mirror_read
- "Sube los cambios del espejo" -> jira_mirror_push_preview, enséñalo y SOLO con confirmación jira_mirror_push_apply
- "Crea un cambio de Atalaya para PROJ-123" -> jira_create_atalaya_change (escribe solo en changes/<id>/); "qué cambios tiene PROJ-123" -> jira_linked_changes
- Prioridad/etiquetas/SP/componentes/fix versions -> jira_edit_fields; sprints -> jira_board_sprints + jira_move_to_sprint; orden -> jira_rank_issues
- Filtros favoritos -> jira_favourite_filters; enlaces -> jira_issue_links / jira_link_issues / jira_delete_issue_link; adjuntar -> jira_add_attachment
- "Qué ha cambiado desde ayer" -> jira_recent_changes
Toda tool marcada «modifica Jira» exige confirmación explícita del usuario antes de llamarla.

Si una herramienta indica que hay que iniciar sesión, díselo al usuario y espera a que confirme antes de reintentar.

Los issues se filtran por defecto excluyendo los estados "Done" e "In Review".`,
  }
);

// ─── Tool: Login ────────────────────────────────────────────────────────────

server.registerTool(
  "jira_login",
  {
    title: "Iniciar sesión en Jira",
    description:
      "Comprueba la sesión de Jira y, si no es válida, abre el navegador para iniciar sesión con SSO. " +
      "El resto de herramientas lo hacen solas cuando la sesión caduca. " +
      'Ejemplos: "Conéctame a Jira", "Inicia sesión en Jira".',
    inputSchema: {},
  },
  async () => {
    try {
      const text = (await jira.isSessionValid())
        ? "La sesión de Jira es válida."
        : await handleSessionExpired();

      return {
        content: [{ type: "text" as const, text }],
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Error al comprobar la sesión de Jira: ${(error as Error).message}`,
          },
        ],
        isError: true,
      };
    }
  }
);

// ─── Tool: List Projects ────────────────────────────────────────────────────

server.registerTool(
  "jira_list_projects",
  {
    title: "Listar proyectos de Jira",
    description:
      "Lista los proyectos de Jira que ve el usuario (clave y nombre, ordenados por nombre). " +
      "Opcionalmente filtra por texto en la clave o el nombre. Solo lectura.",
    inputSchema: {
      query: z.string().optional().describe("Texto a buscar en la clave o el nombre del proyecto (opcional)"),
    },
    annotations: { readOnlyHint: true },
  },
  async (args) => {
    try {
      const projects = await jira.getProjects(args.query || undefined);
      if (projects.length === 0) {
        return { content: [{ type: "text" as const, text: args.query ? `No hay proyectos que coincidan con "${args.query}".` : "No se encontraron proyectos." }] };
      }
      const list = projects.map((p) => `- **${p.key}** — ${p.name}`).join("\n");
      return { content: [{ type: "text" as const, text: `## Proyectos (${projects.length})\n\n${list}` }] };
    } catch (error) {
      return { content: [{ type: "text" as const, text: `Error al listar proyectos: ${(error as Error).message}` }], isError: true };
    }
  }
);

// ─── Tool: List Boards ──────────────────────────────────────────────────────

server.registerTool(
  "jira_list_boards",
  {
    title: "Listar Boards de Jira",
    description:
      "Lista los boards (tableros) disponibles en Jira. " +
      "Opcionalmente filtra por nombre y/o por proyecto. " +
      'Ejemplo: "Lista los boards" o "Busca el board de mi equipo".',
    inputSchema: {
      name: z
        .string()
        .optional()
        .describe(
          "Nombre o parte del nombre del board para filtrar (opcional)"
        ),
      project: z.string().optional().describe("Clave o id del proyecto para filtrar (opcional)"),
    },
  },
  async (args) => {
    try {
      const boards = await jira.getBoards(args.name, args.project?.trim() || undefined);

      if (boards.length === 0) {
        return {
          content: [
            {
              type: "text" as const,
              text: args.name
                ? `No se encontraron boards con nombre "${args.name}".`
                : "No se encontraron boards.",
            },
          ],
        };
      }

      const list = boards
        .map((b) => `- **${b.name}** (ID: ${b.id}, Tipo: ${b.type})`)
        .join("\n");

      return {
        content: [
          {
            type: "text" as const,
            text: `## Boards encontrados (${boards.length})\n\n${list}`,
          },
        ],
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Error al obtener boards: ${(error as Error).message}`,
          },
        ],
        isError: true,
      };
    }
  }
);

// ─── Tool: Board Issues ─────────────────────────────────────────────────────

server.registerTool(
  "jira_board_issues",
  {
    title: "Issues del Board",
    description:
      "Obtiene los issues de un board de Jira, excluyendo por defecto los estados 'Done' e 'In Review'. " +
      "Permite filtrar por épicas específicas. " +
      'Ejemplos: "Muéstrame los issues del board 42", "Issues del board 10 de la épica PROJ-5".',
    inputSchema: {
      boardId: z.number().describe("ID numérico del board de Jira"),
      excludeStatuses: z
        .array(z.string())
        .optional()
        .describe(
          'Estados a excluir. Por defecto: ["Done", "In Review"]. Pasar array vacío para ver todos.'
        ),
      epicKeys: z
        .array(z.string())
        .optional()
        .describe(
          'Claves de épicas para filtrar (ej: ["PROJ-10", "PROJ-20"]). Si no se indica, muestra todas.'
        ),
      maxResults: z
        .number()
        .optional()
        .describe("Número máximo de resultados (por defecto 100)"),
    },
  },
  async (args) => {
    try {
      const issues = await jira.getBoardIssues(args.boardId, {
        excludeStatuses: args.excludeStatuses,
        epicKeys: args.epicKeys,
        maxResults: args.maxResults,
      });

      if (issues.length === 0) {
        return {
          content: [
            {
              type: "text" as const,
              text: "No se encontraron issues con los filtros especificados.",
            },
          ],
        };
      }

      const header = `## Issues del Board ${args.boardId} (${issues.length} resultados)\n`;
      const filters: string[] = [];
      if (args.excludeStatuses) {
        filters.push(
          `Excluyendo estados: ${args.excludeStatuses.join(", ")}`
        );
      } else {
        filters.push("Excluyendo estados: Done, In Review");
      }
      if (args.epicKeys) {
        filters.push(`Épicas: ${args.epicKeys.join(", ")}`);
      }

      const filterInfo =
        filters.length > 0 ? `_Filtros: ${filters.join(" | ")}_\n\n` : "";
      const list = issues.map((i) => jira.formatIssueSummary(i)).join("\n");

      return {
        content: [
          {
            type: "text" as const,
            text: header + filterInfo + list,
          },
        ],
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Error al obtener issues del board: ${(error as Error).message}`,
          },
        ],
        isError: true,
      };
    }
  }
);

// ─── Tool: Issue Detail ─────────────────────────────────────────────────────

server.registerTool(
  "jira_issue_detail",
  {
    title: "Detalle de Issue",
    description:
      "Obtiene la información completa de un issue de Jira: descripción, prioridad, " +
      "estado, adjuntos, comentarios y subtareas. " +
      'Ejemplos: "Dame el detalle del issue PROJ-123", "Información completa de PROJ-456".',
    inputSchema: {
      issueKey: z
        .string()
        .describe("Clave del issue (ej: PROJ-123)"),
      includeSubtaskDetails: z
        .boolean()
        .optional()
        .describe(
          "Si es true, obtiene el detalle completo de cada subtarea (más lento). Por defecto false."
        ),
    },
  },
  async (args) => {
    try {
      const issue = await jira.getIssue(args.issueKey);
      let output = jira.formatIssue(issue);
      const children = await epicChildren(jira, issue); // nunca lanza
      if (children) output += "\n" + childrenMarkdown(children).join("\n");

      // Detailed subtasks
      if (args.includeSubtaskDetails && issue.fields.subtasks && issue.fields.subtasks.length > 0) {
        const subtasks = await jira.getSubtasks(args.issueKey);
        output += "\n\n---\n\n## Detalle de Subtareas\n";
        for (const sub of subtasks) {
          output += "\n" + jira.formatIssue(sub) + "\n---\n";
        }
      }

      return {
        content: [{ type: "text" as const, text: output }],
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Error al obtener issue ${args.issueKey}: ${(error as Error).message}`,
          },
        ],
        isError: true,
      };
    }
  }
);

// ─── Tool: Subtasks ─────────────────────────────────────────────────────────

server.registerTool(
  "jira_subtasks",
  {
    title: "Subtareas de un Issue",
    description:
      "Obtiene las subtareas de un issue con su detalle completo. " +
      'Ejemplos: "Subtareas de PROJ-123", "Muéstrame las subtareas del issue PROJ-456".',
    inputSchema: {
      issueKey: z
        .string()
        .describe("Clave del issue padre (ej: PROJ-123)"),
    },
  },
  async (args) => {
    try {
      const subtasks = await jira.getSubtasks(args.issueKey);

      if (subtasks.length === 0) {
        return {
          content: [
            {
              type: "text" as const,
              text: `El issue ${args.issueKey} no tiene subtareas.`,
            },
          ],
        };
      }

      let output = `## Subtareas de ${args.issueKey} (${subtasks.length})\n\n`;
      for (const sub of subtasks) {
        output += jira.formatIssue(sub) + "\n\n---\n\n";
      }

      return {
        content: [{ type: "text" as const, text: output }],
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Error al obtener subtareas de ${args.issueKey}: ${(error as Error).message}`,
          },
        ],
        isError: true,
      };
    }
  }
);

// ─── Tool: Comments ─────────────────────────────────────────────────────────

server.registerTool(
  "jira_comments",
  {
    title: "Comentarios de un Issue",
    description:
      "Obtiene todos los comentarios de un issue de Jira. " +
      'Ejemplos: "Comentarios de PROJ-123", "Muéstrame los comentarios del issue PROJ-456".',
    inputSchema: {
      issueKey: z
        .string()
        .describe("Clave del issue (ej: PROJ-123)"),
    },
  },
  async (args) => {
    try {
      const comments = await jira.getIssueComments(args.issueKey);

      if (comments.length === 0) {
        return {
          content: [
            {
              type: "text" as const,
              text: `El issue ${args.issueKey} no tiene comentarios.`,
            },
          ],
        };
      }

      let output = `## Comentarios de ${args.issueKey} (${comments.length})\n\n`;
      for (const c of comments) {
        output += `### ${displayName(c.author)} - ${c.created}\n`;
        output += c.body + "\n\n---\n\n";
      }

      return {
        content: [{ type: "text" as const, text: output }],
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Error al obtener comentarios de ${args.issueKey}: ${(error as Error).message}`,
          },
        ],
        isError: true,
      };
    }
  }
);

// ─── Tool: Attachments ──────────────────────────────────────────────────────

server.registerTool(
  "jira_attachments",
  {
    title: "Adjuntos de un Issue",
    description:
      "Obtiene la lista de archivos adjuntos de un issue de Jira. " +
      'Ejemplos: "Adjuntos de PROJ-123", "Qué archivos tiene PROJ-456?".',
    inputSchema: {
      issueKey: z
        .string()
        .describe("Clave del issue (ej: PROJ-123)"),
    },
  },
  async (args) => {
    try {
      const attachments = await jira.getIssueAttachments(args.issueKey);

      if (attachments.length === 0) {
        return {
          content: [
            {
              type: "text" as const,
              text: `El issue ${args.issueKey} no tiene archivos adjuntos.`,
            },
          ],
        };
      }

      let output = `## Adjuntos de ${args.issueKey} (${attachments.length})\n\n`;
      for (const att of attachments) {
        output += `- **${att.filename}**\n`;
        output += `  - ID: ${att.id}\n`;
        output += `  - Tipo: ${att.mimeType}\n`;
        output += `  - Tamaño: ${(att.size / 1024).toFixed(1)} KB\n`;
        output += `  - Autor: ${displayName(att.author)}\n`;
        output += `  - Fecha: ${att.created}\n`;
        output += `  - URL: ${att.content}\n\n`;
      }

      return {
        content: [{ type: "text" as const, text: output }],
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Error al obtener adjuntos de ${args.issueKey}: ${(error as Error).message}`,
          },
        ],
        isError: true,
      };
    }
  }
);

// ─── Tool: Download attachment contents ─────────────────────────────────────

server.registerTool(
  "jira_attachment_contents",
  {
    title: "Contenido de adjuntos de un Issue",
    description:
      "Descarga a disco los archivos adjuntos de un issue de Jira y devuelve la ruta de cada uno. " +
      "Por defecto descarga todos; usa attachmentIds para elegir (los IDs salen en jira_attachments). " +
      "Los archivos de texto pequeños también se devuelven en la respuesta. " +
      'Ejemplos: "Descarga adjuntos de PROJ-123", "Trae el contenido de los documentos de PROJ-456".',
    inputSchema: {
      issueKey: z
        .string()
        .describe("Clave del issue (ej: PROJ-123)"),
      attachmentIds: z
        .array(z.string())
        .optional()
        .describe("IDs de los adjuntos a descargar (opcional, por defecto todos)"),
      outputDir: z
        .string()
        .optional()
        .describe(
          "Carpeta de destino (opcional), p.ej. changes/<id>/jira/adjuntos para volcarlos a un cambio. Por defecto: <raíz de Atalaya>/.atalaya/jira/_adjuntos/<ISSUE>/"
        ),
      maxSizeMB: z
        .number()
        .optional()
        .describe("Tamaño máximo por archivo en MB (por defecto 20)")
    },
  },
  async (args) => {
    try {
      const result = await jira.getIssueAttachmentContents(args.issueKey, {
        maxSizeMB: args.maxSizeMB,
        attachmentIds: args.attachmentIds,
        outputDir: args.outputDir,
      });

      const summary = {
        issueKey: args.issueKey,
        total: result.total,
        outputDir: result.outputDir,
        downloaded: result.downloaded.map((d) => ({
          id: d.id,
          filename: d.filename,
          contentType: d.contentType,
          size: d.downloadedSize,
          savedPath: d.savedPath,
        })),
        failed: result.failed.map((f) => ({
          id: f.id,
          filename: f.filename,
          error: f.error || "Error desconocido",
        })),
      };

      const content: Array<
        | { type: "text"; text: string }
        | {
            type: "resource";
            resource: {
              uri: string;
              mimeType?: string;
              text: string;
            };
          }
      > = [];

      content.push({
        type: "text",
        text: JSON.stringify(summary, null, 2),
      });

      for (const att of result.downloaded) {
        const safeName = encodeURIComponent(att.filename);
        const uri = `attachment:///${args.issueKey}/${safeName}`;

        if (att.textContent !== undefined) {
          content.push({
            type: "resource",
            resource: {
              uri,
              mimeType: att.contentType || att.mimeType,
              text: att.textContent,
            },
          });
        }
      }

      return {
        content,
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Error al descargar adjuntos de ${args.issueKey}: ${(error as Error).message}`,
          },
        ],
        isError: true,
      };
    }
  }
);

// ─── Tool: Search (JQL) ────────────────────────────────────────────────────

server.registerTool(
  "jira_search",
  {
    title: "Buscar Issues (JQL)",
    description:
      "Busca issues en Jira usando JQL (Jira Query Language). " +
      "Útil para búsquedas avanzadas. " +
      'Ejemplos: "Busca issues asignados a mí", "Issues del proyecto PROJ creados esta semana".',
    inputSchema: {
      jql: z
        .string()
        .describe(
          'Consulta JQL. Ej: "project = PROJ AND status != Done ORDER BY priority DESC"'
        ),
      maxResults: z
        .number()
        .optional()
        .describe("Máximo de resultados (por defecto 50)"),
    },
  },
  async (args) => {
    try {
      const issues = await jira.searchIssues(
        args.jql,
        args.maxResults
      );

      if (issues.length === 0) {
        return {
          content: [
            {
              type: "text" as const,
              text: `No se encontraron issues para la consulta: ${args.jql}`,
            },
          ],
        };
      }

      let output = `## Resultados de búsqueda (${issues.length})\n`;
      output += `_JQL: ${args.jql}_\n\n`;
      output += issues.map((i) => jira.formatIssueSummary(i)).join("\n");

      return {
        content: [{ type: "text" as const, text: output }],
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Error en búsqueda JQL: ${(error as Error).message}`,
          },
        ],
        isError: true,
      };
    }
  }
);

// ─── Tool: Get Issue Context for Implementation ─────────────────────────────

server.registerTool(
  "jira_issue_context",
  {
    title: "Contexto completo para implementar un Issue",
    description:
      "Obtiene TODO el contexto necesario para implementar un issue: " +
      "descripción completa, criterios de aceptación, comentarios, adjuntos, " +
      "subtareas con su detalle, y relación con la épica padre. " +
      "Ideal para cuando un desarrollador necesita implementar un issue. " +
      'Ejemplos: "Dame el contexto para implementar PROJ-123", "Necesito toda la info de PROJ-456 para desarrollarlo".',
    inputSchema: {
      issueKey: z
        .string()
        .describe("Clave del issue a implementar (ej: PROJ-123)"),
    },
  },
  async (args) => {
    try {
      const issue = await jira.getIssue(args.issueKey);
      const sections: string[] = [];

      // Header
      sections.push(`# Contexto de implementación: ${args.issueKey}`);
      sections.push("");

      // Basic info
      sections.push("## Información General");
      sections.push(`- **Título:** ${issue.fields.summary}`);
      sections.push(`- **Tipo:** ${issue.fields.issuetype.name}`);
      sections.push(`- **Estado:** ${issue.fields.status.name}`);
      sections.push(`- **Prioridad:** ${issue.fields.priority?.name || "Sin definir"}`);
      sections.push(`- **Asignado a:** ${issue.fields.assignee?.displayName || "Sin asignar"}`);
      sections.push(`- **Reporter:** ${issue.fields.reporter?.displayName || "Desconocido"}`);
      if (issue.fields.labels.length > 0) {
        sections.push(`- **Labels:** ${issue.fields.labels.join(", ")}`);
      }

      // Parent / Epic
      if (issue.fields.parent) {
        sections.push("");
        sections.push("## Épica / Issue Padre");
        sections.push(
          `- **${issue.fields.parent.key}**: ${issue.fields.parent.fields.summary} (${issue.fields.parent.fields.issuetype.name})`
        );

        // Try to get parent description for more context
        try {
          const parentIssue = await jira.getIssue(issue.fields.parent.key);
          if (parentIssue.fields.description) {
            sections.push("\n### Descripción del padre:");
            sections.push(jira.adfToText(parentIssue.fields.description));
          }
        } catch {
          // Parent detail not critical
        }
      }

      // Description
      sections.push("");
      sections.push("## Descripción");
      if (issue.fields.description) {
        sections.push(jira.adfToText(issue.fields.description));
      } else {
        sections.push("_Sin descripción_");
      }

      // Functional custom fields (acceptance criteria, functional description...)
      for (const field of jira.getFunctionalFields(issue)) {
        sections.push("");
        sections.push(`## ${field.name}`);
        sections.push(field.text);
      }

      // Subtasks with full detail
      if (issue.fields.subtasks && issue.fields.subtasks.length > 0) {
        sections.push("");
        sections.push(`## Subtareas (${issue.fields.subtasks.length})`);

        const subtaskDetails = await jira.getSubtasks(args.issueKey);
        for (const sub of subtaskDetails) {
          sections.push("");
          sections.push(`### ${sub.key}: ${sub.fields.summary}`);
          sections.push(`- Estado: ${sub.fields.status.name}`);
          sections.push(`- Prioridad: ${sub.fields.priority?.name || "-"}`);
          sections.push(
            `- Asignado: ${sub.fields.assignee?.displayName || "Sin asignar"}`
          );
          if (sub.fields.description) {
            sections.push("\n**Descripción:**");
            sections.push(jira.adfToText(sub.fields.description));
          }
          // Subtask comments
          if (
            sub.fields.comment &&
            sub.fields.comment.comments.length > 0
          ) {
            sections.push("\n**Comentarios:**");
            for (const c of sub.fields.comment.comments) {
              const body =
                typeof c.body === "string"
                  ? c.body
                  : jira.adfToText(c.body);
              sections.push(`> **${displayName(c.author)}** (${c.created}): ${body}`);
            }
          }
        }
      }

      // Attachments
      if (issue.fields.attachment && issue.fields.attachment.length > 0) {
        sections.push("");
        sections.push(
          `## Archivos Adjuntos (${issue.fields.attachment.length})`
        );
        for (const att of issue.fields.attachment) {
          sections.push(
            `- **${att.filename}** (ID: ${att.id}, ${att.mimeType}, ${(att.size / 1024).toFixed(1)} KB) - ${att.content}`
          );
        }
      }

      // Comments
      const comments = await jira.getIssueComments(args.issueKey);
      if (comments.length > 0) {
        sections.push("");
        sections.push(`## Comentarios (${comments.length})`);
        for (const c of comments) {
          sections.push("");
          sections.push(`### ${displayName(c.author)} - ${c.created}`);
          sections.push(c.body);
        }
      }

      return {
        content: [{ type: "text" as const, text: sections.join("\n") }],
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Error al obtener contexto de ${args.issueKey}: ${(error as Error).message}`,
          },
        ],
        isError: true,
      };
    }
  }
);

// ─── Tool: Board Sprint Issues ──────────────────────────────────────────────

async function kanbanText(boardId: number, name: string): Promise<string> {
  const issues = await jira.getBoardIssuesJql(boardId, "", 500);
  let columns: Array<{ name: string; statusIds: string[] }> = [];
  try {
    const conf = await jira.getBoardConfiguration(boardId);
    columns = (conf.columnConfig?.columns || []).map((c) => ({ name: c.name, statusIds: c.statuses.map((s) => String(s.id)) }));
  } catch {
    /* sin configuración: por estado */
  }
  const groups = new Map<string, typeof issues>();
  for (const c of columns) groups.set(c.name, []);
  for (const i of issues) {
    const sid = String((i.fields.status as { id?: string }).id ?? "");
    const col = columns.find((c) => c.statusIds.includes(sid))?.name ?? (columns.length ? "(fuera de columnas)" : i.fields.status.name);
    if (!groups.has(col)) groups.set(col, []);
    groups.get(col)!.push(i);
  }
  const out = [`## Kanban: ${name} (board ${boardId}) — ${issues.length} issues`, ""];
  for (const [col, list] of groups) {
    out.push(`### ${col} (${list.length})`, ...list.map((i) => jira.formatIssueSummary(i)), "");
  }
  return out.join("\n");
}

server.registerTool(
  "jira_active_sprint",
  {
    title: "Issues del Sprint Activo (o del tablero kanban)",
    description:
      "Obtiene los sprints activos de un board scrum y sus issues. Si el board es kanban (o no admite sprints), " +
      "devuelve las issues del tablero agrupadas por las columnas configuradas. Solo lectura. " +
      'Ejemplos: "Issues del sprint activo del board 42", "Qué hay en el kanban 8?".',
    inputSchema: {
      boardId: z.number().describe("ID numérico del board"),
    },
  },
  async (args) => {
    try {
      const board = await jira.getBoard(args.boardId);
      let sprints: Awaited<ReturnType<typeof jira.getBoardSprints>> = [];
      let kanban = String(board?.type || "").toLowerCase() === "kanban";
      if (!kanban) {
        try {
          sprints = await jira.getBoardSprints(args.boardId, "active");
        } catch (e) {
          if (!/does not support sprints/i.test((e as Error).message)) throw e;
          kanban = true;
        }
      }
      if (kanban) {
        return { content: [{ type: "text" as const, text: await kanbanText(args.boardId, board.name) }] };
      }
      if (sprints.length === 0) {
        return {
          content: [
            {
              type: "text" as const,
              text: `No hay sprints activos en el board ${args.boardId}.`,
            },
          ],
        };
      }

      const sections: string[] = [];

      for (const sprint of sprints) {
        sections.push(`## Sprint: ${sprint.name}`);
        sections.push(`- Estado: ${sprint.state}`);
        if (sprint.startDate) sections.push(`- Inicio: ${sprint.startDate}`);
        if (sprint.endDate) sections.push(`- Fin: ${sprint.endDate}`);
        sections.push("");

        // Get issues for this sprint
        const issues = await jira.getSprintIssues(sprint.id);

        if (issues.length === 0) {
          sections.push("_Sin issues en este sprint_");
        } else {
          // Group by status
          const byStatus = new Map<string, typeof issues>();
          for (const issue of issues) {
            const status = issue.fields.status.name;
            if (!byStatus.has(status)) byStatus.set(status, []);
            byStatus.get(status)!.push(issue);
          }

          for (const [status, statusIssues] of byStatus) {
            sections.push(`### ${status} (${statusIssues.length})`);
            for (const i of statusIssues) {
              sections.push(jira.formatIssueSummary(i));
            }
            sections.push("");
          }
        }
      }

      return {
        content: [{ type: "text" as const, text: sections.join("\n") }],
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Error al obtener sprint activo: ${(error as Error).message}`,
          },
        ],
        isError: true,
      };
    }
  }
);

// ─── Tool: List Transitions ─────────────────────────────────────────────────

server.registerTool(
  "jira_list_transitions",
  {
    title: "Transiciones de un Issue",
    description:
      "Lista las transiciones de estado disponibles ahora para un issue y los campos obligatorios de cada una. " +
      'Ejemplos: "A qué estados puede pasar PROJ-123?", "Transiciones de PROJ-456".',
    inputSchema: {
      issueKey: z.string().describe("Clave del issue (ej: PROJ-123)"),
    },
    annotations: { readOnlyHint: true },
  },
  async (args) => {
    try {
      const transitions = await jira.getIssueTransitions(args.issueKey);

      if (transitions.length === 0) {
        return {
          content: [
            {
              type: "text" as const,
              text: `El issue ${args.issueKey} no tiene transiciones disponibles.`,
            },
          ],
        };
      }

      const list = transitions
        .map((t) => {
          const required = Object.entries(t.fields || {})
            .filter(([, field]) => field.required)
            .map(([id, field]) => `${field.name || id} (${id})`);
          const suffix = required.length > 0 ? ` | Obligatorios: ${required.join(", ")}` : "";
          return `- **${t.name}** (ID: ${t.id}) -> ${t.to.name}${suffix}`;
        })
        .join("\n");

      return {
        content: [
          {
            type: "text" as const,
            text: `## Transiciones de ${args.issueKey} (${transitions.length})\n\n${list}`,
          },
        ],
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Error al obtener transiciones de ${args.issueKey}: ${(error as Error).message}`,
          },
        ],
        isError: true,
      };
    }
  }
);

// ─── Tool: Transition Issue ─────────────────────────────────────────────────

server.registerTool(
  "jira_transition_issue",
  {
    title: "Cambiar estado de un Issue",
    description:
      "Aplica una transición a un issue real de Jira y devuelve el estado resultante. " +
      "Acepta el id de la transición, su nombre o el nombre del estado de destino. " +
      'Ejemplos: "Pasa PROJ-123 a En proceso", "Mueve PROJ-456 a Done".',
    inputSchema: {
      issueKey: z.string().describe("Clave del issue (ej: PROJ-123)"),
      transition: z
        .coerce.string()
        .describe('Id o nombre de la transición, o estado de destino (ej: "En proceso")'),
      fields: z
        .record(z.string(), z.unknown())
        .optional()
        .describe("Campos que exige la transición, por id, con el valor que espera la API"),
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
  },
  async (args) => {
    try {
      const result = await jira.transitionIssue(args.issueKey, args.transition, args.fields);

      return {
        content: [
          {
            type: "text" as const,
            text: `${args.issueKey}: transición "${result.transition}" aplicada. Estado actual: ${result.status}`,
          },
        ],
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Error al cambiar el estado de ${args.issueKey}: ${(error as Error).message}`,
          },
        ],
        isError: true,
      };
    }
  }
);

// ─── Tool: Create Issue ─────────────────────────────────────────────────────

server.registerTool(
  "jira_create_issue",
  {
    title: "Crear Issue",
    description:
      "Crea un issue real en Jira. La descripción y los campos de markdownFields se escriben en Markdown " +
      "y se convierten a ADF. Antes de crear, enseña al usuario el contenido y pide su confirmación; " +
      "con dryRun=true obtienes el payload sin crear nada. No reintentes tras un error de red sin " +
      "comprobar con jira_search si el issue ya se creó. " +
      'Ejemplos: "Crea una Story en PROJ con esta especificación", "Publica esta especificación en Jira".',
    inputSchema: {
      projectKey: z.string().describe("Clave del proyecto (ej: PROJ)"),
      issueType: z.string().describe("Nombre del tipo de issue (ej: Story, Bug, Task)"),
      summary: z.string().min(1).max(255).describe("Título del issue (máximo 255 caracteres)"),
      descriptionMarkdown: z.string().optional().describe("Descripción en Markdown"),
      markdownFields: z
        .record(z.string(), z.string())
        .optional()
        .describe(
          'Campos de texto en Markdown, por nombre o id. Ej: {"Criterios de aceptación": "- Dado..."}'
        ),
      customFields: z
        .record(z.string(), z.unknown())
        .optional()
        .describe(
          'Otros campos por id, con el valor tal como lo espera la API. Ej: {"customfield_10010": {"value": "Alta"}}'
        ),
      parentKey: z.string().optional().describe("Clave de la épica o issue padre (ej: PROJ-10)"),
      labels: z.array(z.string()).optional().describe("Etiquetas"),
      priority: z.string().optional().describe("Nombre de la prioridad"),
      assigneeAccountId: z.string().optional().describe("accountId de la persona asignada"),
      dryRun: z
        .boolean()
        .optional()
        .describe("Si es true, devuelve el payload sin crear el issue. Por defecto false."),
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
  },
  async ({ markdownFields, dryRun, ...input }) => {
    try {
      const resolvedFields = await jira.resolveMarkdownFields(markdownFields);
      const fields = jira.buildCreateIssueFields(input, resolvedFields);

      if (dryRun) {
        return {
          content: [
            {
              type: "text" as const,
              text: `## Simulación: no se ha creado ningún issue\n\n\`\`\`json\n${JSON.stringify({ fields }, null, 2)}\n\`\`\``,
            },
          ],
        };
      }

      const created = await jira.createIssue(fields);

      return {
        content: [
          {
            type: "text" as const,
            text: `Issue creado: **${created.key}**\n${created.url}`,
          },
        ],
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Error al crear el issue: ${(error as Error).message}`,
          },
        ],
        isError: true,
      };
    }
  }
);

// ─── Tool: Add Comment ──────────────────────────────────────────────────────

server.registerTool(
  "jira_add_comment",
  {
    title: "Añadir comentario a un Issue",
    description:
      "Añade un comentario a un issue de Jira. El texto se escribe en Markdown y se publica en formato ADF. " +
      'Ejemplos: "Añade un comentario a PROJ-123 con este análisis", "Publica este resumen en PROJ-456".',
    inputSchema: {
      issueKey: z.string().describe("Clave del issue (ej: PROJ-123)"),
      bodyMarkdown: z
        .string()
        .min(1)
        .describe("Cuerpo del comentario en Markdown"),
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
  },
  async (args) => {
    try {
      const result = await jira.addComment(args.issueKey, args.bodyMarkdown);
      return {
        content: [
          {
            type: "text" as const,
            text: `✅ Comentario publicado en ${args.issueKey} (id: ${result.id}, fecha: ${result.created}).`,
          },
        ],
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Error al añadir comentario en ${args.issueKey}: ${(error as Error).message}`,
          },
        ],
        isError: true,
      };
    }
  }
);

// ─── Tool: Update Issue ──────────────────────────────────────────────────────

server.registerTool(
  "jira_update_issue",
  {
    title: "Actualizar campos de un Issue",
    description:
      "Actualiza campos de un issue de Jira existente: descripción, título, puntos de historia, " +
      "fecha de vencimiento u otros campos personalizados. La descripción y los campos de markdownFields " +
      "se escriben en Markdown y se convierten a ADF. " +
      "Antes de actualizar, muestra al usuario el contenido y pide confirmación. " +
      'Ejemplos: "Actualiza la descripción de PROJ-123 con esta spec", "Cambia el título de PROJ-456".',
    inputSchema: {
      issueKey: z.string().describe("Clave del issue (ej: PROJ-123)"),
      summary: z
        .string()
        .min(1)
        .max(255)
        .optional()
        .describe("Nuevo título (máximo 255 caracteres)"),
      descriptionMarkdown: z
        .string()
        .optional()
        .describe("Nueva descripción en Markdown"),
      markdownFields: z
        .record(z.string(), z.string())
        .optional()
        .describe(
          'Campos de texto en Markdown, por nombre o id. Ej: {"Criterios de aceptación": "- Dado..."}'
        ),
      customFields: z
        .record(z.string(), z.unknown())
        .optional()
        .describe(
          'Otros campos por id con el valor tal como lo espera la API. Ej: {"customfield_10016": 5, "duedate": "2026-12-01"}'
        ),
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
  },
  async ({ markdownFields, ...input }) => {
    try {
      const allMarkdownFields = { ...markdownFields };
      if (input.descriptionMarkdown) {
        allMarkdownFields["description"] = input.descriptionMarkdown;
      }
      const resolvedFields = await jira.resolveMarkdownFields(allMarkdownFields);
      const fields: Record<string, unknown> = {
        ...input.customFields,
        ...resolvedFields,
      };

      if (input.summary) fields["summary"] = input.summary;

      await jira.updateIssue(input.issueKey, fields);

      const updated = Object.keys(fields).join(", ");
      return {
        content: [
          {
            type: "text" as const,
            text: `✅ ${input.issueKey} actualizado. Campos modificados: ${updated}.`,
          },
        ],
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Error al actualizar ${input.issueKey}: ${(error as Error).message}`,
          },
        ],
        isError: true,
      };
    }
  }
);

// ─── Tool: Search Users ─────────────────────────────────────────────────────

server.registerTool(
  "jira_search_users",
  {
    title: "Buscar usuarios de Jira",
    description:
      "Busca usuarios en Jira por nombre o email y devuelve su accountId. " +
      "Usa este tool antes de asignar un issue cuando solo conoces el nombre. " +
      'Ejemplos: "Busca el usuario Lorena", "Encuentra a alguien@empresa.com".',
    inputSchema: {
      query: z
        .string()
        .describe("Nombre, apellido o email del usuario a buscar"),
      maxResults: z
        .number()
        .optional()
        .describe("Máximo de resultados (por defecto 20)"),
    },
    annotations: { readOnlyHint: true },
  },
  async (args) => {
    try {
      const users = await jira.searchUsers(args.query, args.maxResults);

      if (users.length === 0) {
        return {
          content: [
            {
              type: "text" as const,
              text: `No se encontraron usuarios para "${args.query}".`,
            },
          ],
        };
      }

      const list = users
        .map(
          (u) =>
            `- **${u.displayName}** | accountId: \`${u.accountId}\` | email: ${u.emailAddress || "—"}`
        )
        .join("\n");

      return {
        content: [
          {
            type: "text" as const,
            text: `## Usuarios encontrados (${users.length})\n\n${list}`,
          },
        ],
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Error al buscar usuarios: ${(error as Error).message}`,
          },
        ],
        isError: true,
      };
    }
  }
);

// ─── Tool: Assign Issue ──────────────────────────────────────────────────────

server.registerTool(
  "jira_assign_issue",
  {
    title: "Asignar Issue",
    description:
      "Asigna un issue de Jira a un usuario por su accountId. " +
      "Pasa accountId=null para desasignar. " +
      "Si solo conoces el nombre, usa jira_search_users primero para obtener el accountId. " +
      'Ejemplos: "Asigna PROJ-123 a Lorena", "Desasigna PROJ-456".',
    inputSchema: {
      issueKey: z.string().describe("Clave del issue (ej: PROJ-123)"),
      accountId: z
        .string()
        .nullable()
        .describe("accountId del usuario a asignar, o null para desasignar"),
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
  },
  async (args) => {
    try {
      await jira.assignIssue(args.issueKey, args.accountId);

      const who = args.accountId
        ? `accountId \`${args.accountId}\``
        : "nadie (desasignado)";

      return {
        content: [
          {
            type: "text" as const,
            text: `✅ ${args.issueKey} asignado a ${who}.`,
          },
        ],
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Error al asignar ${args.issueKey}: ${(error as Error).message}`,
          },
        ],
        isError: true,
      };
    }
  }
);

// ─── Mirror tools (espejo Markdown) ─────────────────────────────────────────

const mirror = createMirror(jira, config);
registerMirrorTools(server, mirror);

// ─── Modo documental (2.6.0): propuestas de cambios kind: doc ───────────────

registerDocTools(server, mirror, { root: atalayaRoot() });

// ─── Gestión (2.4.0): cambios de Atalaya, campos, sprints, rank, filtros, enlaces, adjuntos, novedades ──

registerGestionTools(server, jira, { root: atalayaRoot() });

// ─── Contrato de gestión v1 de Atalaya (modelo común): jira_trabajo_* ───────

registerTrabajoTools(server, jira);

// ─── Start Server ───────────────────────────────────────────────────────────

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Atalaya Jira MCP server running on stdio");
  console.error(`Connected to: ${config.jiraBaseUrl || "(URL de Jira sin configurar)"}`);
}

main().catch((error) => {
  console.error("Fatal error:", error);
  process.exit(1);
});
