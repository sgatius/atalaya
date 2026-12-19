// El lanzador de la extensión: carpeta configurada, o %USERPROFILE%\Atalaya si viene vacía o no es válida (extensión
// publicada por el admin para toda la organización). Se prueba con una carpeta Atalaya de mentira cuya pasarela solo
// dice con qué raíz y lanzador la han arrancado.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const LANZADOR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "extension", "server", "launcher.mjs");

function atalayaFalso(dir) {
  fs.mkdirSync(path.join(dir, "gateway"), { recursive: true });
  fs.mkdirSync(path.join(dir, "node_modules", "@modelcontextprotocol", "sdk"), { recursive: true });
  fs.writeFileSync(path.join(dir, "gateway", "index.mjs"), "process.stdout.write(JSON.stringify({ raiz: process.env.ATALAYA_ROOT, lanzador: process.env.ATALAYA_LANZADOR }));\n");
}

function lanzar(home, raizConfigurada) {
  const env = { ...process.env, USERPROFILE: home, HOME: home, ATALAYA_ROOT: raizConfigurada };
  const r = spawnSync(process.execPath, [LANZADOR], { env, encoding: "utf8", input: "" });
  let salida = null;
  try { salida = JSON.parse(r.stdout); } catch {}
  return { codigo: r.status, salida, error: r.stderr };
}

test("lanzador: usa la carpeta configurada y, si falta o no vale, %USERPROFILE%\\Atalaya", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "atalaya-home-"));
  const otra = path.join(home, "OtraCarpeta");
  atalayaFalso(otra);
  assert.deepEqual(lanzar(home, otra).salida, { raiz: otra, lanzador: "extension" });

  const porDefecto = path.join(home, "Atalaya");
  const sinAtalaya = lanzar(home, "");
  assert.equal(sinAtalaya.codigo, 1);
  assert.match(sinAtalaya.error, /No encuentro Atalaya/);

  atalayaFalso(porDefecto);
  for (const vacio of ["", "${user_config.carpeta}", path.join(home, "no-existe")]) {
    assert.equal(lanzar(home, vacio).salida?.raiz, porDefecto, `con «${vacio}» usa la carpeta por defecto`);
  }
});
