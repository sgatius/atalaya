// node --test tools/plugin-catalog.test.mjs — market (market/<id>) dentro de Atalaya: listado, origen con git, ficha,
// install/update desde market, inválidos no instalables.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as catalog from "../plugin-catalog.mjs";
import * as plugins from "../plugins.mjs";
import * as secrets from "../secrets.mjs";
import { sandbox, writePluginSource, writeMarketPlugin, gitWithUpstream, git } from "./plugins.fixtures.mjs";

function withMarket(over = {}, opts) {
  const root = sandbox();
  const dir = writeMarketPlugin(root, over, opts);
  return { root, dir };
}

test("entradas inválidas: se listan con error y no son instalables; sin PROMPT.md solo aviso", async () => {
  const root = sandbox();
  writeMarketPlugin(root, { id: "roto", tools: [] });
  writeMarketPlugin(root, { id: "ok" }, { prompt: false });
  fs.mkdirSync(path.join(root, "market", "vacio"));
  const c = catalog.getCatalog(root);
  const by = Object.fromEntries(c.plugins.map((p) => [p.id, p]));
  assert.match(by.roto.error, /tools/);
  assert.match(by.vacio.error, /falta atalaya-plugin.json/);
  assert.equal(by.ok.error, undefined);
  assert.match(by.ok.warnings[0], /PROMPT.md/);
  await assert.rejects(catalog.install(root, { id: "roto" }), (e) => e.code === "MANIFEST_INVALID" && e.status === 400);
  await assert.rejects(catalog.install(root, { id: "nope" }), (e) => e.code === "NOT_FOUND" && e.status === 404);
  assert.equal((await catalog.install(root, { id: "ok" })).id, "ok");
  assert.deepEqual(catalog.catalogForUpdates(root).plugins.map((p) => p.id).sort(), ["ok"]);
});

test("install: staging limpio, activado por defecto (unconfigured si falta config), ALREADY_INSTALLED", async () => {
  const { root } = withMarket();
  const p = await catalog.install(root, { id: "fake" });
  assert.equal(p.status, "unconfigured");
  assert.equal(p.enabled, true);
  assert.deepEqual(fs.readdirSync(path.join(root, "plugins/.staging")), []);
  await assert.rejects(catalog.install(root, { id: "fake" }), (e) => e.code === "ALREADY_INSTALLED" && e.status === 409);
});

test("install: BUILD_FAILED no deja restos y devuelve log; dist/ del market no se copia si hay build", async () => {
  const { root, dir } = withMarket({ build: ["echo compilando", "exit 3"] });
  fs.mkdirSync(path.join(dir, "dist"));
  await assert.rejects(catalog.install(root, { id: "fake" }), (e) => e.code === "BUILD_FAILED" && e.status === 500 && /compilando/.test(e.details.log));
  assert.ok(!fs.existsSync(path.join(root, "plugins/fake")));
  assert.deepEqual(fs.readdirSync(path.join(root, "plugins/.staging")), []);
  const m = JSON.parse(fs.readFileSync(path.join(dir, "atalaya-plugin.json"), "utf8"));
  m.build = ["node -e \"require('fs').writeFileSync('built', String(require('fs').existsSync('dist')))\""];
  fs.writeFileSync(path.join(dir, "atalaya-plugin.json"), JSON.stringify(m));
  await catalog.install(root, { id: "fake" });
  assert.equal(fs.readFileSync(path.join(root, "plugins/fake/built"), "utf8"), "false");
});

test("update desde market conserva config y secretos; remove con y sin purge", async () => {
  const { root } = withMarket();
  await catalog.install(root, { id: "fake" });
  plugins.setConfig(root, "fake", { values: { URL: "http://ok.local" }, secrets: { TOKEN: "valor-ficticio" } });
  plugins.enable(root, "fake");
  writeMarketPlugin(root, { version: "1.1.0" });
  assert.equal(plugins.getPlugin(root, "fake", { catalog: catalog.catalogForUpdates(root) }).updateAvailable, "1.1.0");
  const p = await catalog.update(root, "fake");
  assert.equal(p.version, "1.1.0");
  assert.equal(p.status, "active");
  assert.equal(p.fields.find((f) => f.key === "URL").value, "http://ok.local");
  assert.throws(() => catalog.remove(root, "fake"), (e) => e.code === "PLUGIN_ACTIVE" && e.status === 409, "activado: hay que desactivarlo antes");
  plugins.disable(root, "fake");
  catalog.remove(root, "fake");
  assert.ok(secrets.has("PLUGIN_FAKE_TOKEN", root), "sin purge conserva secretos");
  assert.equal(plugins.restartRequired(root), true);
  await catalog.install(root, { id: "fake" });
  plugins.disable(root, "fake");
  assert.deepEqual(catalog.remove(root, "fake", { purgeSecrets: true }), { ok: true, purged: 1 });
  assert.ok(!secrets.has("PLUGIN_FAKE_TOKEN", root));
  assert.throws(() => catalog.remove(root, "fake"), (e) => e.status === 404);
});

test("install --path no copia .env ni node_modules", async () => {
  const root = sandbox();
  const src = writePluginSource(fs.mkdtempSync(path.join(os.tmpdir(), "atalaya-src-")));
  fs.writeFileSync(path.join(src, ".env"), "X=1\n");
  fs.mkdirSync(path.join(src, "node_modules/a"), { recursive: true });
  const p = await catalog.install(root, { path: src });
  assert.equal(p.id, "fake");
  assert.ok(!fs.existsSync(path.join(root, "plugins/fake/.env")));
  assert.ok(!fs.existsSync(path.join(root, "plugins/fake/node_modules")));
});

test("build con entorno de lista blanca (sin credenciales del usuario)", async () => {
  process.env.ATALAYA_TEST_CLOUD_SECRET = "no-debe-verse";
  process.env.npm_config_registry = "https://registry.example/";
  process.env.HTTPS_PROXY = "http://proxy.example:8080";
  try {
    const { root } = withMarket({ build: ["node -e \"require('fs').writeFileSync('env.json', JSON.stringify(process.env))\""] });
    await catalog.install(root, { id: "fake" });
    const env = JSON.parse(fs.readFileSync(path.join(root, "plugins/fake/env.json"), "utf8"));
    assert.equal(env.ATALAYA_TEST_CLOUD_SECRET, undefined);
    assert.equal(env.npm_config_registry, "https://registry.example/");
    assert.equal(env.HTTPS_PROXY, "http://proxy.example:8080");
    assert.ok(env.PATH);
    const extra = Object.keys(catalog.buildEnv({ PATH: "/b", AWS_SECRET_ACCESS_KEY: "x", GITHUB_TOKEN: "y", npm_config_registry: "r" }));
    assert.deepEqual(extra.sort(), ["PATH", "npm_config_audit", "npm_config_fund", "npm_config_registry"]);
  } finally { delete process.env.ATALAYA_TEST_CLOUD_SECRET; delete process.env.npm_config_registry; delete process.env.HTTPS_PROXY; }
});

