// pm_abrir_app sin abrir ventanas: el arranque, el navegador y la comprobación de la app se sustituyen por dobles.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { crearPmCore, HERRAMIENTAS } from "../pm-core.mjs";
import * as cartera from "../../tools/cartera.mjs";

function raiz() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "atalaya-pmcore-"));
  cartera.crearEjemplo(root);
  return root;
}
const texto = (r) => r.content.map((c) => c.text).join("\n");

test("pm_abrir_app: si la app ya está en marcha, solo abre el navegador (y la ficha del nodo pedido)", async () => {
  const root = raiz();
  const llamadas = { arrancar: 0, abrir: [] };
  const pm = crearPmCore({ root, deps: { viva: async () => true, arrancar: () => llamadas.arrancar++, abrir: (u) => llamadas.abrir.push(u) } });
  assert.ok(HERRAMIENTAS.some((h) => h.name === "pm_abrir_app"));
  assert.match(texto(await pm.llamar("pm_abrir_app", {})), /He abierto la app Atalaya/);
  await pm.llamar("pm_abrir_app", { nodo: "nor" });
  assert.equal(llamadas.arrancar, 0);
  assert.deepEqual(llamadas.abrir, ["http://127.0.0.1:4810", "http://127.0.0.1:4810/#/nodo/alfa-norte"]);
  const mal = await pm.llamar("pm_abrir_app", { nodo: "zzz" });
  assert.equal(mal.isError, true);
  assert.equal(llamadas.abrir.length, 2, "no abre nada si el nodo no existe");
});

test("pm_abrir_app: si no está en marcha la arranca, espera a que responda y abre; si no llega, lo explica", async () => {
  const root = raiz();
  let viva = false;
  const llamadas = { arrancar: [], abrir: [] };
  const pm = crearPmCore({ root, deps: { esperaMs: 1, intentos: 5, viva: async () => viva, arrancar: (r) => { llamadas.arrancar.push(r); viva = true; }, abrir: (u) => llamadas.abrir.push(u) } });
  assert.match(texto(await pm.llamar("pm_abrir_app", {})), /He arrancado la app Atalaya/);
  assert.deepEqual(llamadas.arrancar, [root]);
  assert.equal(llamadas.abrir.length, 1);

  const nunca = crearPmCore({ root, deps: { esperaMs: 1, intentos: 3, viva: async () => false, arrancar: () => {}, abrir: () => assert.fail("no debe abrir") } });
  const r = await nunca.llamar("pm_abrir_app", {});
  assert.equal(r.isError, true);
  assert.match(texto(r), /No se ha podido arrancar.*app --abrir/s);
});
