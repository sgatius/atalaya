// Genera la extensión de Claude Desktop (.mcpb).
//   npm run ext:pack            → dist/atalaya.mcpb, con la carpeta de ESTA instalación como valor por defecto de
//                                 «Carpeta de Atalaya» (lo ejecuta el instalador).
//   npm run ext:pack -- --org   → dist/atalaya-org.mcpb, para que el admin de Claude Enterprise la publique para toda la
//                                 organización: la carpeta es opcional y, vacía, el lanzador usa %USERPROFILE%\Atalaya.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(AQUI, "..");
const SALIDA = path.join(RAIZ, "dist");
const ORG = process.argv.includes("--org");
const STAGING = path.join(SALIDA, ORG ? "extension-org" : "extension");
const version = JSON.parse(fs.readFileSync(path.join(RAIZ, "package.json"), "utf8")).version;

fs.rmSync(STAGING, { recursive: true, force: true });
fs.mkdirSync(path.join(STAGING, "server"), { recursive: true });
const manifest = JSON.parse(fs.readFileSync(path.join(AQUI, "manifest.json"), "utf8"));
manifest.version = version;
if (ORG) {
  manifest.user_config.carpeta.required = false;
  manifest.user_config.carpeta.description = "Déjalo vacío si instalaste Atalaya en la carpeta por defecto (C:\\Users\\<tu usuario>\\Atalaya). Si lo instalaste en otra, indícala aquí.";
} else {
  manifest.user_config.carpeta.default = RAIZ;
}
fs.writeFileSync(path.join(STAGING, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
fs.copyFileSync(path.join(AQUI, "server", "launcher.mjs"), path.join(STAGING, "server", "launcher.mjs"));
fs.copyFileSync(path.join(AQUI, "icon.png"), path.join(STAGING, "icon.png"));

const cli = path.join(RAIZ, "node_modules", "@anthropic-ai", "mcpb", "dist", "cli", "cli.js");
if (!fs.existsSync(cli)) { console.error("Falta @anthropic-ai/mcpb: ejecuta npm install en la carpeta de Atalaya"); process.exit(1); }
const mcpb = (...args) => spawnSync(process.execPath, [cli, ...args], { stdio: "inherit" });
if (mcpb("validate", path.join(STAGING, "manifest.json")).status !== 0) process.exit(1);
const destino = path.join(SALIDA, ORG ? "atalaya-org.mcpb" : "atalaya.mcpb");
fs.rmSync(destino, { force: true });
if (mcpb("pack", STAGING, destino).status !== 0 || !fs.existsSync(destino)) process.exit(1);
console.log(ORG
  ? `\nExtensión para la organización: ${destino}\nEl admin de Claude Enterprise la sube en la consola de administración (extensiones de escritorio propias) y los PM la instalan con un clic en Claude Desktop → Ajustes → Extensiones.`
  : `\nExtensión lista: ${destino}\nInstálala en Claude Desktop → Ajustes → Extensiones → Ajustes avanzados → «Instalar extensión…».`);
