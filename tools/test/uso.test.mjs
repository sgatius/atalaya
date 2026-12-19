import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as conexiones from "../conexiones.mjs";
import * as plugins from "../plugins.mjs";
import { rellenarUrl } from "../gestion.mjs";
import { porPersona } from "../metricas.mjs";

test("el plugin toma la URL de la conexión del equipo, sin pisar la que ya tuviera", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "atalaya-uso-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, "plugins", "gestor");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "atalaya-plugin.json"), JSON.stringify({ manifestVersion: 1, id: "gestor", name: "G", version: "1.0.0", description: "x", author: { name: "t" }, mcp: { command: "node", args: ["x.mjs"] }, config: [{ key: "BASE_URL", label: "URL", type: "url", required: true }], gestion: { contrato: 1, sistema: "demo", nombre: "D", contenedor: "e", ambitoPor: ["todo"] }, tools: [] }));
  fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({ enabled: true, values: {} }));
  assert.equal(rellenarUrl(root, "gestor"), false, "sin conexión no hay nada que poner");
  conexiones.guardar(root, "d", { sistema: "demo", nombre: "D", url: "https://equipo.example" });
  assert.equal(rellenarUrl(root, "gestor"), true);
  assert.equal(plugins.readConfig(root, "gestor").values.BASE_URL, "https://equipo.example");
  conexiones.guardar(root, "d", { sistema: "demo", nombre: "D", url: "https://otra.example" });
  assert.equal(rellenarUrl(root, "gestor"), false);
});

test("lo que requiere atención, contado por persona", () => {
  assert.deepEqual(porPersona([{ responsable: "Ana" }, { responsable: null }, { responsable: "Ana" }]), [{ nombre: "Ana", cuantas: 2 }, { nombre: null, cuantas: 1 }]);
});
