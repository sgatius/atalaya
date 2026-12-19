// Arranque automático de la web desde la pasarela: candado entre pasarelas, espera tras un fallo y ajuste local.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { EventEmitter } from "node:events";
import * as auto from "../app-auto.mjs";

const raiz = () => fs.mkdtempSync(path.join(os.tmpdir(), "atalaya-auto-"));
beforeEach(() => auto._reiniciar());

test("ajustes: días a partir de los que se avisa con color", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "atalaya-color-"));
  assert.deepEqual(auto.diasColor(root), { bloqueada: 7, parada: 28 });
  auto.guardarAjustes(root, { diasColorBloqueada: 3 });
  assert.deepEqual(auto.diasColor(root), { bloqueada: 3, parada: 28 });
  for (const mal of [{ diasColorBloqueada: 0 }, { diasColorParada: 13 }, { diasColorParada: "30" }, { diasColorBloqueada: 2.5 }, { diasColorBloqueada: null }]) assert.throws(() => auto.guardarAjustes(root, mal), /entre/);
  assert.deepEqual(auto.diasColor(root), { bloqueada: 3, parada: 28 }, "un valor no válido no cambia nada");
  fs.writeFileSync(path.join(root, ".pm", "ajustes.json"), JSON.stringify({ diasColorBloqueada: "x", diasColorParada: 60 }));
  assert.deepEqual(auto.diasColor(root), { bloqueada: 7, parada: 60 });
});

test("ajustes: por defecto arranca con Claude; se puede desactivar y se guarda en .pm", () => {
  const root = raiz();
  assert.equal(auto.leerAjustes(root).arrancarAppConClaude, true);
  assert.equal(auto.guardarAjustes(root, { arrancarAppConClaude: false }).arrancarAppConClaude, false);
  assert.equal(auto.leerAjustes(root).arrancarAppConClaude, false);
  assert.ok(fs.existsSync(path.join(root, ".pm", "ajustes.json")));
});

test("asegurarApp: no arranca si ya está viva; arranca una sola vez aunque haya varias pasarelas", async () => {
  const root = raiz();
  const arranques = [];
  const arrancar = (r) => { arranques.push(r); return new EventEmitter(); };
  assert.equal((await auto.asegurarApp(root, { viva: async () => true, arrancar })).estado, "viva");
  assert.equal(arranques.length, 0);

  let t = 1_000_000;
  const opts = { viva: async () => false, arrancar, ahora: () => t };
  assert.equal((await auto.asegurarApp(root, opts)).estado, "arrancada");
  assert.equal((await auto.asegurarApp(root, opts)).estado, "arrancando-otra", "la otra pasarela ve el candado");
  assert.equal(arranques.length, 1);
  t += 25_000; // el candado caduca
  assert.equal((await auto.asegurarApp(root, opts)).estado, "arrancada");
  assert.equal(arranques.length, 2);
});

test("asegurarApp: si el arranque falla, espera unos minutos antes de reintentar", async () => {
  const root = raiz();
  let t = 5_000_000;
  let hijo;
  const opts = { viva: async () => false, ahora: () => t, arrancar: () => (hijo = new EventEmitter()) };
  assert.equal((await auto.asegurarApp(root, opts)).estado, "arrancada");
  hijo.emit("exit", 1); // p. ej. el puerto lo ocupa otro programa
  t += 30_000;
  assert.equal((await auto.asegurarApp(root, opts)).estado, "en-espera");
  t += 5 * 60_000;
  assert.equal((await auto.asegurarApp(root, opts)).estado, "arrancada");
});
