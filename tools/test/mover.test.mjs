// Mover, renombrar, mandar a la papelera y restaurar conservan todo lo que hay dentro.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as cartera from "../cartera.mjs";
import * as conexiones from "../conexiones.mjs";
import * as raid from "../raid.mjs";
import * as memoria from "../memoria.mjs";
import * as actas from "../actas.mjs";
import * as espejo from "../espejo.mjs";

test("el contenido viaja con el nodo", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "atalaya-mover-"));
  try {
    const g = cartera.crearNodo(root, { tipo: "grupo", nombre: "G" });
    const p = cartera.crearNodo(root, { tipo: "proyecto", nombre: "P" });
    raid.guardar(root, p.id, { tipo: "riesgo", titulo: "R" });
    memoria.guardar(root, p, { titulo: "N", texto: "t" });
    actas.guardar(root, p.id, { titulo: "A", texto: "t" });
    const cuenta = () => { const n = cartera.cargar(root).nodos.get(p.id); return [raid.listar(root, p.id).length, memoria.listar(root, n).length, actas.listar(root, p.id).length]; };
    cartera.moverNodo(root, p.id, g.id);
    assert.deepEqual(cuenta(), [1, 1, 1]);
    cartera.actualizarNodo(root, p.id, { nombre: "Otro nombre" });
    assert.deepEqual(cuenta(), [1, 1, 1]);
    const { entrada } = cartera.eliminarNodo(root, g.id, { conHijos: true });
    cartera.restaurarNodo(root, entrada);
    assert.deepEqual(cuenta(), [1, 1, 1]);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("una sincronización que falla tras mover el proyecto no recrea la carpeta antigua", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "atalaya-mover-"));
  try {
    conexiones.guardar(root, "j", { sistema: "jira", nombre: "J" });
    const g = cartera.crearNodo(root, { tipo: "grupo", nombre: "G" });
    const p = cartera.crearNodo(root, { tipo: "proyecto", nombre: "P", trabajo: { contenedor: "XY" } });
    const vieja = path.join(cartera.carteraDir(root), p.ruta);
    const dir = path.join(root, "plugins", "x");
    fs.mkdirSync(dir, { recursive: true });
    const pendiente = espejo.sincronizar(root, p.id, { llamar: async () => { throw new Error("sin red"); } });
    cartera.moverNodo(root, p.id, g.id);
    await pendiente;
    assert.equal(fs.existsSync(vieja), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
