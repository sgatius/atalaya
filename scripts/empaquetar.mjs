// Genera el zip que se publica como versión: una copia limpia de lo que hay en el último commit (git archive), sin datos
// del PM ni configuración de cliente. Antes comprueba que no queda nada privado (scripts/publicable.mjs) y que el árbol
// de trabajo no tiene cambios sin guardar, para que el zip sea exactamente lo que hay en git.
//   npm run empaquetar            → dist/Atalaya-<versión>.zip
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const git = (...a) => execFileSync("git", a, { cwd: RAIZ, encoding: "utf8" }).trim();
const version = JSON.parse(fs.readFileSync(path.join(RAIZ, "package.json"), "utf8")).version;
const falla = (m) => { console.error(`✖ ${m}`); process.exit(1); };

if (git("status", "--porcelain")) falla("Hay cambios sin guardar: haz commit antes de empaquetar.");
const p = spawnSync(process.execPath, [path.join(RAIZ, "scripts", "publicable.mjs")], { cwd: RAIZ, stdio: "inherit" });
if (p.status !== 0) falla("Hay términos privados: no se empaqueta.");

fs.mkdirSync(path.join(RAIZ, "dist"), { recursive: true });
const destino = path.join(RAIZ, "dist", `Atalaya-${version}.zip`);
git("archive", "--format=zip", "--prefix=Atalaya/", "-o", destino, "HEAD");
const sha = crypto.createHash("sha256").update(fs.readFileSync(destino)).digest("hex");
console.log(`✔ ${destino}\n  versión ${version} · commit ${git("rev-parse", "--short", "HEAD")} · ${(fs.statSync(destino).size / 1024).toFixed(0)} KB\n  sha256 ${sha}`);
