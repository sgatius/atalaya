// Sustituye a tools/permissions.mjs de Atalaya (que escribía .opencode/opencode.jsonc). En Atalaya los MCP de los plugins
// los arranca la pasarela (gateway/), que detecta sola qué plugins están activos: aquí solo se sincronizan las skills
// de los plugins activos en .claude/skills/plugin-<id>-<skill>/, para las sesiones de la pestaña Code (nivel 2).
// Los agentes de plugin (.claude/agents) quedan para la fase 1: su frontmatter de permisos es distinto al de opencode.
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./root.mjs";
import * as plugins from "./plugins.mjs";
import * as pa from "./plugin-agents.mjs";

export const SKILLS_DIR = ".claude/skills";

function copySkill(src, dst, body) {
  const tmp = `${dst}.tmp-${process.pid}`;
  fs.rmSync(tmp, { recursive: true, force: true });
  try {
    fs.cpSync(src, tmp, { recursive: true, filter: (s) => path.basename(s) !== "node_modules" });
    fs.writeFileSync(path.join(tmp, "SKILL.md"), body);
    fs.rmSync(dst, { recursive: true, force: true });
    fs.renameSync(tmp, dst);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** Deja en .claude/skills exactamente las skills `plugin-*` de los plugins activos. Devuelve { skills, removed, errors }. */
export function syncPermissions(root = ROOT) {
  const sDir = path.join(root, SKILLS_DIR);
  const want = new Map();
  const errors = {};
  for (const p of plugins.activePlugins(root)) {
    try {
      const m = plugins.readManifest(root, p.id);
      const dir = plugins.pluginDir(p.id, root);
      for (const s of (m.skills || []).filter(pa.safeRel)) {
        const name = pa.skillInstallName(m.id, s);
        const src = path.join(dir, s);
        want.set(name, { src, body: pa.renderSkill(fs.readFileSync(path.join(src, "SKILL.md"), "utf8"), name) });
      }
    } catch (e) {
      errors[p.id] = e.message;
    }
  }
  const removed = [];
  if (fs.existsSync(sDir)) {
    for (const f of fs.readdirSync(sDir)) {
      if (/^plugin-/.test(f) && !want.has(f)) {
        fs.rmSync(path.join(sDir, f), { recursive: true, force: true });
        removed.push(f);
      }
    }
  }
  for (const [name, s] of want) {
    try { copySkill(s.src, path.join(sDir, name), s.body); } catch (e) { errors[name] = e.message; }
  }
  return { skills: [...want.keys()], removed, errors };
}
