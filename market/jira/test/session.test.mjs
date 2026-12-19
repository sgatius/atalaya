// Sesión SSO dentro de Atalaya (.atalaya/jira/.session.json) y migración desde ~/.config (2.14.0).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

function sandbox() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "jira-session-"));
  const home = path.join(base, "home");
  const root = path.join(base, "atalaya");
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(root, { recursive: true });
  const saved = { HOME: process.env.HOME, APPDATA: process.env.APPDATA, USERPROFILE: process.env.USERPROFILE, ATALAYA_ROOT: process.env.ATALAYA_ROOT, F: process.env.JIRA_SESSION_FILE };
  process.env.HOME = home;
  process.env.USERPROFILE = home; // en Windows os.homedir() sale de aquí: sin esto se escribía en la carpeta real
  delete process.env.APPDATA;
  delete process.env.JIRA_SESSION_FILE;
  process.env.ATALAYA_ROOT = root;
  const restore = () => {
    for (const [k, v] of [["HOME", saved.HOME], ["APPDATA", saved.APPDATA], ["USERPROFILE", saved.USERPROFILE], ["ATALAYA_ROOT", saved.ATALAYA_ROOT], ["JIRA_SESSION_FILE", saved.F]]) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
    fs.rmSync(base, { recursive: true, force: true });
  };
  return { home, root, restore };
}

const cfg = () => import("../dist/config.js");
const legacy = (home, dir) => path.join(home, ".config", dir, "session.json");
const writeLegacy = (file, token) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify({ token })); };

test("la sesión vive en <atalayaRoot>/.atalaya/jira/.session.json con permisos 0600", async () => {
  const s = sandbox();
  try {
    const c = await cfg();
    assert.equal(c.sessionFilePath(), path.join(s.root, ".atalaya", "jira", ".session.json"));
    c.saveSessionToken("tok");
    assert.equal(c.loadSessionToken(), "tok");
    if (process.platform !== "win32") assert.equal(fs.statSync(c.sessionFilePath()).mode & 0o777, 0o600);
  } finally { s.restore(); }
});

test("migra desde ~/.config/atalaya-jira y borra la antigua", async () => {
  const s = sandbox();
  try {
    const c = await cfg();
    const old = legacy(s.home, "atalaya-jira");
    writeLegacy(old, "viejo");
    assert.equal(c.loadSessionToken(), "viejo");
    assert.ok(fs.existsSync(c.sessionFilePath()));
    assert.ok(!fs.existsSync(old));
    assert.ok(!fs.existsSync(path.dirname(old)));
  } finally { s.restore(); }
});

test("migra desde la carpeta anterior a 2.13.0 si no hay atalaya-jira", async () => {
  const s = sandbox();
  try {
    const c = await cfg();
    const [, older] = c.legacySessionFilePaths();
    assert.ok(older.startsWith(path.join(s.home, ".config")));
    writeLegacy(older, "anterior");
    assert.equal(c.loadSessionToken(), "anterior");
    assert.ok(!fs.existsSync(older));
  } finally { s.restore(); }
});

test("no pisa una sesión nueva existente; JIRA_SESSION_FILE la sobrescribe", async () => {
  const s = sandbox();
  try {
    const c = await cfg();
    c.saveSessionToken("nuevo");
    writeLegacy(legacy(s.home, "atalaya-jira"), "viejo");
    assert.equal(c.loadSessionToken(), "nuevo");
    const custom = path.join(s.root, "otra.json");
    process.env.JIRA_SESSION_FILE = custom;
    assert.equal(c.sessionFilePath(), custom);
  } finally { s.restore(); }
});
