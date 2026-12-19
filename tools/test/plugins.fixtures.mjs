// Fixtures compartidas por los tests de plugins: sandbox de Atalaya y plugin de prueba con un MCP falso (sin build).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

export function sandbox() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "atalaya-plugins-"));
  fs.mkdirSync(path.join(root, "projects"), { recursive: true });
  fs.writeFileSync(path.join(root, "projects", "registry.json"), JSON.stringify({ projects: [] }));
  return root;
}

export const FAKE_MCP = `#!/usr/bin/env node
// MCP stdio mínimo para tests: initialize, tools/list y --test-connection.
if (process.argv.includes("--test-connection")) {
  const url = process.env.FAKE_URL || "";
  console.log("url=" + url + " token=" + (process.env.FAKE_TOKEN || "") + " other=" + (process.env.PLUGIN_OTHER_TOKEN || "none"));
  process.exit(url.includes("ok") ? 0 : 2);
}
let buf = "";
process.stdin.on("data", (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf("\\n")) >= 0) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    const m = JSON.parse(line);
    if (m.id === undefined) continue;
    const result = m.method === "initialize" ? { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "fake", version: "1.0.0" } }
      : m.method === "tools/list" ? { tools: [{ name: "fake_ping", description: "ping", inputSchema: { type: "object" } }], env: { url: process.env.FAKE_URL || null, hasToken: !!process.env.FAKE_TOKEN, leaks: Object.keys(process.env).filter((k) => k.startsWith("PLUGIN_")) } }
      : {};
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: m.id, result }) + "\\n");
  }
});
`;

export function manifest(over = {}) {
  return {
    manifestVersion: 1, id: "fake", name: "Fake", version: "1.0.0", description: "Plugin de prueba", author: { name: "tests" },
    runtime: { type: "node", version: ">=18" },
    build: [],
    mcp: { transport: "stdio", command: "node", args: ["${pluginDir}/server.mjs"] },
    config: [
      { key: "URL", label: "URL", type: "url", required: true },
      { key: "TOKEN", label: "Token", type: "string", required: true, secret: true },
      { key: "RETRIES", label: "Reintentos", type: "number", default: 3 },
      { key: "DEBUG", label: "Debug", type: "boolean", default: false },
    ],
    env: { FAKE_URL: "URL", FAKE_TOKEN: "TOKEN", FAKE_RETRIES: "RETRIES" },
    test: { args: ["${pluginDir}/server.mjs", "--test-connection"], timeoutMs: 5000 },
    tools: [{ name: "fake_ping", description: "ping" }],
    tags: ["test"],
    ...over,
  };
}

/** Escribe un plugin fuente en `dir` (para instalar con --path o como catálogo local). */
export function writePluginSource(dir, over = {}) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "atalaya-plugin.json"), JSON.stringify(manifest(over), null, 2));
  fs.writeFileSync(path.join(dir, "server.mjs"), FAKE_MCP);
  return dir;
}

/** Instala directamente (sin catálogo) en <root>/plugins/<id>. */
export function installRaw(root, over = {}) {
  const m = manifest(over);
  writePluginSource(path.join(root, "plugins", m.id), over);
  return m.id;
}

export const FAKE_AGENT = `---
description: "Agente del plugin fake. Usa la skill fake-usage."
mode: primary
color: blue
model: github-copilot/claude-x
temperature: 0.2
---
Carga la skill \`fake-usage\` antes de usar las tools fake_*. No confundir con fake-usage-extra.
`;
export const FAKE_SKILL = `---
name: fake-usage
description: Cómo usar el MCP fake
---
# fake-usage
Usa fake_ping.
`;

/** Plugin fuente con agente (agents/fake.md y agents/helper.md) y skill (skills/fake-usage). */
export function writePluginWithAgents(dir, over = {}) {
  writePluginSource(dir, { agents: ["agents/fake.md", "agents/helper.md"], skills: ["skills/fake-usage"], artifacts: { dir: "fake-data" }, ...over });
  fs.mkdirSync(path.join(dir, "agents"), { recursive: true });
  fs.mkdirSync(path.join(dir, "skills", "fake-usage"), { recursive: true });
  fs.writeFileSync(path.join(dir, "agents", "fake.md"), FAKE_AGENT);
  fs.writeFileSync(path.join(dir, "agents", "helper.md"), "---\ndescription: Ayudante\nmode: subagent\n---\nHola\n");
  fs.writeFileSync(path.join(dir, "skills", "fake-usage", "SKILL.md"), FAKE_SKILL);
  return dir;
}

/** Plugin fuente en <root>/market/<id> (market de Atalaya). `prompt: true` añade PROMPT.md. */
export function writeMarketPlugin(root, over = {}, { prompt = true, agents = false } = {}) {
  const id = over.id || "fake";
  const dir = path.join(root, "market", id);
  (agents ? writePluginWithAgents : writePluginSource)(dir, over);
  if (prompt) fs.writeFileSync(path.join(dir, "PROMPT.md"), `# ${id}\n\nReceta de prueba.\n`);
  return dir;
}

/** git sin depender de la config global (identidad fija, rama main). */
export function git(cwd, ...args) {
  const r = spawnSync("git", ["-c", "user.name=tests", "-c", "user.email=tests@atalaya.local", "-c", "init.defaultBranch=main", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "tests", GIT_AUTHOR_EMAIL: "tests@atalaya.local", GIT_COMMITTER_NAME: "tests", GIT_COMMITTER_EMAIL: "tests@atalaya.local" } });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
}

/**
 * Convierte `root` en repo git con todo commiteado y crea un remoto `upstream` (bare) con ese estado en main
 * (simula Atalaya Core). Devuelve la ruta del bare. Configura user.name/email locales para los commits del servidor.
 */
export function gitWithUpstream(root) {
  git(root, "init", "-q", "-b", "main");
  git(root, "config", "user.name", "tests");
  git(root, "config", "user.email", "tests@atalaya.local");
  git(root, "config", "commit.gpgsign", "false");
  fs.writeFileSync(path.join(root, ".gitignore"), "plugins/\n.env\n");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "inicio");
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), "atalaya-core-"));
  git(bare, "init", "-q", "--bare", "-b", "main");
  git(root, "remote", "add", "upstream", bare);
  git(root, "push", "-q", "upstream", "main");
  git(root, "fetch", "-q", "upstream");
  return bare;
}
