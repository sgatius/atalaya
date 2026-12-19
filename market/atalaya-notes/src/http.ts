import http from "node:http";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NoteStore } from "./store.js";
import { ExcalidrawBridge } from "./excalidraw.js";

// web/ está junto a dist/ (no se empaqueta: HTML/CSS/JS estáticos sin dependencias).
const WEB_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "web");
const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".ogg": "video/ogg",
  ".mov": "video/quicktime",
};
const MAX_JSON = 20 * 1024 * 1024;
const MAX_ASSET = 200 * 1024 * 1024;
// La página solo ejecuta sus propios scripts: un HTML de nota con scripts o manejadores inline no se ejecuta.
const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self' blob: https:; frame-src http://localhost:* http://127.0.0.1:*; connect-src 'self'; object-src 'none'; base-uri 'none'";

function send(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

async function readRaw(req: http.IncomingMessage, max: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > max) throw new Error("Cuerpo demasiado grande");
    chunks.push(c as Buffer);
  }
  return Buffer.concat(chunks);
}

async function readBody(req: http.IncomingMessage): Promise<any> {
  const raw = await readRaw(req, MAX_JSON);
  return raw.length ? JSON.parse(raw.toString("utf8")) : {};
}

async function serveFile(abs: string, res: http.ServerResponse, extra: Record<string, string> = {}): Promise<void> {
  const data = await fs.readFile(abs);
  res.writeHead(200, { "Content-Type": MIME[path.extname(abs).toLowerCase()] || "application/octet-stream", ...extra });
  res.end(data);
}

async function serveStatic(urlPath: string, res: http.ServerResponse): Promise<void> {
  const rel = decodeURIComponent(urlPath === "/" ? "/index.html" : urlPath);
  const abs = path.resolve(WEB_DIR, "." + rel);
  if (!abs.startsWith(WEB_DIR)) return send(res, 403, { error: "Prohibido" });
  try {
    await serveFile(abs, res, { "Content-Security-Policy": CSP, "Cache-Control": "no-cache" });
  } catch {
    await serveFile(path.join(WEB_DIR, "index.html"), res, { "Content-Security-Policy": CSP, "Cache-Control": "no-cache" });
  }
}

export function createHttpServer(store: NoteStore, excalidraw: ExcalidrawBridge): http.Server {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://localhost");
    const p = url.searchParams.get("path") || "";
    try {
      // Anti DNS rebinding: solo se atiende por nombre local.
      if (!/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(req.headers.host || "")) return send(res, 403, { error: "Host no permitido" });
      if (!url.pathname.startsWith("/api/")) return await serveStatic(url.pathname, res);
      // Solo peticiones del propio origen (evita que webs ajenas escriban en disco vía el navegador).
      const origin = req.headers.origin;
      if (origin && origin !== `http://${req.headers.host}`) return send(res, 403, { error: "Origen no permitido" });

      switch (`${req.method} ${url.pathname}`) {
        case "GET /api/info":
          return send(res, 200, { root: store.root, trashDays: store.opts.trashDays, excalidraw: excalidraw.installed });
        case "GET /api/tree":
          return send(res, 200, { tree: await store.tree() });
        case "GET /api/note":
          return send(res, 200, await store.read(p));
        case "PUT /api/note": {
          const body = await readBody(req);
          return send(res, 200, { path: await store.write(p, String(body.html ?? "")) });
        }
        case "POST /api/note": {
          // Nota nueva: con nombre o con nombre de borrador en la carpeta indicada.
          const body = await readBody(req);
          const folder = String(body.folder || "");
          const name = String(body.name || "").trim();
          const rel = name ? (folder ? `${folder}/${name}` : name) : await store.draftName(folder);
          if (await store.noteExists(rel)) return send(res, 409, { error: "Ya existe una nota con ese nombre" });
          return send(res, 200, { path: await store.write(rel, String(body.html ?? "<p><br></p>")) });
        }
        case "POST /api/folder":
          await store.mkdir(p);
          return send(res, 200, { ok: true });
        case "POST /api/rename": {
          const body = await readBody(req);
          return send(res, 200, { path: await store.rename(String(body.from), String(body.to)) });
        }
        case "DELETE /api/entry":
          return send(res, 200, await store.trash(p));
        case "GET /api/history":
          return send(res, 200, { versions: await store.history(p) });
        case "GET /api/version":
          return send(res, 200, { html: await store.readVersion(p, url.searchParams.get("id") || "") });
        case "POST /api/version/restore":
          await store.restoreVersion(p, url.searchParams.get("id") || "");
          return send(res, 200, await store.read(p));
        case "GET /api/trash":
          await store.purgeOldTrash();
          return send(res, 200, { items: await store.listTrash(), days: store.opts.trashDays });
        case "POST /api/trash/restore":
          return send(res, 200, { path: await store.restoreTrash(url.searchParams.get("id") || "") });
        case "DELETE /api/trash/item":
          await store.deleteTrash(url.searchParams.get("id") || "");
          return send(res, 200, { ok: true });
        case "POST /api/trash/empty":
          return send(res, 200, { removed: await store.emptyTrash() });
        case "GET /api/search":
          return send(res, 200, { results: await store.search(url.searchParams.get("q") || "") });
        case "POST /api/asset": {
          const ext = url.searchParams.get("ext") || "";
          const data = await readRaw(req, MAX_ASSET);
          if (!data.length) throw new Error("Fichero vacío");
          return send(res, 200, { url: `/api/asset/${await store.saveAsset(data, ext)}` });
        }
        case "GET /api/excalidraw/list":
          return send(res, 200, { installed: excalidraw.installed, root: excalidraw.diagramsRoot, diagrams: await excalidraw.list() });
        case "GET /api/excalidraw/svg": {
          const svg = await excalidraw.svg(p);
          res.writeHead(200, {
            "Content-Type": "image/svg+xml; charset=utf-8",
            "Cache-Control": "no-store",
            "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:",
          });
          return res.end(svg ?? placeholderSvg(p));
        }
        case "POST /api/excalidraw/create": {
          const body = await readBody(req);
          return send(res, 200, { path: await excalidraw.create(String(body.path || "")) });
        }
        case "POST /api/excalidraw/editor":
          return send(res, 200, { url: await excalidraw.editorUrl() });
        default:
          if (req.method === "GET" && url.pathname.startsWith("/api/asset/")) {
            return await serveFile(store.assetFile(decodeURIComponent(url.pathname.slice("/api/asset/".length))), res, {
              "Cache-Control": "private, max-age=31536000, immutable",
              "Content-Security-Policy": "default-src 'none'",
              "X-Content-Type-Options": "nosniff",
            });
          }
          return send(res, 404, { error: "No encontrado" });
      }
    } catch (err: any) {
      const status = err?.code === "ENOENT" ? 404 : 400;
      send(res, status, { error: err instanceof Error ? err.message : String(err) });
    }
  });
}

function placeholderSvg(p: string): string {
  const esc = p.replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c]!);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="120" viewBox="0 0 480 120"><rect x="1" y="1" width="478" height="118" rx="10" fill="#f5faff" stroke="#9aa7b8" stroke-dasharray="6 4"/><text x="240" y="55" text-anchor="middle" font-family="sans-serif" font-size="15" fill="#334">Diagrama «${esc}»</text><text x="240" y="80" text-anchor="middle" font-family="sans-serif" font-size="12" fill="#667">Pulsa «Editar diagrama» para dibujarlo</text></svg>`;
}

/** Arranca el servidor en 127.0.0.1. Si el puerto ya está ocupado, lo indica (owned=false). */
export function startHttp(store: NoteStore, excalidraw: ExcalidrawBridge, port: number): Promise<{ url: string; owned: boolean }> {
  const url = `http://localhost:${port}`;
  return new Promise((resolve, reject) => {
    const server = createHttpServer(store, excalidraw);
    server.once("error", (err: NodeJS.ErrnoException) => {
      if (err.code === "EADDRINUSE") resolve({ url, owned: false });
      else reject(err);
    });
    server.listen(port, "127.0.0.1", () => resolve({ url, owned: true }));
  });
}
