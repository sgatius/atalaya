// Construcción de JQL para el espejo y los filtros por persona (pura, sin dependencias: testeable).

export const PROJECT_KEY_RE = /^[A-Za-z][A-Za-z0-9_]*$/;
const ACCOUNT_RE = /^[A-Za-z0-9:_\-.@]{1,128}$/;

export const jqlString = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

/**
 * Cláusula JQL de persona. `me` → currentUser(); `none` → is EMPTY (solo asignado); otro valor → accountId.
 * Vacío → null (sin filtro).
 */
export function personClause(field: "assignee" | "reporter", value?: string | null): string | null {
  const v = (value ?? "").trim();
  if (!v || v === "all") return null;
  if (v === "me") return `${field} = currentUser()`;
  if (v === "none") return `${field} is EMPTY`;
  if (!ACCOUNT_RE.test(v)) throw new Error(`Persona no válida para ${field}: ${v}`);
  return `${field} = ${jqlString(v)}`;
}

export function checkProject(project?: string | null): string {
  const p = (project ?? "").trim().toUpperCase();
  if (!PROJECT_KEY_RE.test(p)) throw new Error("Indica el proyecto (clave de Jira): la bajada del espejo nunca se hace de todos los proyectos a la vez.");
  return p;
}

/**
 * JQL de la bajada del espejo. Siempre acotada a un proyecto. Con `board` la consulta se lanza contra el endpoint
 * del tablero (que aplica su filtro), así que aquí solo se añade la restricción de proyecto y personas.
 */
export function mirrorJql(input: { project: string; board?: number; reporter?: string; assignee?: string }): string {
  const parts = [`project = ${checkProject(input.project)}`];
  const r = personClause("reporter", input.reporter);
  const a = personClause("assignee", input.assignee);
  if (r) parts.push(r);
  if (a) parts.push(a);
  return input.board ? parts.join(" AND ") : `${parts.join(" AND ")} ORDER BY key ASC`;
}
