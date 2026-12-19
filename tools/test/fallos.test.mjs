// Sin red no se pide iniciar sesión: se dice que no se llega.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as cartera from "../cartera.mjs";
import * as conexiones from "../conexiones.mjs";
import * as espejo from "../espejo.mjs";
import * as gestion from "../gestion.mjs";

test("la sincronización distingue sin red de sin sesión", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "atalaya-fallos-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, "plugins", "gestor");
  fs.mkdirSync(dir, { recursive: true });
  const acciones = gestion.ACCIONES.map((a) => ({ name: "gestor_trabajo_" + a, description: a }));
  fs.writeFileSync(path.join(dir, "atalaya-plugin.json"), JSON.stringify({ manifestVersion: 1, id: "gestor", name: "G", version: "1.0.0", description: "x", author: { name: "t" }, mcp: { command: "node", args: ["x.mjs"] }, gestion: { contrato: 1, sistema: "demo", nombre: "Demo", contenedor: "espacio", ambitoPor: ["todo"] }, tools: acciones }));
  fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({ enabled: true, values: {} }));
  conexiones.guardar(root, "d", { sistema: "demo", nombre: "D" });
  const p = cartera.crearNodo(root, { tipo: "proyecto", nombre: "P", trabajo: { contenedor: "XY" } });
  const con = (sesion) => espejo.sincronizar(root, p.id, { llamar: async () => sesion });
  assert.match((await con({ valida: false, sinConexion: true, mensaje: "ENOTFOUND" })).error, /No se llega al sistema.*ENOTFOUND/);
  assert.match((await con({ valida: false })).error, /No hay sesión/);
});
