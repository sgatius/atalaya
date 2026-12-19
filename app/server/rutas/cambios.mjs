import fs from "node:fs";
import * as cambios from "../../../tools/cambios.mjs";
import * as cambiosDoc from "../../../tools/cambios-doc.mjs";
import { HttpError } from "../errores.mjs";

export function rutasCambios({ ruta, root }) {
  // ---------- cambios documentales (los usa también la pantalla de Jira) ----------
  const vista = (id) => {
    const c = cambios.readChange(id, root);
    const doc = cambios.isDoc(c);
    return {
      change: c.id, ...c, request: cambios.leer(id, "request.md", root), prompt: doc ? cambios.peticionClaude(c) : null,
      drafts: c.intent === "generate" ? cambiosDoc.listDrafts(id, root) : [],
      proposals: doc ? cambiosDoc.listProposals(id, root).map((p) => ({ ...p, current: leerEspejo(p.file) })) : [],
    };
  };
  const leerEspejo = (f) => { try { return fs.readFileSync(cambiosDoc.mirrorPath(f, root), "utf8"); } catch { return ""; } };
  ruta("GET", "/api/cambios", () => ({ cambios: cambios.listChanges(root) }));
  ruta("GET", "/api/doc-changes/pending", () => cambiosDoc.pendingIndex(root));
  ruta("GET", "/api/doc-changes/:id", ({ p }) => vista(p.id));
  ruta("POST", "/api/doc-changes", ({ body }) => {
    if (body.intent === "generate") {
      if (cambiosDoc.checkGenerator(body.rule, body.generator, root) !== "ia") throw new HttpError(400, "El análisis técnico del código no está disponible en Atalaya: usa una regla con generator «ia»");
    }
    const c = cambios.newDocChange({ source: body.source || "jira", issues: body.issues, prompt: body.prompt, title: body.title, ...(body.intent ? { intent: body.intent, rule: body.rule, board: body.board } : {}) }, root);
    return { change: c.id, sessionID: null, prompt: cambios.peticionClaude(c) };
  });
  ruta("POST", "/api/doc-changes/:id/proposals/:key/approve", ({ p, body }) => cambiosDoc.approve(p.id, p.key, { force: body.force === true }, root));
  ruta("POST", "/api/doc-changes/:id/proposals/:key/reject", ({ p }) => cambiosDoc.reject(p.id, p.key, root));
  ruta("POST", "/api/doc-changes/:id/approve-all", ({ p }) => cambiosDoc.approveAll(p.id, root));
  ruta("POST", "/api/doc-changes/:id/reject-all", ({ p }) => cambiosDoc.rejectAll(p.id, root));
  ruta("POST", "/api/doc-changes/:id/close", ({ p }) => cambiosDoc.closeGenerated(p.id, root));
  ruta("POST", "/api/doc-changes/:id/cancel", ({ p }) => cambios.setState(p.id, "cancelled", root));
}
