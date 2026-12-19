// Registro de Atalaya en la configuración de Claude Desktop, siempre sobre carpetas temporales (nunca la real).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as cd from "../claude-desktop.mjs";

function entorno() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "atalaya-claude-"));
  const localAppData = path.join(base, "Local");
  const appData = path.join(base, "Roaming");
  fs.mkdirSync(localAppData, { recursive: true });
  fs.mkdirSync(appData, { recursive: true });
  return { base, opts: { localAppData, appData, home: base, plataforma: "win32" } };
}
const leer = (f) => JSON.parse(fs.readFileSync(f, "utf8"));

test("sin Claude Desktop: no se encuentra y registrar falla con un mensaje claro", () => {
  const { opts } = entorno();
  assert.equal(cd.ficheroConfig(opts), null);
  assert.deepEqual(cd.estado({ root: "C:\\Atalaya", ...opts }), { encontrado: false, registrado: false });
  assert.throws(() => cd.registrar({ root: "C:\\Atalaya", ...opts }), (e) => e.status === 404 && /No se encuentra Claude Desktop/.test(e.message));
  assert.deepEqual(cd.quitar(opts), { fichero: null, cambiado: false });
});

test("instalación de la tienda: conserva todo, hace copia, es idempotente y se puede quitar", () => {
  const { opts } = entorno();
  const dir = path.join(opts.localAppData, "Claude-Data", "claude_abc123");
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, cd.FICHERO);
  const original = { preferences: { sidebarMode: "x" }, coworkUserFilesPath: "C:\\x", mcpServers: { otro: { command: "uvx", args: ["algo"], env: { TOKEN: "secreto" } } } };
  fs.writeFileSync(f, "\uFEFF" + JSON.stringify(original));
  fs.mkdirSync(path.join(opts.appData, "Claude"), { recursive: true }); // también existe la clásica: gana la de la tienda
  assert.equal(cd.ficheroConfig(opts).ruta, f);

  const r = cd.registrar({ root: "C:\\Users\\pm\\Atalaya", nodeExe: "C:\\node\\node.exe", ...opts });
  assert.equal(r.cambiado, true);
  assert.ok(r.copia && fs.existsSync(r.copia), "copia de seguridad");
  const j = leer(f);
  assert.deepEqual(j.preferences, original.preferences);
  assert.equal(j.coworkUserFilesPath, "C:\\x");
  assert.deepEqual(j.mcpServers.otro, original.mcpServers.otro, "no toca otros servidores");
  assert.deepEqual(j.mcpServers["atalaya"], {
    command: "C:\\node\\node.exe",
    args: ["--no-warnings", path.join("C:\\Users\\pm\\Atalaya", "gateway", "index.mjs")],
    env: { ATALAYA_ROOT: "C:\\Users\\pm\\Atalaya", ATALAYA_LANZADOR: "config" },
  });
  assert.equal(cd.registrar({ root: "C:\\Users\\pm\\Atalaya", nodeExe: "C:\\node\\node.exe", ...opts }).cambiado, false, "idempotente");

  const e = cd.estado({ root: "c:\\users\\PM\\ATALAYA", ...opts });
  assert.equal(e.registrado, true);
  assert.equal(e.estaCarpeta, true, "sin distinguir mayúsculas");
  assert.equal(e.otrosServidores, 1);
  assert.ok(!JSON.stringify(e).includes("secreto"), "el estado no expone otros servidores");
  assert.equal(cd.estado({ root: "D:\\otra", ...opts }).estaCarpeta, false);

  assert.equal(cd.quitar(opts).cambiado, true);
  assert.deepEqual(leer(f).mcpServers, original.mcpServers);
  assert.equal(cd.quitar(opts).cambiado, false);
});

test("instalación clásica sin fichero: se crea; con JSON roto no se toca", () => {
  const { opts } = entorno();
  fs.mkdirSync(path.join(opts.appData, "Claude"), { recursive: true });
  const f = path.join(opts.appData, "Claude", cd.FICHERO);
  assert.equal(cd.ficheroConfig(opts).tipo, "clasica");
  const r = cd.registrar({ root: "C:\\Atalaya", nodeExe: "node.exe", ...opts });
  assert.equal(r.copia, null, "no había nada que copiar");
  assert.ok(leer(f).mcpServers["atalaya"]);
  fs.writeFileSync(f, "{ esto no es json");
  assert.throws(() => cd.registrar({ root: "C:\\Atalaya", ...opts }), (e) => e.status === 409 && /no es JSON válido/.test(e.message));
  assert.equal(fs.readFileSync(f, "utf8"), "{ esto no es json", "intacto");
  assert.match(cd.estado({ root: "C:\\Atalaya", ...opts }).error, /no es JSON válido/);
});
