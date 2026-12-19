#!/usr/bin/env node
// Todas las comprobaciones de una vez: pruebas del núcleo, tipos y compilación de la web, y pruebas de los plugins
// instalados (se ejecutan en plugins/<id>, que es donde están compilados). Sin red hacia sistemas reales.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const json = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
const resultados = [];

function paso(nombre, comando, cwd = RAIZ) {
  const r = spawnSync(comando, { cwd, shell: true, encoding: "utf8", maxBuffer: 50 * 1024 * 1024 });
  const ok = r.status === 0;
  resultados.push([nombre, ok]);
  console.log(`${ok ? "✔" : "✖"} ${nombre}`);
  if (!ok) console.log(`${r.stdout}\n${r.stderr}`.split("\n").slice(-40).join("\n"));
}

paso("Pruebas del núcleo", "npm test");
paso("Tipos de la web", "npx tsc --noEmit -p .", path.join(RAIZ, "app", "web"));
paso("Compilación de la web", "npm run build", path.join(RAIZ, "app", "web"));
for (const id of fs.readdirSync(path.join(RAIZ, "plugins"))) {
  const dir = path.join(RAIZ, "plugins", id);
  const pkg = json(path.join(dir, "package.json"));
  if (!pkg?.scripts?.test || /--test-connection/.test(pkg.scripts.test)) continue;
  const mercado = json(path.join(RAIZ, "market", id, "package.json"));
  if (mercado && mercado.version !== pkg.version) console.log(`  aviso: ${id} instalado ${pkg.version}, en el market ${mercado.version} (pm plugin update ${id})`);
  paso(`Plugin ${id}`, "npm test", dir);
}
const mal = resultados.filter(([, ok]) => !ok);
console.log(mal.length ? `\n${mal.length} comprobación(es) fallan.` : "\nTodo en verde.");
process.exit(mal.length ? 1 : 0);
