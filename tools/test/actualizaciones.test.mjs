import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { comprobar, repositorio } from "../actualizaciones.mjs";
import { guardarAjustes } from "../app-auto.mjs";

const raiz = (extra = {}) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "atalaya-act-"));
  fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "atalaya", version: "0.1.0", ...extra }));
  return root;
};
const respuesta = (tag, extra = {}) => async () => ({ ok: true, status: 200, json: async () => ({ tag_name: tag, html_url: "https://github.com/u/r/releases/tag/" + tag, body: "Novedades", ...extra }) });
const T0 = Date.parse("2026-12-17T10:00:00Z");

test("sin repositorio no consulta nada", async (t) => {
  const root = raiz(); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  let llamadas = 0;
  const r = await comprobar(root, { pedir: async () => { llamadas++; }, env: {} });
  assert.deepEqual([r.activo, r.hay, llamadas], [false, false, 0]);
  assert.equal(repositorio(root, { ATALAYA_REPOSITORIO: "../mal" }), null, "solo usuario/repo");
});

test("avisa si la publicada es más nueva; con la misma o una anterior, no", async (t) => {
  const root = raiz({ atalaya: { actualizaciones: "u/r" } }); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  let r = await comprobar(root, { pedir: respuesta("v0.2.0"), ahora: T0, env: {} });
  assert.deepEqual([r.activo, r.actual, r.ultima, r.hay, r.url, r.notas], [true, "0.1.0", "0.2.0", true, "https://github.com/u/r/releases/tag/v0.2.0", "Novedades"]);
  r = await comprobar(root, { pedir: respuesta("v0.1.0"), ahora: T0, forzar: true, env: {} });
  assert.equal(r.hay, false);
  r = await comprobar(root, { pedir: respuesta("v0.0.9"), ahora: T0, forzar: true, env: {} });
  assert.equal(r.hay, false);
});

test("guarda 6 horas el resultado; sin red se calla y reintenta en una hora", async (t) => {
  const root = raiz({ atalaya: { actualizaciones: "u/r" } }); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  let llamadas = 0;
  const cuenta = (tag) => async (...a) => { llamadas++; return respuesta(tag)(...a); };
  await comprobar(root, { pedir: cuenta("v0.2.0"), ahora: T0, env: {} });
  const r = await comprobar(root, { pedir: cuenta("v0.3.0"), ahora: T0 + 5 * 3600e3, env: {} });
  assert.deepEqual([llamadas, r.ultima], [1, "0.2.0"], "dentro de las 6 horas no vuelve a preguntar");
  const sinRed = async () => { llamadas++; throw new Error("sin red"); };
  const caido = await comprobar(root, { pedir: sinRed, ahora: T0 + 7 * 3600e3, env: {} });
  assert.deepEqual([caido.hay, caido.ultima], [true, "0.2.0"], "mantiene lo último que supo");
  await comprobar(root, { pedir: sinRed, ahora: T0 + 7.5 * 3600e3, env: {} });
  assert.equal(llamadas, 2, "tras un fallo espera una hora");
});

test("se puede desactivar y rechaza enlaces que no sean http(s)", async (t) => {
  const root = raiz({ atalaya: { actualizaciones: "u/r" } }); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const peligro = await comprobar(root, { pedir: respuesta("v0.2.0", { html_url: "javascript:alert(1)" }), ahora: T0, env: {} });
  assert.ok(!peligro.url, "un enlace javascript: se descarta");
  guardarAjustes(root, { avisarActualizaciones: false });
  assert.equal((await comprobar(root, { pedir: respuesta("v9.9.9"), ahora: T0, forzar: true, env: {} })).activo, false);
});
