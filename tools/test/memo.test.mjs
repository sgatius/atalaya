import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { crearMemo } from "../memo.mjs";

test("memo: no recalcula hasta que cambia un fichero de datos", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "atalaya-memo-"));
  try {
    fs.mkdirSync(path.join(root, "cartera", "p", "espejo"), { recursive: true });
    const f = path.join(root, "cartera", "p", "espejo", "elementos.json");
    fs.writeFileSync(f, "[]");
    const memo = crearMemo(root);
    let n = 0;
    const pedir = () => memo("x", () => ++n);
    assert.deepEqual([pedir(), pedir()], [1, 1]);
    fs.writeFileSync(f, "[1]");
    assert.deepEqual([pedir(), pedir()], [2, 2]);
    fs.rmSync(f);
    assert.equal(pedir(), 3);
    fs.mkdirSync(path.join(root, ".pm"));
    fs.writeFileSync(path.join(root, ".pm", "ajustes.json"), "{}");
    assert.deepEqual([pedir(), pedir()], [4, 4], "los días de color están en los ajustes");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
