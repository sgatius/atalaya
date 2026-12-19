// Lógica pura del listado de sitios: combinar seguidos + búsqueda, marcar seguidos, deduplicar y filtrar.
export interface Site {
  siteId: string;
  name: string;
  webUrl: string;
  description?: string;
  followed?: boolean;
}

export const siteKey = (u: string) => (u || "").trim().replace(/\/+$/, "").toLowerCase();

/** Filtro local por texto (nombre, URL o descripción); vacío = todos. */
export function filterSites(sites: Site[], q: string): Site[] {
  const t = q.trim().toLowerCase();
  if (!t) return sites;
  return sites.filter((s) => `${s.name} ${s.webUrl} ${s.description || ""}`.toLowerCase().includes(t));
}

/**
 * Combina sitios seguidos y resultados de búsqueda. Con includeFollowed (primera página) los seguidos que casen con q
 * van primero; los resultados de búsqueda que también se sigan se marcan followed y no se repiten.
 */
export function mergeSites(followed: Site[], found: Site[], q: string, includeFollowed: boolean): Site[] {
  const fset = new Set(followed.map((s) => siteKey(s.webUrl)));
  const out: Site[] = [];
  const seen = new Set<string>();
  const push = (s: Site, f: boolean) => {
    const k = siteKey(s.webUrl);
    if (!k || seen.has(k)) return;
    seen.add(k);
    out.push({ ...s, followed: f });
  };
  if (includeFollowed) for (const s of filterSites(followed, q)) push(s, true);
  for (const s of found) push(s, fset.has(siteKey(s.webUrl)));
  return out;
}

/** Texto KQL de búsqueda de sitios (sitios de equipo, de comunicación y de grupo/Teams). */
export function siteQuery(q: string): string {
  const t = q.trim().replace(/["']/g, " ").trim();
  return t ? `contentclass:STS_Site ${t}` : "contentclass:STS_Site";
}

const clean = (q: string) => q.trim().replace(/["'()]/g, " ").replace(/\s+/g, " ").trim();

/**
 * Candidatas KQL (en orden) para listar sitios conectados a un grupo de M365 (equipos de Teams). Se prueban en orden y
 * se queda la primera que devuelva filas: WebTemplate:GROUP es lo habitual en SharePoint Online; SiteTemplate como
 * alternativa; como último recurso todos los sitios filtrando en local los que traigan GroupId/SiteGroupId (localFilter).
 * Nunca sortlist (400 sobre Title).
 */
export function teamQueries(q: string): { kql: string; localFilter: boolean }[] {
  const t = clean(q);
  const sfx = t ? ` ${t}` : "";
  return [
    { kql: `contentclass:STS_Site WebTemplate:GROUP${sfx}`, localFilter: false },
    { kql: `contentclass:STS_Site SiteTemplate:GROUP${sfx}`, localFilter: false },
    { kql: `contentclass:STS_Site${sfx}`, localFilter: true },
  ];
}

/** GUID de grupo de una fila de búsqueda (GroupId o SiteGroupId; '' o GUID vacío = sin grupo). */
export function rowGroupId(c: Record<string, string | undefined>): string {
  for (const k of ["GroupId", "SiteGroupId", "RelatedGroupId"]) {
    const m = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.exec(c[k] || "");
    if (m && !/^0{8}-/.test(m[0])) return m[0].toLowerCase();
  }
  return "";
}

/** Candidatas KQL para localizar el sitio raíz de un grupo de M365 por su GUID (sin canales privados). */
export function groupSiteQueries(groupId: string): string[] {
  const g = groupId.replace(/[^0-9a-f-]/gi, "");
  return [
    `contentclass:STS_Site GroupId:${g} -WebTemplate:TEAMCHANNEL`,
    `contentclass:STS_Site SiteGroupId:${g} -WebTemplate:TEAMCHANNEL`,
    `contentclass:STS_Site GroupId:${g}`,
    `contentclass:STS_Site SiteGroupId:${g}`,
    `contentclass:STS_Site RelatedGroupId:${g}`,
  ];
}

/** Candidatas KQL para los sitios de canales privados/compartidos de un equipo (plantilla TEAMCHANNEL). */
export function channelSiteQueries(groupId: string): string[] {
  const g = groupId.replace(/[^0-9a-f-]/gi, "");
  return [`contentclass:STS_Site WebTemplate:TEAMCHANNEL RelatedGroupId:${g}`, `contentclass:STS_Site WebTemplate:TEAMCHANNEL GroupId:${g}`];
}

/** ¿Es un sitio de canal privado/compartido (no debe salir como equipo)? */
export const isChannelSite = (webTemplate?: string) => /^TEAMCHANNEL$/i.test(webTemplate || "");
