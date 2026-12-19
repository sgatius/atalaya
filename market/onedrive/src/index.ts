#!/usr/bin/env node
// Plugin MCP de OneDrive para Atalaya (cookies de SharePoint o Microsoft Graph): Mis archivos, Compartido conmigo y SharePoint.
// stdout es el canal MCP: en modo servidor solo console.error.
import { promises as fs } from "node:fs";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { loadConfig, OneDrive, norm, checkSession, type Loc } from "./graph.js";
import { startUi } from "./http.js";
import { AtalayaSources } from "./atalaya-sources.js";
import * as onenote from "./onenote.js";

const VERSION = "0.12.1";
const argv = process.argv.slice(2);
const cfg = loadConfig(argv);
const od = new OneDrive(cfg);
const ri = argv.indexOf("--atalaya-root");
const atalayaRoot = path.resolve(ri >= 0 && argv[ri + 1] ? argv[ri + 1] : process.cwd());
const MAX_TEXT = 512 * 1024;

/** Resuelve una ruta local dentro de la raíz de Atalaya (no se permite salir de ella). */
function localPath(p: string): string {
  const abs = path.resolve(atalayaRoot, p);
  if (abs !== atalayaRoot && !abs.startsWith(atalayaRoot + path.sep)) throw new Error("La ruta local debe estar dentro de la raíz de Atalaya");
  return abs;
}

if (argv.includes("--test-connection")) {
  try {
    const cfgErr = od.configError();
    if (cfgErr) {
      console.log(`ERROR — ${cfgErr}`);
      process.exit(1);
    }
    if (!(await od.hasSession())) {
      console.log("OK — configuración lista; falta iniciar sesión (onedrive_login o pantalla OneDrive)");
      process.exit(0);
    }
    const chk = await checkSession(od);
    if (!chk.session) {
      console.log(`ERROR — ${chk.error}`);
      process.exit(1);
    }
    const me = chk.me as { user?: string; driveType?: string };
    console.log(`OK — ${me.user} (${me.driveType ?? "?"}, modo ${cfg.mode})`);
    process.exit(0);
  } catch (err) {
    console.log(`ERROR — ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}

if (argv.includes("--ui")) {
  const port = Number(process.env.ATALAYA_UI_PORT || 0);
  await startUi(od, port, new AtalayaSources(atalayaRoot, od));
  console.log(`onedrive UI en http://127.0.0.1:${port}`);
} else {
  const server = new McpServer({ name: "onedrive", version: VERSION });
  const ok = (data: unknown) => ({ content: [{ type: "text" as const, text: typeof data === "string" ? data : JSON.stringify(data, null, 2) }] });
  const fail = (err: unknown) => ({ content: [{ type: "text" as const, text: `Error: ${err instanceof Error ? err.message : String(err)}` }], isError: true });
  const wrap = <A,>(fn: (a: A) => Promise<unknown>) => async (a: A) => {
    try {
      return ok(await fn(a));
    } catch (e) {
      return fail(e);
    }
  };
  const confirm = z.boolean().describe("Debe ser true: el usuario ha confirmado explícitamente esta acción");
  const needConfirm = (c: boolean) => {
    if (c !== true) throw new Error("Acción que modifica OneDrive/SharePoint: requiere confirm=true tras confirmación explícita del usuario");
  };
  const remote = z.string().describe("Ruta relativa a la ubicación, p.ej. /Documentos/informe.docx ('/' = raíz de la ubicación)");
  // Ubicación opcional: sin nada = Mis archivos
  const locShape = {
    driveId: z.string().optional().describe("Unidad: biblioteca de SharePoint (onedrive_site_drives) o unidad de un elemento compartido. Omitir = Mis archivos"),
    itemId: z.string().optional().describe("Carpeta base dentro de driveId (p.ej. carpeta de «Compartido conmigo»); las rutas son relativas a ella"),
    siteUrl: z.string().optional().describe("Modo cookies: URL del sitio que aloja driveId (la devuelven onedrive_site_drives y onedrive_shared_with_me)"),
  };
  const loc = (a: Loc): Loc => ({ driveId: a.driveId || undefined, itemId: a.itemId || undefined, siteUrl: a.siteUrl || undefined });
  type Conflict = "fail" | "replace" | "rename";

  server.registerTool("onedrive_login", { title: "Iniciar sesión", description: "Inicia sesión en OneDrive/SharePoint: abre Chrome/Edge para el SSO de Microsoft y guarda las cookies de sesión (modo cookies) o devuelve un código de dispositivo (modo graph)", inputSchema: {} },
    wrap(async () => {
      const d = await od.startLogin();
      if (d.kind === "browser") return d.message;
      return `Abre ${d.verification_uri} e introduce el código ${d.user_code} (caduca en ${Math.round(d.expires_in / 60)} min). Después usa onedrive_status.`;
    }));
  server.registerTool("onedrive_status", { title: "Estado", description: "Estado de la sesión: usuario, tipo de unidad y cuota", inputSchema: {} },
    wrap(async () => {
      if (!(await od.hasSession())) return od.loginPending ? "Esperando a que el usuario complete el inicio de sesión" : `Sin sesión${od.lastLoginError ? ` (${od.lastLoginError})` : ""}. Usa onedrive_login.`;
      const chk = await checkSession(od);
      if (chk.session) return chk.me;
      return chk.expired ? `${chk.error} Usa onedrive_login.` : `Sin sesión: ${chk.error}`;
    }));
  server.registerTool("onedrive_logout", { title: "Cerrar sesión", description: "Cierra la sesión local (borra la sesión guardada; no modifica OneDrive)", inputSchema: {} },
    wrap(async () => {
      await od.logout();
      return "Sesión cerrada";
    }));

  // OneNote de escritorio (solo lectura)
  server.registerTool("onenote_notebooks", { title: "Cuadernos de OneNote", description: "Cuadernos, secciones y páginas de OneNote de escritorio (solo lectura)", inputSchema: {} },
    wrap(async () => onenote.arbol()));
  server.registerTool("onenote_recent", { title: "Notas recientes de OneNote", description: "Páginas de OneNote modificadas en los últimos días, con su cuaderno y sección", inputSchema: { days: z.number().int().min(1).max(365).default(7) } },
    wrap(async ({ days }: { days: number }) => onenote.recientes(await onenote.arbol(), days)));
  server.registerTool("onenote_page", { title: "Leer página de OneNote", description: "Contenido de una página de OneNote en Markdown (las casillas de tarea salen como «- [ ]»)", inputSchema: { id: z.string().describe("id de la página, de onenote_notebooks u onenote_recent") } },
    wrap(async ({ id }: { id: string }) => onenote.pagina(id)));

  // Navegación de ubicaciones
  server.registerTool("onedrive_shared_with_me", { title: "Compartido conmigo", description: "Lista los elementos que otros han compartido con el usuario, con driveId/itemId para operar sobre ellos", inputSchema: { top: z.number().int().min(1).max(200).default(100) } },
    wrap(async ({ top }: { top: number }) => od.sharedWithMe(top)));
  server.registerTool("onedrive_sites_search", { title: "Sitios SharePoint accesibles", description: "Lista los sitios de SharePoint (incluidos sitios de grupo/Teams) a los que el usuario tiene acceso. Sin query devuelve TODOS los accesibles, paginados con top/skip (more=true si hay más); con query filtra por nombre. En la primera página los seguidos van primero; cada sitio indica followed", inputSchema: { query: z.string().default(""), top: z.number().int().min(1).max(200).default(50), skip: z.number().int().min(0).default(0) } },
    wrap(async ({ query, top, skip }: { query: string; top: number; skip: number }) => od.sites(query, top, skip)));
  server.registerTool("onedrive_site_drives", { title: "Bibliotecas de un sitio", description: "Lista las bibliotecas de documentos (drives) de un sitio de SharePoint; devuelve driveId (y siteUrl en modo cookies)", inputSchema: { siteId: z.string().min(1).describe("siteId de onedrive_sites_search (en modo cookies es la URL del sitio)") } },
    wrap(async ({ siteId }: { siteId: string }) => od.siteDrives(siteId)));
  server.registerTool("onedrive_teams", { title: "Equipos de Teams", description: "Lista los equipos de Teams (sitios de SharePoint conectados a un grupo de M365) del usuario, paginados con top/skip y ordenados por nombre; query filtra por nombre. Devuelve teamId para onedrive_team_channels (modo cookies: URL del sitio; modo graph: id del grupo)", inputSchema: { query: z.string().default(""), top: z.number().int().min(1).max(200).default(50), skip: z.number().int().min(0).default(0) } },
    wrap(async ({ query, top, skip }: { query: string; top: number; skip: number }) => od.teams(query, top, skip)));
  server.registerTool("onedrive_team_channels", { title: "Canales de un equipo", description: "Canales de un equipo de Teams con su ubicación de ficheros: canales estándar = carpetas de primer nivel de la biblioteca por defecto (Shared Documents) del sitio del equipo (siteUrl + driveId + path); canales privados/compartidos = su propio sitio (siteUrl), si la búsqueda los localiza", inputSchema: { teamId: z.string().min(1).describe("teamId de onedrive_teams"), groupId: z.string().optional().describe("GUID del grupo si se conoce (ayuda a localizar canales privados)") } },
    wrap(async ({ teamId, groupId }: { teamId: string; groupId?: string }) => od.teamChannels(teamId, groupId)));
  server.registerTool("onedrive_open_link", { title: "Abrir enlace de SharePoint o Teams", description: "Resuelve un enlace de SharePoint/OneDrive (sitios de Teams /:f:/r/sites/…, enlaces con token /:x:/s/…, URL directa de carpeta o fichero, AllItems.aspx?id=…, Doc.aspx) o un enlace de equipo/canal de Teams (teams.microsoft.com o teams.cloud.microsoft /l/team/… o /l/channel/…?groupId=…) a una ubicación navegable: siteUrl + driveId + path (o itemId) para usar con onedrive_list/info/download. Solo lectura", inputSchema: { link: z.string().min(1).describe("Enlace https://<tenant>.sharepoint.com/…, https://<tenant>-my.sharepoint.com/… o de Teams /l/team|channel/…?groupId=…") } },
    wrap(async ({ link }: { link: string }) => od.resolveLink(link)));

  // Operaciones (en cualquier ubicación)
  server.registerTool("onedrive_list", { title: "Listar carpeta", description: "Lista el contenido de una carpeta (Mis archivos, biblioteca SharePoint o carpeta compartida)", inputSchema: { path: remote.default("/"), top: z.number().int().min(1).max(2000).default(200), ...locShape } },
    wrap(async (a: { path: string; top: number } & Loc) => od.list(a.path, a.top, loc(a))));
  server.registerTool("onedrive_info", { title: "Detalle", description: "Metadatos de un fichero o carpeta (incluye driveId/itemId)", inputSchema: { path: remote, ...locShape } },
    wrap(async (a: { path: string } & Loc) => od.info(a.path, loc(a))));
  server.registerTool("onedrive_search", { title: "Buscar", description: "Busca ficheros y carpetas por nombre o contenido en Mis archivos o en la unidad/carpeta indicada", inputSchema: { query: z.string().min(1), top: z.number().int().min(1).max(200).default(50), ...locShape } },
    wrap(async (a: { query: string; top: number } & Loc) => od.search(a.query, a.top, loc(a))));
  server.registerTool("onedrive_read_text", { title: "Leer texto", description: "Lee el contenido de un fichero de texto (máx. 512 KB)", inputSchema: { path: remote, ...locShape } },
    wrap(async (a: { path: string } & Loc) => {
      const f = await od.download(a.path, loc(a));
      if (f.bytes.length > MAX_TEXT) throw new Error("Fichero demasiado grande para leer como texto; usa onedrive_download");
      return f.bytes.toString("utf8");
    }));
  server.registerTool("onedrive_download", { title: "Descargar", description: "Descarga un fichero a una ruta local dentro de Atalaya (p.ej. changes/<id>/onedrive/...)", inputSchema: { path: remote, dest: z.string().describe("Ruta local relativa a la raíz de Atalaya"), ...locShape } },
    wrap(async (a: { path: string; dest: string } & Loc) => {
      const f = await od.download(a.path, loc(a));
      const abs = localPath(a.dest.endsWith("/") ? path.join(a.dest, f.name) : a.dest);
      await fs.mkdir(path.dirname(abs), { recursive: true });
      await fs.writeFile(abs, f.bytes);
      return { saved: path.relative(atalayaRoot, abs), bytes: f.bytes.length, mimeType: f.mime };
    }));
  server.registerTool("onedrive_upload", { title: "Subir fichero", description: "MODIFICA OneDrive/SharePoint: sube un fichero local (dentro de Atalaya) a una ruta de la ubicación", inputSchema: { source: z.string().describe("Ruta local relativa a la raíz de Atalaya"), path: remote, conflict: z.enum(["fail", "replace", "rename"]).default("fail"), ...locShape, confirm } },
    wrap(async (a: { source: string; path: string; conflict: Conflict; confirm: boolean } & Loc) => {
      needConfirm(a.confirm);
      return od.upload(norm(a.path), await fs.readFile(localPath(a.source)), a.conflict, loc(a));
    }));
  server.registerTool("onedrive_create_file", { title: "Crear fichero", description: "MODIFICA OneDrive/SharePoint: crea (o reemplaza con conflict=replace) un fichero de texto con el contenido dado", inputSchema: { path: remote, content: z.string(), conflict: z.enum(["fail", "replace", "rename"]).default("fail"), ...locShape, confirm } },
    wrap(async (a: { path: string; content: string; conflict: Conflict; confirm: boolean } & Loc) => {
      needConfirm(a.confirm);
      return od.upload(norm(a.path), Buffer.from(a.content, "utf8"), a.conflict, loc(a));
    }));
  server.registerTool("onedrive_create_folder", { title: "Crear carpeta", description: "MODIFICA OneDrive/SharePoint: crea una carpeta", inputSchema: { path: remote, ...locShape, confirm } },
    wrap(async (a: { path: string; confirm: boolean } & Loc) => {
      needConfirm(a.confirm);
      return od.mkdir(a.path, loc(a));
    }));
  server.registerTool("onedrive_move", { title: "Mover/renombrar", description: "MODIFICA OneDrive/SharePoint: mueve o renombra un fichero o carpeta dentro de la misma ubicación", inputSchema: { from: remote, to: remote, ...locShape, confirm } },
    wrap(async (a: { from: string; to: string; confirm: boolean } & Loc) => {
      needConfirm(a.confirm);
      return od.move(a.from, a.to, loc(a));
    }));
  server.registerTool("onedrive_delete", { title: "Eliminar", description: "MODIFICA OneDrive/SharePoint: envía un fichero o carpeta a la papelera de reciclaje", inputSchema: { path: remote, ...locShape, confirm } },
    wrap(async (a: { path: string; confirm: boolean } & Loc) => {
      needConfirm(a.confirm);
      await od.remove(a.path, loc(a));
      return `Eliminado ${norm(a.path)} (en la papelera)`;
    }));
  server.registerTool("onedrive_share_link", { title: "Enlace para compartir", description: "MODIFICA OneDrive/SharePoint: crea un enlace para compartir (ver o editar) un fichero o carpeta", inputSchema: { path: remote, type: z.enum(["view", "edit"]).default("view"), scope: z.enum(["organization", "anonymous"]).default("organization"), ...locShape, confirm } },
    wrap(async (a: { path: string; type: "view" | "edit"; scope: "organization" | "anonymous"; confirm: boolean } & Loc) => {
      needConfirm(a.confirm);
      return od.share(a.path, a.type, a.scope, loc(a));
    }));

  // Documentos de Atalaya (sources/onedrive): escriben en Atalaya, nunca en OneDrive
  const ns = new AtalayaSources(atalayaRoot, od);
  const needAtalayaConfirm = (c: boolean) => {
    if (c !== true) throw new Error("Acción que escribe en Documentos de Atalaya (sources/onedrive): requiere confirm=true tras confirmación explícita del usuario");
  };
  server.registerTool("onedrive_atalaya_add", { title: "Añadir a Atalaya", description: "ESCRIBE en Atalaya (no modifica OneDrive): copia un fichero o una carpeta entera (recursiva) a Documentos de Atalaya en sources/onedrive/<nombre> (scope global; Atalaya lo procesa a memoria) y registra su origen en sources/onedrive/.onedrive-origin.json. Ficheros > 50 MB se saltan y se avisa. Si ya se añadió, actualiza. Requiere confirm=true", inputSchema: { path: remote, ...locShape, confirm } },
    wrap(async (a: { path: string; confirm: boolean } & Loc) => {
      needAtalayaConfirm(a.confirm);
      return ns.add(norm(a.path), loc(a));
    }));
  server.registerTool("onedrive_atalaya_update", { title: "Actualizar desde OneDrive", description: "ESCRIBE en Atalaya (no modifica OneDrive): vuelve a descargar solo lo que cambió en OneDrive (eTag/fecha) de lo añadido a Atalaya y avisa de lo borrado allí (no lo borra en Atalaya). Sin rel = todo; rel = sources/onedrive/<…> o ruta relativa a sources/onedrive. Requiere confirm=true", inputSchema: { rel: z.string().optional().describe("Elemento a actualizar (p.ej. sources/onedrive/Informes); omitir = todo"), confirm } },
    wrap(async (a: { rel?: string; confirm: boolean }) => {
      needAtalayaConfirm(a.confirm);
      return ns.update(a.rel || undefined);
    }));
  server.registerTool("onedrive_atalaya_linked", { title: "Añadido a Atalaya", description: "Lista lo añadido a Atalaya desde OneDrive (sources/onedrive) con su origen (driveId/itemId/siteUrl/ruta, webUrl) y estado (solo lectura)", inputSchema: {} },
    wrap(async () => ns.linked()));

  await server.connect(new StdioServerTransport());
  console.error("onedrive MCP listo (stdio)");
}
