import { test } from "node:test";
import assert from "node:assert/strict";
import { dia } from "../fechas.mjs";
import { cifras } from "../metricas.mjs";
import { evaluar } from "../raid.mjs";

test("«hoy» es el día local, también recién pasada la medianoche", () => {
  const t = new Date(2026, 2, 10, 0, 30).getTime();
  assert.equal(dia(t), "2026-03-10");
  assert.equal(evaluar({ estado: "abierto", fechaLimite: "2026-03-09" }, t).vencida, true);
});

test("bloqueada y en revisión por el nombre del estado, sin falsos positivos", () => {
  const de = (estadoNativo) => { const c = cifras([{ tipo: "historia", estado: "en-curso", estadoNativo, actualizado: new Date().toISOString() }]); return [c.bloqueadas, c.enRevision]; };
  for (const n of ["Blocked", "Bloqueada", "Con impedimento"]) assert.deepEqual(de(n), [1, 0], n);
  for (const n of ["En revisión", "Code Review", "IN_REVIEW", "CodeReview", "Revisión PM"]) assert.deepEqual(de(n), [0, 1], n);
  for (const n of ["Desbloqueada", "Unblocked", "Previsto", "Preview", "En curso"]) assert.deepEqual(de(n), [0, 0], n);
});
