// CA-06: el plugin es agnóstico. Ningún fichero del plugin contiene nombres de cliente, equipo o proyecto concretos.
// Lista configurable: JIRA_FORBIDDEN_NAMES="a,b" (se suma a la lista por defecto).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SELF = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(SELF), "..");
// Nombres de cliente prohibidos (2.13.0) y de equipo/proyecto (2.11.0)
const DEFAULT = []; // los nombres reales se comprueban con scripts/publicable.mjs y su fichero local .terminos-privados
const NAMES = [...DEFAULT, ...(process.env.JIRA_FORBIDDEN_NAMES || "").split(",")].map((s) => s.trim().toLowerCase()).filter(Boolean);
const SKIP_DIRS = new Set(["node_modules", "dist", ".git"]);
const TEXT = /\.(ts|js|mjs|cjs|md|html|css|json|txt|ya?ml)$|^\.env(\..+)?$|^\.gitignore$/;

function files(dir) {
  const out = [];
  for (const e of readdirSync(dir)) {
    const p = path.join(dir, e);
    if (statSync(p).isDirectory()) {
      if (!SKIP_DIRS.has(e)) out.push(...files(p));
    } else if (p !== SELF && TEXT.test(e) && p !== path.join(ROOT, "config.json")) out.push(p); // config.json: la URL del usuario, en la copia instalada
  }
  return out;
}

test("sin nombres de cliente/equipo/proyecto en todo el plugin (salvo node_modules, dist y este test)", () => {
  const hits = [];
  for (const f of files(ROOT)) {
    const text = readFileSync(f, "utf8").toLowerCase();
    for (const n of NAMES) if (text.includes(n)) hits.push(`${path.relative(ROOT, f)}: «${n}»`);
  }
  assert.deepEqual(hits, []);
});
