// «Probar conexión» con login: sin navegador ni red.
import { test } from "node:test";
import assert from "node:assert/strict";
import { probarConexion } from "../dist/test-connection.js";

const correr = async ({ sessionToken = "", validos = [], login }) => {
  const salida = [];
  let logins = 0;
  const ok = await probarConexion({
    baseUrl: "https://ejemplo.atlassian.net", sessionToken,
    isValid: async (t) => validos.includes(t),
    login: async () => { logins++; return login(); },
    log: (l) => salida.push(l),
  });
  return { ok, logins, salida: salida.join("\n") };
};

test("sesión válida: no abre el navegador", async () => {
  const r = await correr({ sessionToken: "a", validos: ["a"], login: () => "x" });
  assert.deepEqual([r.ok, r.logins], [true, 0]);
});
test("sin sesión o caducada: inicia sesión y comprueba", async () => {
  for (const sessionToken of ["", "viejo"]) {
    const r = await correr({ sessionToken, validos: ["nuevo"], login: () => "nuevo" });
    assert.deepEqual([r.ok, r.logins], [true, 1]);
    assert.match(r.salida, /sesión iniciada/);
  }
});
test("login que falla: lo dice y no da OK", async () => {
  const r = await correr({ login: () => { throw new Error("ventana cerrada"); } });
  assert.equal(r.ok, false);
  assert.match(r.salida, /ventana cerrada/);
});
