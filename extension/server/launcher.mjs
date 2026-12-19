// Lanzador de la extensión «Atalaya» para Claude Desktop (.mcpb).
// La extensión no lleva la pasarela dentro: la carga de la carpeta de Atalaya (así, actualizar Atalaya no obliga a
// reinstalar la extensión). La carpeta sale del campo «Carpeta de Atalaya» (ATALAYA_ROOT); si está vacío o no es una
// carpeta de Atalaya, se usa la del instalador, %USERPROFILE%\Atalaya. Por eso la misma extensión vale para todos
// cuando el admin la publica para la organización.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const fallar = (msg) => {
  process.stderr.write(`[atalaya] ${msg}\n`);
  process.exit(1);
};
const esAtalaya = (r) => !!r && !r.includes("${") && fs.existsSync(path.join(r, "gateway", "index.mjs"));

const configurada = String(process.env.ATALAYA_ROOT || "").trim();
const porDefecto = path.join(os.homedir(), "Atalaya");
const raiz = esAtalaya(configurada) ? configurada : esAtalaya(porDefecto) ? porDefecto : null;
if (!raiz) {
  fallar(configurada && !configurada.includes("${")
    ? `No encuentro Atalaya en ${configurada} ni en ${porDefecto}. Cambia la carpeta en Claude Desktop → Ajustes → Extensiones → Atalaya, o instala Atalaya con «Instalar Atalaya.cmd».`
    : `No encuentro Atalaya en ${porDefecto}. Instálalo con «Instalar Atalaya.cmd» o indica su carpeta en Claude Desktop → Ajustes → Extensiones → Atalaya.`);
}
if (!fs.existsSync(path.join(raiz, "node_modules", "@modelcontextprotocol", "sdk"))) fallar(`Atalaya no está instalado del todo en ${raiz} (faltan dependencias): vuelve a ejecutar el instalador.`);

process.env.ATALAYA_ROOT = raiz;
process.env.ATALAYA_LANZADOR = "extension";
process.env.ATALAYA_GATEWAY_AUTOSTART = "1";
await import(pathToFileURL(path.join(raiz, "gateway", "index.mjs")).href);
