// node --test tools/plugin-validate.test.mjs — validación única del market: reglas portadas de atalaya-plugins,
// secretos/ficheros prohibidos, PROMPT.md (aviso / error con --strict), versión creciente frente a --base y CLI.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { validatePlugin, validateMarket, marketIds } from "../plugin-validate.mjs";
import { sandbox, writeMarketPlugin, gitWithUpstream, git } from "./plugins.fixtures.mjs";

const ATALAYA = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "bin", "atalaya");

test("plugin válido; marketIds ignora _template, ocultas y ficheros", () => {
  const root = sandbox();
  writeMarketPlugin(root);
  fs.mkdirSync(path.join(root, "market", "_template", "x"), { recursive: true });
  fs.mkdirSync(path.join(root, "market", ".cache"));
  fs.writeFileSync(path.join(root, "market", "README.md"), "#");
  assert.deepEqual(marketIds(root), ["fake"]);
  assert.deepEqual(validatePlugin(root, "fake").warnings, ["falta MANUAL.md (manual de usuario que muestra el dashboard)"]);
  fs.writeFileSync(path.join(root, "market", "fake", "MANUAL.md"), "# Fake — Manual de usuario\n");
  const v = validatePlugin(root, "fake");
  assert.deepEqual(v.errors, []);
  assert.deepEqual(v.warnings, []);
  assert.equal(v.version, "1.0.0");
});

test("reglas portadas: description, author, runtime, tools, config.key en mayúsculas, requirements, agents/skills frontmatter", () => {
  const root = sandbox();
  const dir = writeMarketPlugin(root, { description: "", author: undefined, runtime: undefined, tools: [{ name: "x" }], config: [{ key: "url", type: "string" }], env: undefined, requirements: "no" }, { agents: true });
  fs.writeFileSync(path.join(dir, "agents", "helper.md"), "---\nmode: subagent\n---\nsin descripción\n");
  fs.writeFileSync(path.join(dir, "skills", "fake-usage", "SKILL.md"), "---\nname: otra\ndescription: d\n---\n");
  const e = validatePlugin(root, "fake").errors.join("\n");
  for (const re of [/description obligatoria/, /author\.name/, /runtime\.type/, /tools\[\]/, /MAYÚSCULAS/, /requirements/, /agents agents\/helper\.md: falta description/, /skills skills\/fake-usage: name/])
    assert.match(e, re);
});

test("secretos y ficheros prohibidos (sin mostrar valores); node_modules/dist se ignoran", () => {
  const root = sandbox();
  const dir = writeMarketPlugin(root);
  const fake = "glpat-" + "a".repeat(20);
  fs.writeFileSync(path.join(dir, "config.ts"), `const t = "${fake}";\n`);
  fs.writeFileSync(path.join(dir, ".env"), "X=1\n");
  fs.writeFileSync(path.join(dir, ".env.example"), "X=\n");
  fs.mkdirSync(path.join(dir, "node_modules", "a"), { recursive: true });
  fs.writeFileSync(path.join(dir, "node_modules", "a", "k.pem"), "x");
  const e = validatePlugin(root, "fake").errors;
  assert.ok(e.some((x) => /posible secreto en config\.ts/.test(x)));
  assert.ok(e.some((x) => /fichero prohibido: \.env$/.test(x)));
  assert.ok(!e.some((x) => /env\.example|k\.pem/.test(x)));
  assert.ok(!e.join(" ").includes(fake));
});

test("PROMPT.md: aviso; error con strict", () => {
  const root = sandbox();
  writeMarketPlugin(root, {}, { prompt: false });
  assert.deepEqual(validatePlugin(root, "fake").errors, []);
  assert.match(validatePlugin(root, "fake").warnings[0], /PROMPT\.md/);
  assert.match(validatePlugin(root, "fake", { strict: true }).errors[0], /PROMPT\.md/);
});

test("--base: cambios sin subir versión → error; subiendo → ok; plugin nuevo → ok", () => {
  const root = sandbox();
  const dir = writeMarketPlugin(root);
  gitWithUpstream(root);
  assert.deepEqual(validatePlugin(root, "fake", { base: "upstream/main" }).errors, [], "sin cambios");
  fs.writeFileSync(path.join(dir, "README.md"), "cambio");
  assert.match(validatePlugin(root, "fake", { base: "upstream/main" }).errors[0], /la versión no sube \(1\.0\.0 → 1\.0\.0\)/);
  writeMarketPlugin(root, { version: "1.0.1" });
  assert.deepEqual(validatePlugin(root, "fake", { base: "upstream/main" }).errors, []);
  git(root, "add", "-A"); git(root, "commit", "-qm", "sube");
  assert.deepEqual(validatePlugin(root, "fake", { base: "upstream/main" }).errors, []);
  writeMarketPlugin(root, { id: "nuevo" });
  assert.deepEqual(validatePlugin(root, "nuevo", { base: "upstream/main" }).errors, []);
  assert.equal(validateMarket(root, { base: "upstream/main" }).ok, true);
});

