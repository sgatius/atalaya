// Almacén único de secretos de Atalaya: <root>/.env (ignorado por git, 0600). Contrato secrets-env v1.
// Único módulo que lee/escribe el .env. NO exporta ninguna operación que devuelva valores salvo `pick`, que solo
// debe usarse para inyectarlos en procesos hijo (nunca en respuestas de API, --json ni logs).
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./root.mjs";
import { SECRET_PATTERNS } from "./secret-patterns.mjs";

const KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

export const envPath = (root = ROOT) => path.join(root, ".env");

/** `PLUGIN_<ID>_<KEY>` con id en mayúsculas y `-` → `_`. */
export const pluginKey = (id, key) => `PLUGIN_${String(id).toUpperCase().replace(/-/g, "_")}_${String(key).toUpperCase().replace(/-/g, "_")}`;
export const pluginPrefix = (id) => `PLUGIN_${String(id).toUpperCase().replace(/-/g, "_")}_`;

function unquote(raw) {
  let v = raw.trim();
  if (v.startsWith('"')) {
    const end = v.lastIndexOf('"');
    v = end > 0 ? v.slice(1, end) : v.slice(1);
    return v.replace(/\\n/g, "\n").replace(/\\"/g, '"').replace(/\\\\/g, "\\");
  }
  if (v.startsWith("'")) { const end = v.lastIndexOf("'"); return end > 0 ? v.slice(1, end) : v.slice(1); }
  const hash = v.search(/\s#/);
  return (hash >= 0 ? v.slice(0, hash) : v).trim();
}

/** Parsea texto dotenv conservando todas las líneas: [{ raw, key?, value? }]. */
export function parse(text) {
  return String(text || "").split(/\r?\n/).map((raw) => {
    const m = raw.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/);
    return m ? { raw, key: m[1], value: unquote(m[2]) } : { raw };
  });
}

export function quote(value) {
  const v = String(value);
  if (v === "" || /[\s#"'\\=]/.test(v) || /\n/.test(v)) return `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n")}"`;
  return v;
}

const read = (root) => (fs.existsSync(envPath(root)) ? parse(fs.readFileSync(envPath(root), "utf8")) : []);

function write(root, lines) {
  const file = envPath(root);
  let text = lines.map((l) => l.raw).join("\n");
  if (text && !text.endsWith("\n")) text += "\n";
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, text, { mode: 0o600 });
  fs.chmodSync(tmp, 0o600);
  fs.renameSync(tmp, file);
}

const check = (key) => { if (!KEY_RE.test(String(key || ""))) throw new Error(`Clave de secreto no válida: ${key}`); };

export function has(key, root = ROOT) {
  return read(root).some((l) => l.key === key && l.value !== "");
}

export function set(key, value, root = ROOT) {
  check(key);
  if (value === undefined || value === null) throw new Error(`Valor vacío para ${key}`);
  const lines = read(root).filter((l, i, a) => !(l.raw === "" && i === a.length - 1));
  const raw = `${key}=${quote(value)}`;
  const i = lines.findIndex((l) => l.key === key);
  if (i >= 0) { lines[i] = { raw, key, value: String(value) }; for (let j = lines.length - 1; j > i; j--) if (lines[j].key === key) lines.splice(j, 1); }
  else lines.push({ raw, key, value: String(value) });
  write(root, lines);
}

export function unset(key, root = ROOT) {
  const lines = read(root);
  const next = lines.filter((l) => l.key !== key);
  if (next.length !== lines.length) write(root, next);
  return next.length !== lines.length;
}

/** Borra todas las claves con un prefijo (p.ej. PLUGIN_JENKINS_). Devuelve los nombres borrados. */
export function unsetPrefix(prefix, root = ROOT) {
  const lines = read(root);
  const removed = lines.filter((l) => l.key?.startsWith(prefix)).map((l) => l.key);
  if (removed.length) write(root, lines.filter((l) => !l.key?.startsWith(prefix)));
  return removed;
}

/** Valores para inyectar en procesos hijo. NUNCA devolver esto a la UI ni a --json. */
export function pick(keys, root = ROOT) {
  const want = new Set(keys);
  const out = {};
  for (const l of read(root)) if (l.key && want.has(l.key)) out[l.key] = l.value;
  return out;
}

/** Nombres de clave presentes (sin valores). */
export function keys(root = ROOT) {
  return read(root).filter((l) => l.key).map((l) => l.key);
}

/**
 * Filtro de secretos para texto que sale de procesos (toolbox: args, salida, logs): sustituye por «[REDACTED]» lo que
 * casa con los patrones del detector de memoria y los valores presentes en el .env (sin devolverlos nunca).
 */
export function redact(text, root = ROOT) {
  let out = String(text ?? "");
  for (const { re } of SECRET_PATTERNS) out = out.replace(new RegExp(re.source, re.flags.includes("g") ? re.flags : `${re.flags}g`), "[REDACTED]");
  // Límite deliberado: los valores del .env de menos de 6 caracteres NO se filtran (evita falsos positivos masivos con
  // valores cortos como "1", "true" o "dev"). Un secreto real de <6 caracteres no queda protegido por este filtro.
  for (const l of read(root)) if (l.key && l.value && String(l.value).length >= 6) out = out.split(String(l.value)).join("[REDACTED]");
  return out;
}
