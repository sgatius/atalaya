// Llama a una herramienta del contrato de gestión de un plugin desde la app. El proceso del plugin se reutiliza mientras
// se usa (arrancarlo cuesta unos 300 ms) y se cierra al quedar libre. Se renueva si cambia su configuración, su versión
// o su sesión guardada (un login hecho desde cualquier sitio).
import fs from "node:fs";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import * as plugins from "./plugins.mjs";

const LIBRE_MS = 90000;
const vivos = new Map(); // "root|plugin" → { firma, listo: Promise<Client>, temporizador, enUso }

const mtime = (f) => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } };
const firmaDe = (root, plugin) => {
  const dir = plugins.pluginDir(plugin, root);
  return [mtime(path.join(dir, plugins.MANIFEST)), mtime(path.join(dir, "config.json")), mtime(path.join(root, ".env")), mtime(path.join(root, ".atalaya", plugin, ".session.json"))].join("|");
};

function soltar(clave) {
  const v = vivos.get(clave);
  if (!v) return Promise.resolve();
  vivos.delete(clave);
  clearTimeout(v.temporizador);
  return v.listo.then((c) => c.close()).catch(() => {});
}

/** Cierra el proceso reutilizado de un plugin (antes de actualizarlo o desinstalarlo), o todos. */
export function cerrarAdaptador(root, plugin) {
  return Promise.all([...vivos.keys()].filter((k) => !plugin || k === `${root}|${plugin}`).map(soltar));
}

function arrancar(root, plugin) {
  const { env, manifest } = plugins.childEnv(root, plugin);
  const { cmd, args, cwd } = plugins.commandOf(root, plugin, manifest);
  const client = new Client({ name: "atalaya-app", version: "1.0.0" });
  return client.connect(new StdioClientTransport({ command: cmd, args, cwd, env, stderr: "ignore" })).then(() => client);
}

export async function llamarAdaptador(root, plugin, herramienta, args = {}, { timeout = 60000 } = {}) {
  const clave = `${root}|${plugin}`;
  const firma = firmaDe(root, plugin);
  if (vivos.get(clave) && vivos.get(clave).firma !== firma) await soltar(clave);
  let v = vivos.get(clave);
  if (!v) {
    v = { firma, listo: arrancar(root, plugin), temporizador: null, enUso: 0 };
    vivos.set(clave, v);
    // Si no llega a arrancar, la siguiente llamada lo intenta de nuevo
    const este = v;
    v.listo.catch(() => { if (vivos.get(clave) === este) vivos.delete(clave); });
  }
  clearTimeout(v.temporizador);
  v.enUso++;
  try {
    const client = await v.listo;
    const r = await client.callTool({ name: herramienta, arguments: args }, undefined, { timeout });
    const texto = (r.content || []).map((c) => c.text || "").join("");
    if (r.isError) throw new Error(texto || `Error en ${herramienta}`);
    return JSON.parse(texto);
  } catch (e) {
    // Si el proceso ha fallado (no una respuesta de error de la herramienta), la próxima llamada arranca otro
    if (/closed|not connected|EPIPE|timed out/i.test(e.message)) await soltar(clave);
    throw e;
  } finally {
    if (--v.enUso === 0 && vivos.get(clave) === v) {
      v.temporizador = setTimeout(() => soltar(clave), LIBRE_MS);
      v.temporizador.unref?.();
    }
  }
}
