// Formas de responder de las herramientas de pm-core.
export const texto = (t) => ({ content: [{ type: "text", text: t }] });
export const json = (titulo, v) => texto(`${titulo}\n\n${JSON.stringify(v, null, 2)}`);
export const error = (t) => ({ isError: true, content: [{ type: "text", text: t }] });
export const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
export const jsonDe = (res) => { try { return JSON.parse(res.content.map((c) => c.text || "").join("")); } catch { return null; } };
export const quitarVacios = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ""));
export class Fallo extends Error {}
