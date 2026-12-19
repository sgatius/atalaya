// Propuestas de los cambios documentales (kind: doc): changes/<id>/proposals/<KEY>.json.
// Contrato: changes/CHG-20261108-jira-cambios-ia/contracts/doc-change.md
// El agente escribe propuestas (tool jira_propose del plugin, o writeProposal); el usuario aprueba/rechaza desde
// la app. Aprobar escribe `proposed` en el espejo .atalaya/jira. Cuando no queda ninguna pendiente y el cambio está
// en review → delivered y, si se aprobó alguna, commit de SOLO changes/<id>/ en main (sin push).
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./root.mjs";
import { ID_RE, ISSUE_KEY_RE, isDoc, readChange, setState, listChanges, registerAfterStateHook } from "./cambios.mjs";

export const MIRROR_DIR = path.join(".atalaya", "jira");
const httpErr = (status, message, extra = {}) => Object.assign(new Error(message), { status, ...extra });
export const sha256 = (text) => crypto.createHash("sha256").update(String(text ?? ""), "utf8").digest("hex");

function changeDir(id, root) {
  if (!ID_RE.test(id || "")) throw httpErr(400, "id de cambio no válido");
  const base = path.resolve(root, "changes"), d = path.resolve(base, id);
  if (path.dirname(d) !== base) throw httpErr(400, "id de cambio no válido");
  return d;
}
function checkKey(key) {
  const k = String(key || "").toUpperCase();
  if (!ISSUE_KEY_RE.test(k)) throw httpErr(400, "clave de issue no válida");
  return k;
}
function docChange(id, root) {
  changeDir(id, root);
  let c;
  try { c = readChange(id, root); } catch { throw httpErr(404, `No existe el cambio ${id}`); }
  if (!isDoc(c)) throw httpErr(400, `${id} no es un cambio documental`);
  return c;
}
const proposalsDir = (id, root) => path.join(changeDir(id, root), "proposals");
const proposalFile = (id, key, root) => path.join(proposalsDir(id, root), `${checkKey(key)}.json`);

/** Ruta absoluta del .md del espejo; `file` debe ser `.atalaya/jira/<ruta>.md` sin `..` ni rutas absolutas. */
export function mirrorPath(file, root = ROOT) {
  const f = String(file || "").replace(/\\/g, "/");
  if (!f.endsWith(".md") || path.isAbsolute(f) || f.split("/").includes("..") || !f.startsWith(".atalaya/jira/")) throw httpErr(400, "ruta fuera del espejo .atalaya/jira");
  const base = path.resolve(root, MIRROR_DIR), abs = path.resolve(root, f);
  if (!abs.startsWith(base + path.sep)) throw httpErr(400, "ruta fuera del espejo .atalaya/jira");
  return abs;
}
const CLOSED = new Set(["delivered", "cancelled"]);

/**
 * Bloqueo exclusivo por cambio (fichero .atalaya/locks/doc-<id>.lock, fuera de git, creado con O_EXCL): serializa decisiones entre procesos
 * (dashboard, CLI) y dentro del mismo. Los bloqueos de más de 30 s se consideran huérfanos.
 */
const held = new Set(); // bloqueos de este proceso (reentrante: p.ej. setState(review) → maybeClose dentro de una decisión)
export function withLock(id, fn, root = ROOT, { timeoutMs = 10000 } = {}) {
  changeDir(id, root); // valida el id
  const ldir = path.join(root, ".atalaya", "locks");
  fs.mkdirSync(ldir, { recursive: true });
  const lock = path.join(ldir, `doc-${id}.lock`);
  if (held.has(lock)) return fn();
  const t0 = Date.now();
  for (;;) {
    try { fs.closeSync(fs.openSync(lock, "wx")); break; } catch (e) {
      if (e.code !== "EEXIST") throw e;
      try { if (Date.now() - fs.statSync(lock).mtimeMs > 30000) { fs.rmSync(lock, { force: true }); continue; } } catch { continue; }
      if (Date.now() - t0 > timeoutMs) throw httpErr(423, `El cambio ${id} está ocupado, reinténtalo`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    }
  }
  held.add(lock);
  try { return fn(); } finally { held.delete(lock); fs.rmSync(lock, { force: true }); }
}

/** Escritura atómica (tmp + rename). */
function writeAtomic(file, text) {
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

/** Fichero del espejo de una clave según <mirror>/<PROY>/.sync.json (null si no se conoce). */
function mirrorFileOf(key, root) {
  try {
    const st = JSON.parse(fs.readFileSync(path.join(root, MIRROR_DIR, key.split("-")[0], ".sync.json"), "utf8"));
    const e = st.issues?.[key];
    return e?.file ? `.atalaya/jira/${String(e.file).replace(/\\/g, "/")}` : null;
  } catch { return null; }
}

const readMd = (abs) => (fs.existsSync(abs) ? fs.readFileSync(abs, "utf8") : "");

export function listProposals(id, root = ROOT) {
  docChange(id, root);
  const d = proposalsDir(id, root);
  if (!fs.existsSync(d)) return [];
  return fs.readdirSync(d).filter((f) => f.endsWith(".json")).sort().map((f) => {
    try { return JSON.parse(fs.readFileSync(path.join(d, f), "utf8")); } catch { return null; }
  }).filter(Boolean);
}

export function readProposal(id, key, root = ROOT) {
  docChange(id, root);
  const f = proposalFile(id, key, root);
  if (!fs.existsSync(f)) throw httpErr(404, `Sin propuesta para ${key} en ${id}`);
  return JSON.parse(fs.readFileSync(f, "utf8"));
}

/** Propuesta pendiente más reciente de una clave, en todos los cambios doc. */
export function findProposal(key, root = ROOT) {
  const k = checkKey(key);
  let best = null;
  for (const c of listChanges(root)) {
    if (!isDoc(c) || CLOSED.has(c.state) || !(c.issues || []).includes(k)) continue;
    let p;
    try { p = readProposal(c.id, k, root); } catch { continue; }
    if (p.status !== "pending") continue;
    if (!best || (p.createdAt || "") > (best.proposal.createdAt || "")) best = { change: c.id, proposal: p };
  }
  return best;
}

/** { [key]: changeId } de las propuestas pendientes (insignias «IA»). */
export function pendingIndex(root = ROOT) {
  const out = {};
  for (const c of listChanges(root)) {
    if (!isDoc(c) || CLOSED.has(c.state)) continue;
    for (const k of c.issues || []) if (!out[k] && findProposal(k, root)?.change === c.id) out[k] = c.id;
  }
  return out;
}

/** Escribe (o sustituye) la propuesta de una issue. Calcula baseHash si no viene. */
export function writeProposal(id, p, root = ROOT) { return withLock(id, () => writeProposalLocked(id, p, root), root); }
function writeProposalLocked(id, p, root) {
  const c = docChange(id, root);
  if (c.state === "delivered" || c.state === "cancelled") throw httpErr(409, `El cambio ${id} está cerrado (${c.state})`);
  const key = checkKey(p?.key);
  if (!(c.issues || []).includes(key)) throw httpErr(400, `${key} no pertenece al cambio ${id}`);
  const abs = mirrorPath(p.file, root);
  // El fichero debe ser el de la clave (si el espejo la conoce): no se puede proponer sobre el .md de otra issue.
  const known = mirrorFileOf(key, root);
  if (known && known !== String(p.file).replace(/\\/g, "/")) throw httpErr(400, `${key} está en ${known}, no en ${p.file}`);
  if (typeof p.proposed !== "string" || !p.proposed.trim()) throw httpErr(400, "proposed obligatorio");
  const out = {
    key, status: "pending", createdAt: new Date().toISOString(), file: String(p.file).replace(/\\/g, "/"),
    baseHash: p.baseHash || sha256(readMd(abs)), proposed: p.proposed.replace(/\r\n/g, "\n"),
    summary: String(p.summary || "").slice(0, 1000),
    ...(Array.isArray(p.structure) ? { structure: p.structure.slice(0, 100) } : {}),
  };
  fs.mkdirSync(proposalsDir(id, root), { recursive: true });
  writeAtomic(proposalFile(id, key, root), JSON.stringify(out, null, 2) + "\n");
  return out;
}

function saveProposal(id, p, root) { writeAtomic(proposalFile(id, p.key, root), JSON.stringify(p, null, 2) + "\n"); }

// Llamar SIEMPRE dentro de withLock: relee estado del cambio y de la propuesta justo antes de escribir.
function decide(id, key, status, { force = false } = {}, root = ROOT) {
  const c = docChange(id, root);
  if (CLOSED.has(c.state)) throw httpErr(409, `El cambio ${id} está cerrado (${c.state})`);
  const p = readProposal(id, key, root);
  if (p.status !== "pending") throw httpErr(409, `La propuesta de ${p.key} ya está ${p.status}`);
  if (status === "approved") {
    const abs = mirrorPath(p.file, root);
    if (sha256(readMd(abs)) !== p.baseHash && !force) throw httpErr(409, `El .md de ${p.key} cambió después de la propuesta`, { conflict: true, key: p.key });
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    writeAtomic(abs, p.proposed);
  }
  p.status = status;
  p.decidedAt = new Date().toISOString();
  saveProposal(id, p, root);
  return p;
}

const result = (id, root, extra = {}) => ({ ok: true, ...maybeClose(id, root), state: readChange(id, root).state, ...extra });

export function approve(id, key, opts = {}, root = ROOT) { return withLock(id, () => { decide(id, key, "approved", opts, root); return result(id, root); }, root); }
export function reject(id, key, root = ROOT) { return withLock(id, () => { decide(id, key, "rejected", {}, root); return result(id, root); }, root); }

function decideAll(id, status, root) { return withLock(id, () => decideAllLocked(id, status, root), root); }
function decideAllLocked(id, status, root) {
  const c = docChange(id, root);
  if (CLOSED.has(c.state)) throw httpErr(409, `El cambio ${id} está cerrado (${c.state})`);
  const conflicts = [];
  for (const p of listProposals(id, root)) {
    if (p.status !== "pending") continue;
    try { decide(id, p.key, status, {}, root); } catch (e) { if (e.conflict) conflicts.push(p.key); else throw e; }
  }
  return result(id, root, { conflicts });
}
export const approveAll = (id, root = ROOT) => decideAll(id, "approved", root);
export const rejectAll = (id, root = ROOT) => decideAll(id, "rejected", root);

/**
 * Si el cambio está en review y no queda ninguna propuesta pendiente → delivered (sin commit: changes/ es personal).
 * Devuelve {closed, noChanges?} o {} si no procede.
 */
export function maybeClose(id, root = ROOT) {
  const c = readChange(id, root);
  if (!isDoc(c) || c.state !== "review") return {};
  // Generación: sin propuestas; el usuario revisa los borradores en el Espejo y cierra o cancela él mismo
  if (isGenerate(c)) return {};
  const ps = listProposals(id, root);
  if (ps.some((p) => p.status === "pending")) return {};
  setState(id, "delivered", root);
  if (!ps.some((p) => p.status === "approved")) return { closed: true, noChanges: true };
  return { closed: true };
}

// ─── Generación de borradores en el Espejo (intent: generate) ──────────────────────────────────────────────

export const isGenerate = (c) => isDoc(c) && c.intent === "generate";
/** Reglas de generación globales del fork (contracts/jira-rules.md); las valida el plugin (market/jira/src/rules.ts). */
export const RULES_DIR = path.join("config", "jira", "rules");
/** Reglas personales / borrador (no compartidas, no versionadas). La compartida tiene prioridad. */
export const PERSONAL_RULES_DIR = path.join(".atalaya", "jira", "rules");

export const GENERATORS = ["ia", "analisis-tecnico"];

/** `generator` de primer nivel del front-matter de una regla (mismo subconjunto YAML que market/jira/src/rules.ts). */
export function ruleGenerator(text) {
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(String(text || ""));
  if (!fm) return "";
  for (const line of fm[1].split(/\r?\n/)) {
    const m = /^generator:\s*(.*)$/.exec(line); // solo sin indentar (clave de primer nivel)
    if (m) return m[1].replace(/\s+#.*$/, "").trim().replace(/^(["'])(.*)\1$/, "$2").trim();
  }
  return "";
}

/**
 * Generador de la regla, leído de la propia regla (config/jira/rules/<id>.md o .atalaya/jira/rules/<id>.md): el del llamante no decide. Si se envía
 * `generator` y no coincide con el de la regla → 400 (evita lanzar un análisis técnico como `ia` y saltarse el modo).
 */
export function checkGenerator(rule, generator, root = ROOT) {
  if (!/^[a-z0-9-]{1,60}$/.test(String(rule || ""))) throw httpErr(400, "rule no válida");
  let text;
  for (const dir of [RULES_DIR, PERSONAL_RULES_DIR]) {
    try { text = fs.readFileSync(path.join(root, dir, `${rule}.md`), "utf8"); break; } catch {}
  }
  if (text === undefined) throw httpErr(404, `No existe la regla ${rule}`);
  const own = ruleGenerator(text);
  if (!GENERATORS.includes(own)) throw httpErr(400, `La regla ${rule} no tiene un generator válido (${GENERATORS.join(" | ")})`);
  if (generator !== undefined && generator !== null && generator !== "" && generator !== own) throw httpErr(400, `generator «${generator}» no coincide con el de la regla ${rule} (${own})`);
  return own;
}

/** Borradores escritos por la generación (changes/<id>/drafts.json). */
export function listDrafts(id, root = ROOT) {
  const f = path.join(changeDir(id, root), "drafts.json");
  try { const v = JSON.parse(fs.readFileSync(f, "utf8")); return Array.isArray(v) ? v : []; } catch { return []; }
}

/** Cierre de una generación por el usuario: review → delivered (sin commit: changes/ y el Espejo son personales). */
export function closeGenerated(id, root = ROOT) {
  return withLock(id, () => {
    const c = docChange(id, root);
    if (c.state !== "review") throw httpErr(409, `El cambio ${id} está en ${c.state}: solo se cierra desde review`);
    if (!isGenerate(c)) {
      // Cambio con propuestas: cerrar = rechazar las pendientes (no se aplican) y entregar
      for (const p of listProposals(id, root)) if (p.status === "pending") { try { decide(id, p.key, "rejected", {}, root); } catch { /* conflicto: se deja */ } }
      if (!listProposals(id, root).some((p) => p.status === "approved")) { setState(id, "delivered", root); return { closed: true, state: "delivered", noChanges: true }; }
    }
    setState(id, "delivered", root);
    return { closed: true, state: "delivered" };
  }, root);
}

/** Cancelación por el usuario (los borradores ya escritos se quedan en el Espejo: bórralos allí si no los quieres). */
export function cancelGenerated(id, root = ROOT) {
  return withLock(id, () => {
    const c = docChange(id, root);
    if (!isGenerate(c)) throw httpErr(400, `${id} no es un cambio de generación`);
    if (CLOSED.has(c.state)) throw httpErr(409, `El cambio ${id} está cerrado (${c.state})`);
    setState(id, "cancelled", root);
    return { closed: true, state: "cancelled" };
  }, root);
}

// Al pasar a review (el agente terminó), cierra si no hay pendientes (incluido «sin propuestas»).
registerAfterStateHook((id, state, root) => {
  if (state !== "review") return null;
  return withLock(id, () => maybeClose(id, root), root);
});
