// «Cambios»: una petición de trabajo sobre documentación que Claude resuelve y el PM revisa. Viven en changes/<id>/
// (personales, fuera de git): change.json (estado), request.md (la petición) y, según el caso, jira/ (volcado de una
// issue), proposals/ (propuestas sobre issues, ver cambios-doc.mjs) o drafts.json (borradores en el espejo).
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./root.mjs";
import { escribirAtomico } from "./ficheros.mjs";

export const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
export const ISSUE_KEY_RE = /^[A-Z][A-Z0-9_]+-\d+$/;
export const STATES = ["draft", "in_progress", "review", "delivered", "cancelled"];
export const DOC_STATES = ["in_progress", "review", "delivered", "cancelled"];
export const isDoc = (c) => c?.kind === "doc";

const error = (status, message) => Object.assign(new Error(message), { status });
export function dir(id, root = ROOT) {
  if (!ID_RE.test(id || "")) throw error(400, "id de cambio no válido");
  return path.join(root, "changes", id);
}
export function readChange(id, root = ROOT) {
  try { return JSON.parse(fs.readFileSync(path.join(dir(id, root), "change.json"), "utf8")); }
  catch (e) { throw e.status ? e : error(404, `No existe el cambio ${id}`); }
}
function writeChange(c, root) {
  const f = path.join(dir(c.id, root), "change.json");
  escribirAtomico(f, JSON.stringify(c, null, 2) + "\n");
}
export function listChanges(root = ROOT) {
  let ids = [];
  try { ids = fs.readdirSync(path.join(root, "changes")); } catch { return []; }
  return ids.flatMap((id) => { try { return [readChange(id, root)]; } catch { return []; } }).sort((a, b) => String(b.created).localeCompare(String(a.created)));
}
export function leer(id, fichero, root = ROOT) {
  try { return fs.readFileSync(path.join(dir(id, root), fichero), "utf8"); } catch { return ""; }
}

/** Cambio vacío (lo usa `bin/atalaya change new`, p. ej. «Crear cambio» desde una issue de Jira). */
export function newChange({ id, title = "" } = {}, root = ROOT) {
  if (fs.existsSync(dir(id, root))) throw error(409, `Ya existe changes/${id}`);
  fs.mkdirSync(dir(id, root), { recursive: true });
  const c = { id, title: String(title), state: "draft", created: new Date().toISOString() };
  writeChange(c, root);
  return c;
}

const slug = (s) => String(s).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");

/** Cambio documental sobre unas issues: propuestas de texto, o borradores nuevos con una regla (intent: generate). */
export function newDocChange({ source = "jira", issues = [], prompt = "", title = "", intent, rule, board } = {}, root = ROOT) {
  const keys = [...new Set((issues || []).map((k) => String(k).trim().toUpperCase()))];
  if (!keys.length || keys.length > 50) throw error(400, "issues debe tener entre 1 y 50 claves");
  for (const k of keys) if (!ISSUE_KEY_RE.test(k)) throw error(400, `clave de issue no válida: ${k}`);
  if (intent !== undefined && intent !== "generate") throw error(400, "intent no válido (solo generate)");
  const generate = intent === "generate";
  if (generate && !/^[a-z0-9-]{1,60}$/.test(String(rule || ""))) throw error(400, "rule no válida");
  if (generate && board && !/^\d{1,10}$/.test(String(board))) throw error(400, "board no válido");
  if (generate && !String(prompt).trim()) prompt = `Generar borradores con la regla «${rule}».`;
  if (!String(prompt).trim()) throw error(400, "prompt obligatorio");
  if (!/^[a-z0-9-]{1,40}$/.test(source)) throw error(400, "source no válido");
  const t = String(title).trim() || `${keys.slice(0, 3).join(", ")}${keys.length > 3 ? ` y ${keys.length - 3} más` : ""}: ${String(prompt).trim().split("\n")[0].slice(0, 60)}`;
  const base = `CHG-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-doc-${slug(keys.length === 1 ? `${keys[0]}-${prompt}` : `${keys.length}-issues-${prompt}`) || "cambio"}`;
  let id = base;
  for (let n = 2; fs.existsSync(dir(id, root)); n++) id = `${base}-${n}`;
  fs.mkdirSync(path.join(dir(id, root), generate ? "." : "proposals"), { recursive: true });
  const c = { id, kind: "doc", title: t, source, issues: keys, prompt: String(prompt), state: "in_progress", ...(generate ? { intent: "generate", rule: String(rule), ...(board ? { board: String(board) } : {}) } : {}), created: new Date().toISOString() };
  writeChange(c, root);
  if (generate) fs.writeFileSync(path.join(dir(id, root), "drafts.json"), "[]\n");
  fs.writeFileSync(path.join(dir(id, root), "request.md"), `# ${id} — ${t}\n\nCambio documental sobre ${source}.\n\n## Issues\n\n${keys.map((k) => `- ${k}`).join("\n")}\n\n## Petición\n\n${String(prompt).trim()}\n`);
  return c;
}

// Tras cualquier cambio de estado (cambios-doc cierra solo los que pasan a review sin nada pendiente)
const ganchos = [];
export function registerAfterStateHook(fn) { if (!ganchos.includes(fn)) ganchos.push(fn); }

export function setState(id, state, root = ROOT) {
  const c = readChange(id, root);
  const validos = isDoc(c) ? DOC_STATES : STATES;
  if (!validos.includes(state)) throw error(400, `estado no válido. Usa: ${validos.join(", ")}`);
  if (isDoc(c) && state === "delivered") {
    let pendientes = 0;
    try { for (const f of fs.readdirSync(path.join(dir(id, root), "proposals"))) if (JSON.parse(leer(id, `proposals/${f}`, root)).status === "pending") pendientes++; } catch {}
    if (pendientes) throw error(409, "quedan propuestas pendientes: apruébalas o recházalas (o cancela el cambio)");
  }
  c.state = state;
  writeChange(c, root);
  let out = c;
  for (const h of ganchos) { const r = h(id, state, root); if (r) out = { ...out, ...r, state: readChange(id, root).state }; }
  return out;
}

/** Petición lista para pegar en Claude (Atalaya no puede abrir una sesión de Claude por sí solo). */
export function peticionClaude(c) {
  const comun = [`Usa Atalaya. Cambio documental ${c.id} sobre las issues ${(c.issues || []).join(", ")}.`, `1. Lee la petición con pm_cambios {id: "${c.id}"}.`, "2. Lee cada issue con jira_mirror_read (bájala con jira_mirror_pull si falta)."];
  const fin = `Cuando termines: pm_cambio_estado {id: "${c.id}", estado: "review"}. No escribas nada en Jira: yo reviso en la app.`;
  if (c.intent === "generate") return [...comun,
    `3. Lee la regla con jira_rules {id: "${c.rule}"} y sigue sus instrucciones y plantilla.`,
    `4. Escribe los borradores solo con jira_draft_write {change: "${c.id}", ...}.`, `5. ${fin}`].join("\n");
  return [...comun, `3. Deja una propuesta por issue solo con jira_propose {change: "${c.id}", key, proposed, summary}. Si tienes dudas, pregúntame.`, `4. ${fin}`].join("\n");
}
