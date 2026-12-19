// Pantalla del dashboard: explorador de OneDrive servido en 127.0.0.1:$ATALAYA_UI_PORT.
// Las cookies/tokens nunca llegan al navegador: el servidor hace de proxy hacia SharePoint/Graph.
import * as onenote from "./onenote.js";
import http from "node:http";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { OneDrive, checkSession } from "./graph.js";
import { Favorites, groupFavorites, sortFavorites } from "./favorites.js";
import type { AtalayaSources } from "./atalaya-sources.js";

const WEB_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "web");
const MIME: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8" };
const MAX_UPLOAD = 250 * 1024 * 1024;

function send(res: http.ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}
async function readRaw(req: http.IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > MAX_UPLOAD) throw new Error("Fichero demasiado grande");
    chunks.push(c as Buffer);
  }
  return Buffer.concat(chunks);
}
async function readJson(req: http.IncomingMessage): Promise<any> {
  const b = await readRaw(req);
  return b.length ? JSON.parse(b.toString("utf8")) : {};
}

export function startUi(od: OneDrive, port: number, ns?: AtalayaSources): Promise<void> {
  const favs = new Favorites(od.cfg.stateDir);
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://localhost");
    const p = url.searchParams.get("path") || "/";
    const loc = { driveId: url.searchParams.get("driveId") || undefined, itemId: url.searchParams.get("itemId") || undefined, siteUrl: url.searchParams.get("siteUrl") || undefined };
    try {
      if (!/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(req.headers.host || "")) return send(res, 403, { error: "Host no permitido" });
      if (!url.pathname.startsWith("/api/")) {
        const rel = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
        const abs = path.resolve(WEB_DIR, rel);
        if (!abs.startsWith(WEB_DIR + path.sep)) return send(res, 403, { error: "Prohibido" });
        const data = await fs.readFile(abs).catch(() => fs.readFile(path.join(WEB_DIR, "index.html")));
        res.writeHead(200, { "Content-Type": MIME[path.extname(abs)] || MIME[".html"], "Cache-Control": "no-store" });
        return res.end(data);
      }
      const origin = req.headers.origin;
      if (origin && origin !== `http://${req.headers.host}`) return send(res, 403, { error: "Origen no permitido" });
      // Escrituras: exigir cabecera propia (no enviable cross-site sin preflight)
      if (req.method !== "GET" && req.headers["x-atalaya-onedrive"] !== "1") return send(res, 403, { error: "Falta cabecera" });

      // La app de Atalaya (solo local): proyectos de la cartera y guardar una página como acta de uno de ellos
      const atalaya = async (metodo: string, ruta: string, body?: unknown): Promise<any> => {
        const base = process.env.ATALAYA_DASHBOARD_URL;
        if (!base) throw new Error("Abre esta pantalla desde Atalaya para usar los proyectos");
        const r = await fetch(base.replace(/\/+$/, "") + ruta, { method: metodo, headers: { "Content-Type": "application/json", "X-Atalaya": "1" }, ...(body ? { body: JSON.stringify(body) } : {}) });
        const j: any = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || `Atalaya respondió ${r.status}`);
        return j;
      };

      switch (`${req.method} ${url.pathname}`) {
        case "GET /api/onenote/tree":
          return send(res, 200, await onenote.arbol());
        case "GET /api/onenote/page":
          return send(res, 200, await onenote.pagina(url.searchParams.get("id") || ""));
        case "GET /api/onenote/proyectos": {
          const c = await atalaya("GET", "/api/cartera");
          const planos: { id: string; nombre: string }[] = [];
          const recorre = (l: any[], prefijo: string) => { for (const n of l ?? []) { planos.push({ id: n.id, nombre: prefijo + n.nombre }); recorre(n.hijos, prefijo + n.nombre + " › "); } };
          recorre(c.cartera, "");
          return send(res, 200, { proyectos: planos });
        }
        case "POST /api/onenote/acta": {
          const b = await readJson(req);
          const p = await onenote.pagina(String(b.id || ""));
          if (!p.texto.trim()) throw new Error("La página está vacía");
          const r = await atalaya("POST", `/api/nodo/${encodeURIComponent(String(b.nodo || ""))}/actas`, { titulo: p.titulo || "Página de OneNote", fecha: p.modificada.slice(0, 10), texto: p.texto });
          return send(res, 200, { acciones: r.acciones ?? 0 });
        }
        case "GET /api/status": {
          const cfgError = od.configError();
          if (cfgError) return send(res, 200, { session: false, mode: od.cfg.mode, error: cfgError });
          if (!(await od.hasSession())) return send(res, 200, { session: false, mode: od.cfg.mode, pending: od.loginPending, error: od.lastLoginError });
          const chk = await checkSession(od);
          if (chk.session) return send(res, 200, { session: true, mode: od.cfg.mode, me: chk.me });
          return send(res, 200, { session: false, mode: od.cfg.mode, pending: od.loginPending, expired: !!chk.expired, error: chk.error || od.lastLoginError });
        }
        case "POST /api/login":
          return send(res, 200, await od.startLogin());
        case "POST /api/logout":
          await od.logout();
          return send(res, 200, { ok: true });
        case "GET /api/shared":
          return send(res, 200, { items: await od.sharedWithMe(200) });
        case "GET /api/sites":
          return send(res, 200, await od.sites(url.searchParams.get("q") || "", Number(url.searchParams.get("top")) || 100, Number(url.searchParams.get("skip")) || 0));
        case "GET /api/teams":
          return send(res, 200, await od.teams(url.searchParams.get("q") || "", Number(url.searchParams.get("top")) || 100, Number(url.searchParams.get("skip")) || 0));
        case "GET /api/team-channels":
          return send(res, 200, await od.teamChannels(url.searchParams.get("teamId") || "", url.searchParams.get("groupId") || undefined));
        case "GET /api/site-drives":
          return send(res, 200, { items: await od.siteDrives(url.searchParams.get("siteId") || "") });
        case "POST /api/resolve": {
          const b = await readJson(req);
          return send(res, 200, await od.resolveLink(String(b.link || "")));
        }
        case "GET /api/favorites":
          return send(res, 200, { items: await favs.listWithKeys(url.searchParams.get("sort") === "uses" ? "uses" : "manual") });
        case "POST /api/favorites/toggle":
          return send(res, 200, await favs.toggle(await readJson(req)));
        case "GET /api/home": {
          const all = await favs.listWithKeys();
          const top = sortFavorites(all, "uses").filter((f) => (f.uses || 0) > 0).slice(0, 6);
          return send(res, 200, { groups: groupFavorites(all), top, total: all.length });
        }
        case "POST /api/favorites":
          return send(res, 200, await favs.add(await readJson(req)));
        case "PATCH /api/favorites": {
          const b = await readJson(req);
          const id = String(url.searchParams.get("id") || "");
          if (b.move === -1 || b.move === 1) await favs.move(id, b.move);
          else if (b.use) await favs.use(id);
          else if ("color" in b) await favs.setColor(id, b.color);
          else await favs.rename(id, String(b.label || ""));
          return send(res, 200, { ok: true });
        }
        case "GET /api/recents":
          return send(res, 200, { items: await favs.recents() });
        case "POST /api/recents":
          return send(res, 200, { items: await favs.addRecent(await readJson(req)) });
        case "DELETE /api/recents":
          await favs.removeRecent(url.searchParams.get("id") || undefined);
          return send(res, 200, { ok: true });
        case "DELETE /api/favorites":
          await favs.remove(String(url.searchParams.get("id") || ""));
          return send(res, 200, { ok: true });
        case "GET /api/list":
          return send(res, 200, { items: await od.list(p, 1000, loc) });
        case "GET /api/search":
          return send(res, 200, { items: await od.search(url.searchParams.get("q") || "", 100, loc) });
        case "GET /api/preview-info":
          return send(res, 200, await od.previewInfo(p, loc));
        case "GET /api/preview-text":
          return send(res, 200, await od.previewText(p, loc));
        case "GET /api/preview-image": {
          const img = await od.previewImage(p, loc);
          // SVG nunca se sirve (podría ejecutar script); CSP estricta por si acaso
          res.writeHead(200, { "Content-Type": img.mime, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox" });
          return res.end(img.bytes);
        }
        case "GET /api/download": {
          const f = await od.download(p, loc);
          res.writeHead(200, {
            "Content-Type": "application/octet-stream",
            "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`,
            "Cache-Control": "no-store",
          });
          return res.end(f.bytes);
        }
        case "PUT /api/upload":
          return send(res, 200, await od.upload(p, await readRaw(req), (url.searchParams.get("conflict") as any) || "rename", loc));
        case "POST /api/folder":
          return send(res, 200, await od.mkdir(p, loc));
        case "POST /api/move": {
          const b = await readJson(req);
          return send(res, 200, await od.move(String(b.from), String(b.to), loc));
        }
        case "DELETE /api/item":
          await od.remove(p, loc);
          return send(res, 200, { ok: true });
        // Documentos de Atalaya (sources/onedrive): la confirmación la pide la pantalla (uiConfirm)
        case "GET /api/atalaya/linked":
          if (!ns) throw new Error("Documentos de Atalaya no disponible");
          return send(res, 200, { items: await ns.linked() });
        case "POST /api/atalaya/add":
          if (!ns) throw new Error("Documentos de Atalaya no disponible");
          return send(res, 200, await ns.add(p, loc));
        case "POST /api/atalaya/update": {
          if (!ns) throw new Error("Documentos de Atalaya no disponible");
          const b = await readJson(req);
          return send(res, 200, { reports: await ns.update(b.rel ? String(b.rel) : undefined) });
        }
        default:
          return send(res, 404, { error: "No encontrado" });
      }
    } catch (err) {
      send(res, 400, { error: err instanceof Error ? err.message : String(err), ...((err as any)?.viewerUrl ? { viewerUrl: (err as any).viewerUrl } : {}) });
    }
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve());
  });
}
