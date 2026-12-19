// Antes de publicar: comprueba que el repositorio no lleva nada privado.
// Los términos privados (nombres de cliente, de proyectos, de la empresa, tu correo…) NO se versionan: están en el fichero
// local `.terminos-privados` (una expresión regular por línea; # para comentarios) o en la variable ATALAYA_TERMINOS_PRIVADOS
// (separados por «;»). Revisa lo versionado (git ls-files), los mensajes y autores de los commits y los nombres de fichero.
//   node scripts/publicable.mjs        → sale con 1 si encuentra algo
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const git = (...a) => execFileSync("git", a, { cwd: RAIZ, encoding: "utf8", maxBuffer: 1 << 28 });

const fichero = path.join(RAIZ, ".terminos-privados");
const lineas = [
  ...(fs.existsSync(fichero) ? fs.readFileSync(fichero, "utf8").split(/\r?\n/) : []),
  ...String(process.env.ATALAYA_TERMINOS_PRIVADOS || "").split(";"),
].map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));

if (!lineas.length) {
  console.log("No hay términos privados que comprobar (crea .terminos-privados). Se omite.");
  process.exit(0);
}
const reglas = lineas.map((l) => ({ texto: l, re: new RegExp(l, "i") }));
const hallazgos = [];
const mira = (donde, texto) => { for (const r of reglas) if (r.re.test(texto)) hallazgos.push(`${donde}: «${r.texto}»`); };

const ficheros = git("ls-files", "-z", "--cached", "--others", "--exclude-standard").split("\0").filter(Boolean);
for (const f of ficheros) {
  mira(`nombre ${f}`, f);
  if (/\.(png|ico|mcpb|zip|woff2?)$/.test(f)) continue;
  let t;
  try { t = fs.readFileSync(path.join(RAIZ, f), "utf8"); } catch { continue; }
  const l = t.split("\n").findIndex((x) => reglas.some((r) => r.re.test(x)));
  if (l >= 0) for (const r of reglas) if (r.re.test(t.split("\n")[l])) hallazgos.push(`${f}:${l + 1}: «${r.texto}»`);
  else for (const r of reglas) if (r.re.test(t)) hallazgos.push(`${f}: «${r.texto}»`);
}
let commits = "";
try { commits = git("log", "--all", "--format=%an <%ae>%n%cn <%ce>%n%B"); } catch {}
mira("historial de commits (autores y mensajes)", commits);
// También lo que hubo en versiones anteriores de los ficheros: borrarlo en un commit nuevo no lo quita de git
let antiguo = "";
try { antiguo = git("log", "--all", "-p", "--no-color", "--format=", "--", ".", ":(exclude)**package-lock.json"); } catch {}
mira("historial de ficheros (commits anteriores)", antiguo.split("\n").filter((l) => /^[+]/.test(l)).join("\n"));

const unicos = [...new Set(hallazgos)];
if (unicos.length) {
  console.log(`✖ ${unicos.length} coincidencia(s) con términos privados:\n${unicos.slice(0, 60).map((h) => `  ${h}`).join("\n")}`);
  process.exit(1);
}
console.log(`✔ Nada privado en ${ficheros.length} ficheros ni en el historial (${reglas.length} términos).`);
