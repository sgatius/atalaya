// node --test tools/secrets.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as secrets from "../secrets.mjs";

const sandbox = () => fs.mkdtempSync(path.join(os.tmpdir(), "atalaya-secrets-"));

test("parse: comillas, comentarios, export y # en línea", () => {
  const l = secrets.parse('# cabecera\nA=1\nexport B="con espacio # y hash"\nC=valor # comentario\nD=\'simple\'\n\nE=');
  const kv = Object.fromEntries(l.filter((x) => x.key).map((x) => [x.key, x.value]));
  assert.deepEqual(kv, { A: "1", B: "con espacio # y hash", C: "valor", D: "simple", E: "" });
  assert.equal(l[0].raw, "# cabecera");
});

test("set conserva orden y comentarios, reemplaza en sitio y crea con 0600", () => {
  const root = sandbox();
  fs.writeFileSync(path.join(root, ".env"), "# mío\nOTRA=x\n");
  secrets.set("PLUGIN_JENKINS_API_TOKEN", "valor uno", root);
  secrets.set("OTRA", "y", root);
  const text = fs.readFileSync(path.join(root, ".env"), "utf8");
  assert.equal(text, '# mío\nOTRA=y\nPLUGIN_JENKINS_API_TOKEN="valor uno"\n');
  const root2 = sandbox();
  secrets.set("K", "v", root2);
  // Windows no aplica permisos POSIX (fs.chmod solo cambia el bit de solo lectura): ahí no se comprueba el 0600.
  if (process.platform !== "win32") assert.equal(fs.statSync(path.join(root2, ".env")).mode & 0o777, 0o600);
  assert.deepEqual(fs.readdirSync(root2), [".env"], "sin temporales");
});

test("has/unset/unsetPrefix/pick", () => {
  const root = sandbox();
  secrets.set("PLUGIN_A_X", "1", root); secrets.set("PLUGIN_A_Y", "2", root); secrets.set("PLUGIN_AB_Z", "3", root);
  assert.ok(secrets.has("PLUGIN_A_X", root));
  assert.ok(!secrets.has("NOPE", root));
  assert.deepEqual(secrets.pick(["PLUGIN_A_X", "NOPE"], root), { PLUGIN_A_X: "1" });
  assert.deepEqual(secrets.unsetPrefix(secrets.pluginPrefix("a"), root), ["PLUGIN_A_X", "PLUGIN_A_Y"]);
  assert.ok(secrets.unset("PLUGIN_AB_Z", root));
  assert.deepEqual(secrets.keys(root), []);
});

test("pluginKey y round-trip de valores con caracteres especiales", () => {
  assert.equal(secrets.pluginKey("my-plug", "api-token"), "PLUGIN_MY_PLUG_API_TOKEN");
  const root = sandbox();
  const v = 'a"b\\c #d\ne';
  secrets.set("K", v, root);
  assert.deepEqual(secrets.pick(["K"], root), { K: v });
});

test("no hay API pública de lectura individual", () => {
  assert.equal(secrets.get, undefined);
  assert.throws(() => secrets.set("mal clave", "x", sandbox()));
});
