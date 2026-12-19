// Tools MCP de gestión (2.4.0). Las que modifican Jira lo indican en la descripción y exigen confirmación del usuario.
import { promises as fs } from "node:fs";
import path from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { JiraClient } from "./jira-client.js";
import { buildEditFields, createChangeFromIssue, linkedChanges, recentChanges, type ChangeCreator, atalayaCliCreate } from "./gestion.js";

const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });
const fail = (what: string, e: unknown) => ({ content: [{ type: "text" as const, text: `${what}: ${(e as Error).message}` }], isError: true });
const keyS = z.string().regex(/^[A-Za-z][A-Za-z0-9_]*-\d+$/, "Formato PROJ-123");
const MAX_UPLOAD = 50 * 1024 * 1024;
const MIME: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".pdf": "application/pdf", ".txt": "text/plain", ".md": "text/markdown", ".json": "application/json", ".csv": "text/csv", ".zip": "application/zip", ".xml": "application/xml", ".yaml": "text/yaml", ".yml": "text/yaml" };

export function registerGestionTools(server: McpServer, jira: JiraClient, opts: { root: string; createChange?: ChangeCreator }) {
  const root = path.resolve(opts.root);

  server.registerTool(
    "jira_create_atalaya_change",
    {
      title: "Crear cambio de Atalaya desde una issue",
      description:
        "Crea un cambio de Atalaya (changes/<id>/ con `atalaya change new`) a partir de una issue: request.md citando la issue y volcado " +
        "en changes/<id>/jira/ (README.md índice, <KEY>.md íntegro, links.json y adjuntos). No modifica Jira. Id por defecto CHG-<fecha>-jira-<clave>.",
      inputSchema: {
        issueKey: keyS.describe("Issue de Jira"),
        changeId: z.string().optional().describe("Id del cambio (opcional)"),
        title: z.string().optional().describe("Título del cambio (por defecto «<KEY> <resumen>»)"),
        notes: z.string().optional().describe("Indicaciones adicionales para request.md"),
        attachments: z.boolean().optional().describe("Descargar adjuntos a changes/<id>/jira/adjuntos (por defecto true)"),
      },
    },
    async (a) => {
      try {
        const r = await createChangeFromIssue(jira, root, { key: a.issueKey, id: a.changeId, title: a.title, notes: a.notes, attachments: a.attachments !== false }, opts.createChange ?? atalayaCliCreate);
        return text(`✓ Cambio ${r.id} creado en ${r.path}/ (estado draft)\nFicheros:\n${r.files.map((f) => `- ${f}`).join("\n")}\nAdjuntos: ${r.attachments.downloaded} descargados, ${r.attachments.failed} fallidos.\nSiguiente: redactar la spec (no la escribe este agente).`);
      } catch (e) {
        return fail("No se pudo crear el cambio", e);
      }
    }
  );

  server.registerTool(
    "jira_linked_changes",
    {
      title: "Cambios de Atalaya vinculados a una issue",
      description: "Lista los cambios de Atalaya (changes/<id>/jira/) vinculados a una issue de Jira. Solo lectura local.",
      inputSchema: { issueKey: keyS },
      annotations: { readOnlyHint: true },
    },
    async (a) => {
      try {
        const list = await linkedChanges(root, a.issueKey);
        return text(list.length ? list.map((c) => `- ${c.id} [${c.state}] ${c.title}`).join("\n") : `Ningún cambio de Atalaya vinculado a ${a.issueKey.toUpperCase()}.`);
      } catch (e) {
        return fail("Error", e);
      }
    }
  );

  server.registerTool(
    "jira_add_remote_link",
    {
      title: "Añadir enlace web a una issue",
      description: "Añade un remote link (URL + título) a una issue, p. ej. al cambio de Atalaya. MODIFICA JIRA: pide confirmación antes.",
      inputSchema: {
        issueKey: keyS,
        url: z.string().regex(/^https?:\/\/\S+$/, "URL http/https"),
        title: z.string().min(1).max(255),
        globalId: z.string().max(255).optional().describe("Id estable para no duplicar (p. ej. atalaya:CHG-…)"),
      },
    },
    async (a) => {
      try {
        const r = await jira.addRemoteLink(a.issueKey.toUpperCase(), { url: a.url, title: a.title, globalId: a.globalId });
        return text(`✓ Enlace añadido a ${a.issueKey.toUpperCase()} (id ${r?.id ?? "?"})`);
      } catch (e) {
        return fail("No se pudo añadir el enlace", e);
      }
    }
  );

  server.registerTool(
    "jira_edit_fields",
    {
      title: "Editar campos de una issue (validado con editmeta)",
      description:
        "Edita prioridad, etiquetas, story points, componentes y/o fix versions validando contra editmeta (campos editables y valores permitidos). " +
        "Solo se envían los campos indicados. MODIFICA JIRA: pide confirmación antes. Para el asignado usa jira_assign_issue.",
      inputSchema: {
        issueKey: keyS,
        priority: z.string().optional().describe("Nombre o id de prioridad"),
        labels: z.array(z.string()).optional().describe("Etiquetas finales (reemplaza las actuales)"),
        storyPoints: z.number().nullable().optional().describe("Story points (null para vaciar)"),
        components: z.array(z.string()).optional().describe("Componentes finales (nombres o ids)"),
        fixVersions: z.array(z.string()).optional().describe("Fix versions finales (nombres o ids)"),
      },
    },
    async (a) => {
      try {
        const key = a.issueKey.toUpperCase();
        const { issueKey: _k, ...input } = a;
        const plan = buildEditFields(await jira.getEditMeta(key), input, jira.storyPointsFieldId);
        if (!plan.changes.length) return text("Nada que actualizar.");
        await jira.updateIssue(key, plan.fields);
        return text(`✓ ${key} actualizada:\n${plan.changes.map((c) => `- ${c.label}: ${c.to}`).join("\n")}`);
      } catch (e) {
        return fail("No se pudo editar", e);
      }
    }
  );

  server.registerTool(
    "jira_board_sprints",
    {
      title: "Sprints de un board",
      description: "Lista los sprints activos y futuros de un board scrum (id, nombre, estado, fechas). Solo lectura.",
      inputSchema: { boardId: z.number() },
      annotations: { readOnlyHint: true },
    },
    async (a) => {
      try {
        const [act, fut] = await Promise.all([jira.getBoardSprints(a.boardId, "active"), jira.getBoardSprints(a.boardId, "future")]);
        const all = [...act, ...fut];
        return text(all.length ? all.map((s) => `- ${s.id} · ${s.name} [${s.state}]${s.endDate ? ` fin ${s.endDate.slice(0, 10)}` : ""}`).join("\n") : "El board no tiene sprints activos ni futuros.");
      } catch (e) {
        if (/does not support sprints/i.test((e as Error).message)) return text("El board es kanban: no tiene sprints.");
        return fail("Error al leer sprints", e);
      }
    }
  );

  server.registerTool(
    "jira_move_to_sprint",
    {
      title: "Mover issues a un sprint o al backlog",
      description: "Mueve issues a un sprint (sprintId) o al backlog (sprintId omitido o null). MODIFICA JIRA: pide confirmación antes.",
      inputSchema: {
        issueKeys: z.array(keyS).min(1).max(200),
        sprintId: z.number().int().positive().nullable().optional().describe("Sprint destino; null/omitido = backlog"),
      },
    },
    async (a) => {
      try {
        const keys = a.issueKeys.map((k) => k.toUpperCase());
        if (a.sprintId) await jira.moveIssuesToSprint(a.sprintId, keys);
        else await jira.moveIssuesToBacklog(keys);
        return text(`✓ ${keys.join(", ")} → ${a.sprintId ? `sprint ${a.sprintId}` : "backlog"}`);
      } catch (e) {
        return fail("No se pudo mover", e);
      }
    }
  );

  server.registerTool(
    "jira_rank_issues",
    {
      title: "Ordenar el backlog (rank)",
      description: "Coloca issues justo antes (before) o después (after) de otra en el orden del backlog. MODIFICA JIRA: pide confirmación antes.",
      inputSchema: {
        issueKeys: z.array(keyS).min(1).max(50),
        before: keyS.optional(),
        after: keyS.optional(),
      },
    },
    async (a) => {
      try {
        if (!a.before === !a.after) return fail("Parámetros", new Error("Indica before o after (uno de los dos)"));
        await jira.rankIssues(a.issueKeys.map((k) => k.toUpperCase()), { before: a.before?.toUpperCase(), after: a.after?.toUpperCase() });
        return text(`✓ ${a.issueKeys.join(", ")} ${a.before ? `antes de ${a.before}` : `después de ${a.after}`}`);
      } catch (e) {
        return fail("No se pudo ordenar", e);
      }
    }
  );

  server.registerTool(
    "jira_favourite_filters",
    {
      title: "Filtros favoritos",
      description: "Lista los filtros guardados marcados como favoritos por el usuario (nombre, id y JQL) para usarlos con jira_search. Solo lectura.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => {
      try {
        const f = await jira.getFavouriteFilters();
        return text(f.length ? f.map((x) => `- **${x.name}** (id ${x.id}): \`${x.jql}\``).join("\n") : "Sin filtros favoritos.");
      } catch (e) {
        return fail("Error al leer filtros", e);
      }
    }
  );

  server.registerTool(
    "jira_issue_links",
    {
      title: "Enlaces de una issue y tipos de enlace",
      description: "Devuelve los enlaces de una issue (id, relación, issue destino) y los tipos de enlace disponibles. Solo lectura.",
      inputSchema: { issueKey: keyS },
      annotations: { readOnlyHint: true },
    },
    async (a) => {
      try {
        const key = a.issueKey.toUpperCase();
        const [issue, types] = await Promise.all([jira.getIssue(key), jira.getIssueLinkTypes()]);
        const links = ((issue.fields as any).issuelinks || []).map((l: any) => {
          const o = l.outwardIssue ?? l.inwardIssue;
          return `- id ${l.id}: ${key} ${l.outwardIssue ? l.type?.outward : l.type?.inward} ${o?.key} — ${o?.fields?.summary ?? ""}`;
        });
        return text(`## Enlaces de ${key}\n${links.join("\n") || "(ninguno)"}\n\n## Tipos\n${types.map((t) => `- ${t.name}: «${t.outward}» / «${t.inward}»`).join("\n")}`);
      } catch (e) {
        return fail("Error", e);
      }
    }
  );

  server.registerTool(
    "jira_link_issues",
    {
      title: "Enlazar dos issues",
      description: "Crea un enlace: <issueKey> «outward del tipo» <targetKey> (direction=outward) o al revés (inward). MODIFICA JIRA: pide confirmación antes.",
      inputSchema: {
        issueKey: keyS,
        targetKey: keyS,
        type: z.string().describe("Nombre del tipo de enlace (jira_issue_links lista los tipos)"),
        direction: z.enum(["outward", "inward"]).optional().describe("outward (defecto): issueKey <outward> targetKey"),
      },
    },
    async (a) => {
      try {
        const k = a.issueKey.toUpperCase();
        const t = a.targetKey.toUpperCase();
        if (k === t) return fail("Parámetros", new Error("No se puede enlazar una issue consigo misma"));
        const inward = a.direction === "inward";
        await jira.createIssueLink(a.type, inward ? t : k, inward ? k : t);
        return text(`✓ Enlace «${a.type}» creado entre ${k} y ${t}`);
      } catch (e) {
        return fail("No se pudo enlazar", e);
      }
    }
  );

  server.registerTool(
    "jira_delete_issue_link",
    {
      title: "Borrar un enlace entre issues",
      description: "Borra un enlace por su id (jira_issue_links). MODIFICA JIRA: pide confirmación antes.",
      inputSchema: { linkId: z.string().regex(/^\d+$/) },
    },
    async (a) => {
      try {
        await jira.deleteIssueLink(a.linkId);
        return text(`✓ Enlace ${a.linkId} borrado`);
      } catch (e) {
        return fail("No se pudo borrar", e);
      }
    }
  );

  server.registerTool(
    "jira_add_attachment",
    {
      title: "Adjuntar un fichero a una issue",
      description: `Sube un fichero local (ruta dentro de la raíz de Atalaya, máx. ${MAX_UPLOAD / 1024 / 1024} MB) como adjunto de la issue. MODIFICA JIRA: pide confirmación antes.`,
      inputSchema: { issueKey: keyS, filePath: z.string().describe("Ruta relativa a la raíz de Atalaya o absoluta dentro de ella") },
    },
    async (a) => {
      try {
        const abs = path.resolve(root, a.filePath);
        if (abs !== root && !abs.startsWith(root + path.sep)) return fail("Ruta", new Error("El fichero debe estar dentro de la raíz de Atalaya"));
        if (/(^|[\\/])\.env($|\.)/.test(abs)) return fail("Ruta", new Error("No se suben ficheros .env"));
        const st = await fs.stat(abs);
        if (!st.isFile()) return fail("Ruta", new Error("No es un fichero"));
        if (st.size > MAX_UPLOAD) return fail("Tamaño", new Error(`Supera ${MAX_UPLOAD} bytes`));
        const data = await fs.readFile(abs);
        const r = await jira.addAttachment(a.issueKey.toUpperCase(), path.basename(abs), data, MIME[path.extname(abs).toLowerCase()] || "application/octet-stream");
        return text(`✓ Adjuntado a ${a.issueKey.toUpperCase()}: ${(r || []).map((x) => `${x.filename} (id ${x.id})`).join(", ")}`);
      } catch (e) {
        return fail("No se pudo adjuntar", e);
      }
    }
  );

  server.registerTool(
    "jira_recent_changes",
    {
      title: "Novedades en Jira",
      description:
        "Issues mías (asignadas/informadas), vigiladas o vinculadas a cambios de Atalaya actualizadas desde una fecha (por defecto, últimas 24 h). Solo lectura.",
      inputSchema: { since: z.string().optional().describe("Fecha ISO (p. ej. 2026-11-07T09:00:00Z)"), max: z.number().int().min(1).max(200).optional() },
      annotations: { readOnlyHint: true },
    },
    async (a) => {
      try {
        const since = a.since || new Date(Date.now() - 86_400_000).toISOString();
        const r = await recentChanges(jira, root, since, a.max ?? 50);
        if (!r.issues.length) return text(`Sin novedades desde ${since}.`);
        return text(`## Novedades desde ${since} (${r.issues.length})\n${r.issues.map((i) => `- **${i.key}** [${i.status}] ${i.summary} · ${i.updated.slice(0, 16)}${i.changes.length ? ` · cambios: ${i.changes.join(", ")}` : ""}`).join("\n")}`);
      } catch (e) {
        return fail("Error", e);
      }
    }
  );
}
