// Las paletas de la app: todas las del selector existen en el CSS y sus textos se leen (WCAG AA, 4,5:1).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const leer = (f) => fs.readFileSync(new URL(`../../app/web/src/${f}`, import.meta.url), "utf8");
const css = leer("temas.css").replace(/\/\*[\s\S]*?\*\//g, "");
const ts = leer("tema.ts");

const bloques = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, sel, cuerpo]) => ({ sel: sel.trim(), vars: Object.fromEntries([...cuerpo.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\s*;/gi)].map((m) => [m[1], m[2]])) }));
const delModo = (modo) => Object.assign({}, ...bloques.filter((b) => b.sel.split(",").some((s) => s.trim() === `[data-mode="${modo}"]`)).map((b) => b.vars));
const paletas = ["light", "dark"].flatMap((modo) => {
  const zona = new RegExp(`${modo}: \\[([\\s\\S]*?)\\n  \\]`).exec(ts)[1];
  return [...zona.matchAll(/id: "([\w-]+)"/g)].map(([, id], i) => ({ modo, id, porDefecto: i === 0 }));
});

const luz = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contraste = (a, b) => { const [x, y] = [luz(a), luz(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

test("hay varias paletas por modo", () => {
  for (const m of ["light", "dark"]) assert.ok(paletas.filter((p) => p.modo === m).length >= 3);
});

for (const p of paletas) test(`paleta ${p.id}: existe y se lee`, () => {
  const propio = bloques.find((b) => b.sel === `[data-mode="${p.modo}"][data-tema="${p.id}"]`);
  assert.ok(p.porDefecto || propio, "sin bloque en temas.css");
  const c = { ...delModo(p.modo), ...propio?.vars };
  const pares = ["text", "text-2", "muted", "accent", "grupo", "ok", "warn", "err"].flatMap((t) => [[t, "bg"], [t, "surface-solid"]]);
  for (const [t, f] of [...pares, ["accent-ink", "accent"], ["ok-ink", "ok"], ["err-ink", "err"]]) {
    const r = contraste(c[t], c[f]);
    assert.ok(r >= 4.5, `${t} sobre ${f}: ${r.toFixed(2)}`);
  }
});
