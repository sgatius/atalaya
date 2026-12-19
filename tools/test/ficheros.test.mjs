// Datos que no se pierden: varios procesos escribiendo a la vez y ficheros dañados.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import * as cartera from "../cartera.mjs";
import * as conexiones from "../conexiones.mjs";
import * as raid from "../raid.mjs";
import { miSemana } from "../semana.mjs";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "atalaya-ficheros-"));
const borrar = (d) => fs.rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });

test("tres procesos escribiendo a la vez no pierden riesgos ni conexiones", async () => {
  const root = tmp();
  try {
    const n = cartera.crearNodo(root, { tipo: "proyecto", nombre: "P" });
    const codigo = `
      const [root, id, quien] = process.argv.slice(1);
      const raid = await import(${JSON.stringify(new URL("../raid.mjs", import.meta.url).href)});
      const con = await import(${JSON.stringify(new URL("../conexiones.mjs", import.meta.url).href)});
      for (let i = 0; i < 20; i++) { raid.guardar(root, id, { tipo: "riesgo", titulo: quien + i }); con.guardar(root, quien + "-" + i, { sistema: "jira", nombre: "x" }); }`;
    const codigos = await Promise.all(["a", "b", "c"].map((q) => new Promise((ok) => spawn(process.execPath, ["--input-type=module", "-e", codigo, root, n.id, q], { stdio: "inherit" }).on("close", ok))));
    assert.deepEqual(codigos, [0, 0, 0]);
    const entradas = raid.listar(root, n.id);
    assert.deepEqual([entradas.length, new Set(entradas.map((e) => e.id)).size, conexiones.lista(root).length], [60, 60, 60]);
  } finally { borrar(root); }
});

test("un fichero dañado no se sobrescribe ni tumba lo demás", () => {
  const root = tmp();
  try {
    const bueno = cartera.crearNodo(root, { tipo: "proyecto", nombre: "Bueno" });
    const malo = cartera.crearNodo(root, { tipo: "proyecto", nombre: "Malo" });
    raid.guardar(root, bueno.id, { tipo: "riesgo", titulo: "R" });
    const f = path.join(cartera.carteraDir(root), malo.ruta, "raid.json");
    fs.writeFileSync(f, "[ roto");
    const avisos = [];
    assert.equal(raid.listar(root, undefined, { avisos }).length, 1);
    assert.equal(avisos[0].proyecto, "Malo");
    assert.ok(miSemana(root).avisos.some((a) => /raid\.json/.test(a.aviso)));
    assert.throws(() => raid.guardar(root, malo.id, { tipo: "riesgo", titulo: "X" }), /raid\.json/);
    assert.equal(fs.readFileSync(f, "utf8"), "[ roto");

    fs.mkdirSync(path.dirname(conexiones.fichero(root)), { recursive: true });
    fs.writeFileSync(conexiones.fichero(root), "{ roto");
    assert.throws(() => conexiones.guardar(root, "n", { sistema: "jira", nombre: "x" }), /dañado/);
    assert.equal(fs.readFileSync(conexiones.fichero(root), "utf8"), "{ roto");
    assert.ok(cartera.cargar(root).errores.some((e) => /conexiones\.json/.test(e)));
  } finally { borrar(root); }
});
