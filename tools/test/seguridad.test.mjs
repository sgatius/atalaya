// La API local: sin salir de la carpeta, sin atender a otras webs y con cabeceras de seguridad.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import * as cartera from "../cartera.mjs";
import { crearServidor } from "../../app/server/index.mjs";

test("API local: travesía, otros orígenes, direcciones rotas y cabeceras", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "atalaya-seg-"));
  const port = 4920 + Math.floor(Math.random() * 60);
  const app = crearServidor({ root, port });
  const n = cartera.crearNodo(root, { tipo: "proyecto", nombre: "P" });
  fs.writeFileSync(path.join(root, "victima.md"), "no-debe-salir");
  await new Promise((r) => app.servidor.listen(port, "127.0.0.1", r));
  const pedir = (method, ruta, headers = {}, body) => new Promise((ok) => {
    http.request({ host: "127.0.0.1", port, method, path: ruta, headers: { "x-atalaya": "1", ...headers } }, (r) => { let s = ""; r.on("data", (d) => (s += d)); r.on("end", () => ok({ s: r.statusCode, t: s, h: r.headers })); }).end(body);
  });
  try {
    for (const m of ["actas", "informes"]) {
      const r = await pedir("GET", `/api/nodo/${n.id}/${m}/..%2F..%2Fvictima.md`);
      assert.ok(r.s >= 400 && r.s < 500 && !r.t.includes("no-debe-salir"), `${m}: ${r.s}`);
    }
    assert.equal((await pedir("GET", "/api/nodo/%E0%A4%A")).s, 400);
    assert.equal((await pedir("DELETE", "/api/conexiones/__proto__")).s, 404);
    assert.equal((await pedir("GET", "/api/semana", { host: "malo.example" })).s, 403);
    assert.equal((await pedir("GET", "/api/semana", { "sec-fetch-site": "cross-site" })).s, 403);
    assert.equal((await pedir("POST", "/api/cartera/ejemplo", { origin: "https://malo.example" })).s, 403);
    const web = await pedir("GET", "/");
    assert.match(web.h["content-security-policy"], /script-src 'self';.*frame-ancestors 'none'/);
    assert.equal(web.h["x-content-type-options"], "nosniff");
  } finally {
    app.ui.stopAll();
    app.servidor.closeAllConnections();
    app.servidor.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("secretos: ni en el registro de actividad ni en la memoria", async () => {
  const eventos = await import("../eventos.mjs");
  const memoria = await import("../memoria.mjs");
  const clave = "password: " + "s3creta-de-prueba";
  assert.doesNotMatch(JSON.stringify(eventos.resumir({ texto: clave })), /s3creta/);
  assert.doesNotMatch(eventos.textoResultado({ content: [{ type: "text", text: clave }] }), /s3creta/);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "atalaya-seg-"));
  try {
    const n = cartera.crearNodo(root, { tipo: "proyecto", nombre: "P" });
    assert.throws(() => memoria.guardar(root, n, { titulo: "Acceso", texto: clave }), /contraseña/);
    assert.equal(memoria.listar(root, n).length, 0);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("al guardar la configuración de un plugin se reinicia su pantalla", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "atalaya-cfg-"));
  const dir = path.join(root, "plugins", "demo");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "atalaya-plugin.json"), JSON.stringify({ manifestVersion: 1, id: "demo", name: "Demo", version: "1.0.0", description: "x", author: { name: "t" }, mcp: { command: "node", args: ["x.mjs"] }, config: [{ key: "URL", type: "url" }], tools: [] }));
  fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({ enabled: true, values: {} }));
  const port = 4990 + Math.floor(Math.random() * 9);
  const app = crearServidor({ root, port });
  const paradas = [];
  app.ui.stop = (id) => { paradas.push(id); return true; };
  await new Promise((r) => app.servidor.listen(port, "127.0.0.1", r));
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/plugins/demo/config`, { method: "PUT", headers: { "x-atalaya": "1", "content-type": "application/json" }, body: JSON.stringify({ values: { URL: "https://ejemplo.example" } }) });
    assert.equal(r.status, 200);
    assert.deepEqual(paradas, ["demo"]);
  } finally {
    app.servidor.closeAllConnections?.();
    app.servidor.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
