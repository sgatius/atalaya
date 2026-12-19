// Pruebas del núcleo de plugins copiado de Atalaya. Las marcadas [solo Atalaya] cubren funciones que Atalaya no tiene (CLI bin/atalaya, origen comunidad/equipo vía git, creador de plugins) o que en Windows requieren privilegios (symlinks).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import * as plugins from "../plugins.mjs";
import * as secrets from "../secrets.mjs";
import { sandbox, installRaw, manifest } from "./plugins.fixtures.mjs";

const ATALAYA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "bin", "atalaya");
const TOKEN = "valor-ficticio-123";

test("validateManifest: válido, errores por campo, id ≠ carpeta, versión mayor", () => {
  assert.equal(plugins.validateManifest(manifest()).id, "fake");
  assert.throws(() => plugins.validateManifest(manifest({ id: "Bad", version: "1" })), (e) => e.code === "MANIFEST_INVALID" && !!e.details.fields.id && !!e.details.fields.version);
  assert.throws(() => plugins.validateManifest(manifest({ config: [{ key: "X", type: "number", secret: true }] })), (e) => e.code === "MANIFEST_INVALID");
  assert.throws(() => plugins.validateManifest(manifest(), { dirName: "otro" }), (e) => e.code === "ID_MISMATCH");
  assert.throws(() => plugins.validateManifest(manifest({ manifestVersion: 9 })), /actualiza Atalaya/);
  assert.throws(() => plugins.validateManifest(manifest({ runtime: { type: "python" } })), (e) => e.code === "UNSUPPORTED_RUNTIME");
});

test("ids reservados: incluye las rutas fijas de /api/plugins (market, catalog, create, install)", () => {
  for (const id of ["market", "catalog", "create", "install", "atalaya"])
    assert.throws(() => plugins.validateManifest(manifest({ id })), (e) => e.code === "MANIFEST_INVALID" && /reservado/.test(e.details.fields.id), id);
});

test("semver", () => {
  assert.ok(plugins.satisfies("20.1.0", ">=20"));
  assert.ok(!plugins.satisfies("18.0.0", ">=20"));
  assert.ok(plugins.satisfies("1.4.0", "^1.2.0"));
  assert.ok(!plugins.satisfies("2.0.0", "^1.2.0"));
  assert.ok(plugins.satisfies("0.1.0", ">=0.1.0 <1"));
  assert.equal(plugins.compareVersions("1.10.0", "1.9.9"), 1);
});

test("estado: unconfigured → inactive → active; enable bloqueado sin obligatorios", () => {
  const root = sandbox();
  installRaw(root);
  let p = plugins.getPlugin(root, "fake");
  assert.equal(p.status, "unconfigured");
  assert.deepEqual(p.missing, ["URL", "TOKEN"]);
  assert.throws(() => plugins.enable(root, "fake"), (e) => e.status === 409 && e.code === "NOT_CONFIGURED");
  p = plugins.setConfig(root, "fake", { values: { URL: "http://ok.local" }, secrets: { TOKEN } });
  assert.equal(p.status, "inactive");
  p = plugins.enable(root, "fake");
  assert.equal(p.status, "active");
  assert.equal(p.restartRequired, true);
  assert.equal(plugins.list(root).restartRequired, true);
  plugins.restartAck(root);
  assert.equal(plugins.list(root).restartRequired, false);
  assert.equal(plugins.disable(root, "fake").status, "inactive");
});

test("setConfig: errores por campo, secretos al .env con prefijo y nunca en la respuesta ni en config.json", () => {
  const root = sandbox();
  installRaw(root);
  assert.throws(() => plugins.setConfig(root, "fake", { values: { URL: "nope", RETRIES: "x", TOKEN: "a", ZZ: 1 } }),
    (e) => e.status === 400 && ["URL", "RETRIES", "TOKEN", "ZZ"].every((k) => !!e.details.fields[k]));
  const p = plugins.setConfig(root, "fake", { values: { URL: "http://ok.local", RETRIES: "5", DEBUG: "true" }, secrets: { TOKEN } });
  assert.ok(!JSON.stringify(p).includes(TOKEN));
  assert.equal(p.fields.find((f) => f.key === "TOKEN").configured, true);
  assert.equal(p.fields.find((f) => f.key === "TOKEN").value, undefined);
  assert.equal(p.fields.find((f) => f.key === "RETRIES").value, 5);
  assert.ok(secrets.has("PLUGIN_FAKE_TOKEN", root));
  assert.ok(!fs.readFileSync(path.join(root, "plugins/fake/config.json"), "utf8").includes(TOKEN));
  // borrar el secreto de un plugin activo lo deja «sin configurar» (sigue activado: vuelve a activo al completarlo)
  plugins.enable(root, "fake");
  const q = plugins.setConfig(root, "fake", { unsetSecrets: ["TOKEN"] });
  assert.equal(q.status, "unconfigured");
  assert.equal(q.enabled, true);
});

test("childEnv: solo las claves del plugin, mapeadas por env", () => {
  const root = sandbox();
  installRaw(root);
  secrets.set("PLUGIN_OTHER_TOKEN", "de-otro", root);
  plugins.setConfig(root, "fake", { values: { URL: "http://ok.local" }, secrets: { TOKEN } });
  const { env } = plugins.childEnv(root, "fake", { base: { PATH: "/bin", HOME: "/h", SECRET_OF_HOST: "x" } });
  assert.deepEqual(env, { PATH: "/bin", HOME: "/h", FAKE_URL: "http://ok.local", FAKE_TOKEN: TOKEN, FAKE_RETRIES: "3" });
});

test("test(): ok/ko, salida redactada", async () => {
  const root = sandbox();
  installRaw(root);
  plugins.setConfig(root, "fake", { values: { URL: "http://ok.local" }, secrets: { TOKEN } });
  const ok = await plugins.test(root, "fake");
  assert.equal(ok.ok, true);
  assert.match(ok.output, /url=http:\/\/ok\.local token=\*\*\* other=none/);
  plugins.setConfig(root, "fake", { values: { URL: "http://ko.local" } });
  const ko = await plugins.test(root, "fake");
  assert.equal(ko.ok, false);
  assert.ok(!ko.output.includes(TOKEN));
});

test("estado error si falta el ejecutable compilado", () => {
  const root = sandbox();
  installRaw(root);
  fs.rmSync(path.join(root, "plugins/fake/server.mjs"));
  const p = plugins.getPlugin(root, "fake");
  assert.equal(p.status, "error");
  assert.match(p.error, /server\.mjs/);
});

