// Tests de checkSession: sesión caducada (node --test dist/session.test.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkSession, isSessionExpiredError, SESSION_EXPIRED_MSG, SpError } from "./graph.js";

function fake(source: string | null, me: () => Promise<unknown>) {
  const st = { logouts: 0 };
  return { st, od: { sessionSource: async () => source, me, logout: async () => void st.logouts++ } };
}

test("sesión válida", async () => {
  const { od, st } = fake("browser", async () => ({ user: "U" }));
  assert.deepEqual(await checkSession(od), { session: true, source: "browser", me: { user: "U" } });
  assert.equal(st.logouts, 0);
});

test("sin sesión", async () => {
  const { od } = fake(null, async () => assert.fail("no debe llamar a me"));
  assert.equal((await checkSession(od)).session, false);
});

test("401 con sesión del navegador → expired y se descarta", async () => {
  const { od, st } = fake("browser", async () => { throw new SpError("SharePoint 401", 401, ""); });
  const r = await checkSession(od);
  assert.equal(r.session, false);
  assert.equal(r.expired, true);
  assert.equal(r.error, SESSION_EXPIRED_MSG);
  assert.equal(st.logouts, 1);
});

test("redirección al login → expired", async () => {
  const { od, st } = fake("browser", async () => { throw new Error("La sesión de SharePoint no es válida o ha caducado. Usa onedrive_login."); });
  assert.equal((await checkSession(od)).expired, true);
  assert.equal(st.logouts, 1);
});

test("403 con cookie manual → expired sin tocar config", async () => {
  const { od, st } = fake("manual", async () => { throw new SpError("SharePoint 403", 403, ""); });
  const r = await checkSession(od);
  assert.equal(r.expired, true);
  assert.match(r.error!, /configuración/);
  assert.equal(st.logouts, 0);
});

test("error de red → session:false sin borrar", async () => {
  const { od, st } = fake("browser", async () => { throw new Error("fetch failed"); });
  const r = await checkSession(od);
  assert.equal(r.session, false);
  assert.equal(r.expired, undefined);
  assert.equal(r.error, "fetch failed");
  assert.equal(st.logouts, 0);
});

test("403 accessDenied no es caducidad", () => {
  assert.equal(isSessionExpiredError(new SpError("x", 403, "accessDenied")), false);
  assert.equal(isSessionExpiredError(new SpError("x", 500, "")), false);
});
