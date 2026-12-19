import http from "node:http";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DiagramStore } from "./store.js";
import { sceneToSvg } from "./svg.js";

const WEB_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "web");
const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};
const MAX_BODY = 50 * 1024 * 1024;

function send(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

async function readBody(req: http.IncomingMessage): Promise<any> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > MAX_BODY) throw new Error("Cuerpo demasiado grande");
    chunks.push(c as Buffer);
  }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
}

async function serveStatic(urlPath: string, res: http.ServerResponse): Promise<void> {
  const rel = decodeURIComponent(urlPath === "/" ? "/index.html" : urlPath);
  const abs = path.resolve(WEB_DIR, "." + rel);
  if (!abs.startsWith(WEB_DIR)) return send(res, 403, { error: "Prohibido" });
  try {
    const data = await fs.readFile(abs);
    res.writeHead(200, { "Content-Type": MIME[path.extname(abs)] || "application/octet-stream" });
    res.end(data);
  } catch {
    // SPA: cualquier otra ruta devuelve el editor
    const html = await fs.readFile(path.join(WEB_DIR, "index.html"));
    res.writeHead(200, { "Content-Type": MIME[".html"] });
    res.end(html);
  }
}

export function createHttpServer(store: DiagramStore): http.Server {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://localhost");
    const p = url.searchParams.get("path") || "";
    try {
      // Anti DNS rebinding: solo se atiende por nombre local.
      if (!/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(req.headers.host || "")) return send(res, 403, { error: "Host no permitido" });
      if (!url.pathname.startsWith("/api/")) return await serveStatic(url.pathname, res);
      // Solo peticiones del propio origen (evita que webs ajenas escriban en disco vía el navegador)
      const origin = req.headers.origin;
      if (origin && origin !== `http://${req.headers.host}`) return send(res, 403, { error: "Origen no permitido" });

      switch (`${req.method} ${url.pathname}`) {
        case "GET /api/info":
          return send(res, 200, { root: store.root });
        case "GET /api/tree":
          return send(res, 200, { tree: await store.tree() });
        case "GET /api/diagram":
          return send(res, 200, await store.read(p));
        case "PUT /api/diagram":
          return send(res, 200, { path: await store.write(p, await readBody(req)) });
        case "PUT /api/svg": {
          const body = await readBody(req);
          await store.writeSvg(p, String(body.svg || ""));
          return send(res, 200, { ok: true });
        }
        case "GET /api/svg": {
          const svg = (await store.readFreshSvg(p)) ?? sceneToSvg((await store.read(p)) as any);
          res.writeHead(200, { "Content-Type": "image/svg+xml; charset=utf-8", "Cache-Control": "no-store", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; font-src data:" });
          return res.end(svg);
        }
        case "DELETE /api/entry":
          await store.remove(p, url.searchParams.get("recursive") === "1");
          return send(res, 200, { ok: true });
        case "POST /api/folder":
          await store.mkdir(p);
          return send(res, 200, { ok: true });
        case "POST /api/rename": {
          const body = await readBody(req);
          return send(res, 200, { path: await store.rename(String(body.from), String(body.to)) });
        }
        default:
          return send(res, 404, { error: "No encontrado" });
      }
    } catch (err: any) {
      const status = err?.code === "ENOENT" ? 404 : 400;
      send(res, status, { error: err instanceof Error ? err.message : String(err) });
    }
  });
}

/** Arranca el servidor en 127.0.0.1. Si el puerto ya está ocupado (otra sesión de opencode), lo reutiliza. */
export function startHttp(store: DiagramStore, port: number): Promise<{ url: string; owned: boolean }> {
  const url = `http://localhost:${port}`;
  return new Promise((resolve, reject) => {
    const server = createHttpServer(store);
    server.once("error", (err: NodeJS.ErrnoException) => {
      if (err.code === "EADDRINUSE") resolve({ url, owned: false });
      else reject(err);
    });
    server.listen(port, "127.0.0.1", () => resolve({ url, owned: true }));
  });
}
