// Raíz de Atalaya: la carpeta de trabajo (app + cartera + plugins). La fijan, por orden, ATALAYA_ROOT (la extensión de
// Claude Desktop la pasa desde su user_config) o la carpeta del propio código.
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = process.env.ATALAYA_ROOT
  ? path.resolve(process.env.ATALAYA_ROOT)
  : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const IS_WIN = process.platform === "win32";
export const expandHome = (p) => String(p).replace(/^~(?=$|[\\/])/, os.homedir());
export const toPosix = (p) => String(p).split(path.sep).join("/");

/** Carpeta de estado local (ignorada por git): eventos, fotos, contexto. */
export const pmDir = (root = ROOT) => path.join(root, ".pm");
