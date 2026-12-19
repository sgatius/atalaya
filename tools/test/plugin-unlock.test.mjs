import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { matchPluginProcesses, stopPluginProcesses, renameRetry } from "../plugin-unlock.mjs";
import { readManual, validateManifest } from "../plugins.mjs";

const dir = "C:\\atalaya\\plugins\\figma";
const procs = [
  { pid: 1, cmd: "node C:/atalaya/bin/atalaya plugin run figma" },
  { pid: 2, cmd: "\"C:\\Program Files\\nodejs\\node.exe\" C:\\atalaya\\plugins\\figma/dist/index.js --atalaya-root C:\\atalaya" },
  { pid: 3, cmd: "node C:/atalaya/bin/atalaya plugin run figma-extra" },
  { pid: 4, cmd: "node C:\\atalaya\\plugins\\figmax\\dist\\index.js" },
  { pid: 5, cmd: "node C:\\atalaya\\plugins\\.staging\\figma-1-2\\x.js" },
  { pid: 6, cmd: "node C:/atalaya/bin/atalaya plugin run jira" },
  { pid: 7, cmd: "\"C:\\Program Files\\Microsoft VS Code\\Code.exe\" C:\\atalaya\\plugins\\figma\\" },
  { pid: 8, cmd: "git -C C:\\atalaya\\plugins\\figma\\ status" },
  { pid: 9, cmd: "cmd.exe /k cd C:\\atalaya\\plugins\\figma\\" },
  { pid: 10, cmd: "node C:\\otro\\script.js C:\\atalaya\\plugins\\figma\\x" },
  { pid: 99, cmd: "node C:\\atalaya\\plugins\\figma\\self.js" },
];

test("matchPluginProcesses: solo atalaya plugin run y node con script en la carpeta; nunca editores, git, terminales ni el propio", () => {
  assert.deepEqual(matchPluginProcesses(procs, { id: "figma", dir, selfPid: 99 }).map((p) => [p.pid, p.kind]), [[1, "run"], [2, "script"]]);
});

test("stopPluginProcesses: fuera de Windows no hace nada", () => {
  assert.deepEqual(stopPluginProcesses("figma", dir, { platform: "darwin" }), []);
  assert.deepEqual(stopPluginProcesses("figma", dir, { platform: "linux" }), []);
});

test("renameRetry: renombra y, fuera de Windows, no reintenta errores", () => {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), "unlock-"));
  fs.mkdirSync(path.join(t, "a"));
  renameRetry(path.join(t, "a"), path.join(t, "b"), { platform: "linux" });
  assert.ok(fs.existsSync(path.join(t, "b")));
  assert.throws(() => renameRetry(path.join(t, "nope"), path.join(t, "c"), { platform: "linux" }), (e) => e.code === "ENOENT");
  fs.rmSync(t, { recursive: true, force: true });
});

test("readManual: campo manual o MANUAL.md; null si no hay; no sale del plugin", () => {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), "manual-"));
  assert.equal(readManual(t, {}), null);
  fs.writeFileSync(path.join(t, "MANUAL.md"), "# M");
  assert.equal(readManual(t, {}), "# M");
  fs.writeFileSync(path.join(t, "GUIA.md"), "# G");
  assert.equal(readManual(t, { manual: "GUIA.md" }), "# G");
  assert.equal(readManual(t, { manual: "../x.md" }), null);
  fs.rmSync(t, { recursive: true, force: true });
});

test("validateManifest: manual debe ser ruta relativa existente", () => {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), "manual-v-"));
  const m = { manifestVersion: 1, id: "fake", name: "F", version: "1.0.0", mcp: { command: "node", args: [] }, tools: [{ name: "fake_x" }] };
  assert.throws(() => validateManifest({ ...m, manual: "../x.md" }, { dir: t }), /manual/);
  assert.throws(() => validateManifest({ ...m, manual: "MANUAL.md" }, { dir: t }), /no existe MANUAL.md/);
  fs.writeFileSync(path.join(t, "MANUAL.md"), "# M");
  assert.equal(validateManifest({ ...m, manual: "MANUAL.md" }, { dir: t }).manual, "MANUAL.md");
  fs.rmSync(t, { recursive: true, force: true });
});
