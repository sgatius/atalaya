// Pantalla «Figma» del dashboard: archivos enlazados, navegador de frames, «Traer al cambio» y «Crear cambio desde frame».
import http from "node:http";
import * as ops from "./ops.js";
import { UI_HTML } from "./ui-html.js";

function send(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

async function readBody(req: http.IncomingMessage): Promise<any> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > 1024 * 1024) throw new Error("Cuerpo demasiado grande");
    chunks.push(c as Buffer);
  }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
}

export function createUiServer(): http.Server {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://localhost");
    const q = (k: string) => url.searchParams.get(k) || "";
    try {
      if (!/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(req.headers.host || "")) return send(res, 403, { error: "Host no permitido" });
      if (!url.pathname.startsWith("/api/")) {
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
          "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'",
        });
        return res.end(UI_HTML);
      }
      const origin = req.headers.origin;
      if (origin && origin !== `http://${req.headers.host}`) return send(res, 403, { error: "Origen no permitido" });

      switch (`${req.method} ${url.pathname}`) {
        case "GET /api/me":
          return send(res, 200, await ops.me());
        case "GET /api/links":
          return send(res, 200, await ops.listLinks());
        case "POST /api/links": {
          const b = await readBody(req);
          return send(res, 200, await ops.addLink(String(b.file || ""), b.asset ? String(b.asset) : undefined));
        }
        case "DELETE /api/links":
          return send(res, 200, await ops.removeLink(q("file")));
        case "GET /api/outline":
          return send(res, 200, await ops.outline(q("file"), 2));
        case "GET /api/thumb": {
          const buf = await ops.thumbnail(q("file"), q("id"));
          res.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "max-age=3600" });
          return res.end(buf);
        }
        case "GET /api/changes":
          return send(res, 200, await ops.listChanges());
        case "POST /api/dump": {
          const b = await readBody(req);
          return send(res, 200, await ops.dumpToChange(String(b.changeId || ""), String(b.file || ""), (b.nodeIds || []).map(String), { renders: true, depth: 6 }));
        }
        case "POST /api/change": {
          const b = await readBody(req);
          return send(res, 200, await ops.changeFromFrame(String(b.title || ""), String(b.file || ""), String(b.nodeId || "")));
        }
        case "GET /api/watch":
          return send(res, 200, await ops.listWatches());
        case "POST /api/watch/check":
          return send(res, 200, await ops.checkWatches());
        default:
          return send(res, 404, { error: "No encontrado" });
      }
    } catch (err: any) {
      send(res, err?.status && err.status >= 400 ? err.status : 400, { error: err instanceof Error ? err.message : String(err) });
    }
  });
}

export function startUi(port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const s = createUiServer();
    s.once("error", reject);
    s.listen(port, "127.0.0.1", () => {
      console.log(`figma UI en http://127.0.0.1:${port}`);
      resolve();
    });
  });
}
