// Cliente de OneDrive/SharePoint con dos modos de autenticación:
//  - cookies (por defecto): cookies de sesión de SharePoint (FedAuth/rtFa) capturadas con login por navegador
//    o pegadas a mano; API REST de SharePoint (/_api/v2.0, forma Graph, y /_api/... clásica). Sin CLIENT_ID.
//  - graph (opcional): Microsoft Graph con device code (requiere registro de aplicación en Entra ID).
// Nunca escribe tokens ni cookies en stdout ni los devuelve en resultados.
import { promises as fs } from "node:fs";
import path from "node:path";
import type { StoredCookie } from "./login.js";
import { isTeamsLink, parseSharePointLink, parseTeamsLink, pickLibrary } from "./links.js";
import { channelSiteQueries, groupSiteQueries, isChannelSite, mergeSites, rowGroupId, siteKey, siteQuery, teamQueries, type Site } from "./sites.js";
import { altName, asGuid, classicToGraph, decodeDriveId, encodeDriveId, joinServer, linkKind, pathLit, relFromUrl, searchCells, searchToGraph } from "./classic.js";
import { downloadBlockedMessage, embedViewUrl, getPreviewUrl, previewKind, previewMethod, textFormat, textSourceUrls, textViewerUrl } from "./preview.js";

export const GRAPH = "https://graph.microsoft.com/v1.0";
const SCOPES = "offline_access User.Read Files.ReadWrite.All Sites.ReadWrite.All";
const HOST_RE = /^[a-z0-9-]+\.sharepoint\.com$/i;

export type AuthMode = "cookies" | "graph";

export interface Config {
  mode: AuthMode;
  tenantUrl: string; // https://<tenant>-my.sharepoint.com (modo cookies)
  cookie: string; // cookie pegada a mano (secreta, modo cookies)
  clientId: string; // modo graph
  tenant: string; // modo graph
  accessToken: string; // modo graph (token manual)
  stateDir: string;
  timeoutMs: number;
}

export function loadConfig(argv: string[]): Config {
  const i = argv.indexOf("--state-dir");
  const mode = (process.env.ONEDRIVE_AUTH_MODE || "cookies").toLowerCase() === "graph" ? "graph" : "cookies";
  return {
    mode,
    tenantUrl: (process.env.ONEDRIVE_TENANT_URL || "").trim().replace(/\/+$/, ""),
    cookie: (process.env.ONEDRIVE_COOKIE || "").trim(),
    clientId: process.env.ONEDRIVE_CLIENT_ID || "",
    tenant: process.env.ONEDRIVE_TENANT || "organizations",
    accessToken: process.env.ONEDRIVE_ACCESS_TOKEN || "",
    stateDir: i >= 0 && argv[i + 1] ? argv[i + 1] : process.cwd(),
    timeoutMs: Number(process.env.ONEDRIVE_TIMEOUT_MS || 60000),
  };
}

/** Normaliza la URL del tenant y deriva el host de OneDrive (-my) y el raíz de SharePoint. */
export function tenantUrls(raw: string): { myUrl: string; rootUrl: string } {
  if (!raw) throw new Error("Falta TENANT_URL (p.ej. https://<tenant>-my.sharepoint.com)");
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    throw new Error("TENANT_URL no válida");
  }
  const host = u.host.toLowerCase();
  if (u.protocol !== "https:" || !HOST_RE.test(host)) throw new Error("TENANT_URL debe ser https://<tenant>-my.sharepoint.com o https://<tenant>.sharepoint.com");
  const tenant = host.replace(/\.sharepoint\.com$/, "").replace(/-my$/, "");
  return { myUrl: `https://${tenant}-my.sharepoint.com`, rootUrl: `https://${tenant}.sharepoint.com` };
}

interface TokenState {
  access_token: string;
  refresh_token?: string;
  expires_at: number;
}

export interface DeviceLogin {
  user_code: string;
  verification_uri: string;
  message: string;
  expires_in: number;
}

export type LoginStart = { kind: "browser"; message: string } | ({ kind: "device" } & DeviceLogin);

export class OneDrive {
  private token: TokenState | null = null;
  private cookies: StoredCookie[] | null = null;
  private digests = new Map<string, { value: string; until: number }>();
  private pending: Promise<void> | null = null;
  private derived = new Set<string>();
  lastLoginError = "";

  constructor(public cfg: Config) {}

  private get tokenFile() {
    return path.join(this.cfg.stateDir, ".onedrive-token.json");
  }
  private get sessionFile() {
    return path.join(this.cfg.stateDir, ".onedrive-session.json");
  }
  private get authBase() {
    return `https://login.microsoftonline.com/${encodeURIComponent(this.cfg.tenant)}/oauth2/v2.0`;
  }
  get urls() {
    return tenantUrls(this.cfg.tenantUrl);
  }

  /** Comprueba que la configuración mínima está y devuelve un error legible si no. */
  configError(): string {
    if (this.cfg.mode === "graph") return this.cfg.clientId || this.cfg.accessToken ? "" : "Modo graph: falta CLIENT_ID";
    try {
      this.urls;
      return "";
    } catch (e) {
      return (e as Error).message;
    }
  }

  // ---------- estado persistido (plugins/onedrive/, fuera de git) ----------
  private async loadToken(): Promise<void> {
    if (this.token) return;
    try {
      this.token = JSON.parse(await fs.readFile(this.tokenFile, "utf8"));
    } catch {
      this.token = null;
    }
  }
  private async saveToken(t: TokenState | null): Promise<void> {
    this.token = t;
    if (!t) return void (await fs.rm(this.tokenFile, { force: true }));
    await fs.mkdir(this.cfg.stateDir, { recursive: true });
    await fs.writeFile(this.tokenFile, JSON.stringify(t), { mode: 0o600 });
  }
  private async loadCookies(): Promise<void> {
    if (this.cookies) return;
    try {
      const d = JSON.parse(await fs.readFile(this.sessionFile, "utf8"));
      this.cookies = Array.isArray(d.cookies) ? d.cookies : null;
    } catch {
      this.cookies = null;
    }
  }
  private async saveCookies(c: StoredCookie[] | null): Promise<void> {
    this.cookies = c;
    this.digests.clear();
    if (!c) return void (await fs.rm(this.sessionFile, { force: true }));
    await fs.mkdir(this.cfg.stateDir, { recursive: true });
    await fs.writeFile(this.sessionFile, JSON.stringify({ savedAt: new Date().toISOString(), cookies: c }), { mode: 0o600 });
  }

  /** Origen de la sesión activa (sin valores). */
  async sessionSource(): Promise<"browser" | "manual" | "graph-token" | "graph-manual" | null> {
    if (this.cfg.mode === "graph") {
      if (this.cfg.accessToken) return "graph-manual";
      await this.loadToken();
      return this.token ? "graph-token" : null;
    }
    await this.loadCookies();
    if (this.cookies?.length) return "browser"; // prioridad: sesión guardada > cookie manual
    return this.cfg.cookie ? "manual" : null;
  }

  async hasSession(): Promise<boolean> {
    return (await this.sessionSource()) !== null;
  }

  get loginPending(): boolean {
    return this.pending !== null;
  }

  async logout(): Promise<void> {
    if (this.cfg.mode === "graph") await this.saveToken(null);
    else await this.saveCookies(null);
  }

  /** Inicia sesión en segundo plano: navegador (cookies) o device code (graph). */
  async startLogin(): Promise<LoginStart> {
    if (this.pending) return { kind: "browser", message: "Ya hay un inicio de sesión en curso: complétalo en la ventana del navegador" };
    if (this.cfg.mode === "graph") return { kind: "device", ...(await this.startDeviceLogin()) };
    const { myUrl, rootUrl } = this.urls;
    this.lastLoginError = "";
    this.pending = import("./login.js")
      .then(({ interactiveLogin }) => interactiveLogin(myUrl, rootUrl))
      .then((c) => this.saveCookies(c))
      .catch((e: Error) => {
        this.lastLoginError = e.message;
        console.error("Login fallido:", e.message);
      })
      .finally(() => {
        this.pending = null;
      });
    // Los errores de arranque del navegador salen rápido: informar en lugar de esperar una ventana que no se abre
    await Promise.race([this.pending, new Promise((r) => setTimeout(r, 3000))]);
    if (this.lastLoginError) throw new Error(this.lastLoginError);
    if (!this.pending) return { kind: "browser", message: "Sesión iniciada" };
    return { kind: "browser", message: `Se ha abierto el navegador en ${myUrl}: completa el inicio de sesión de Microsoft. Después usa onedrive_status.` };
  }

  private async tokenRequest(body: Record<string, string>): Promise<any> {
    const res = await fetch(`${this.authBase}/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(body),
      signal: AbortSignal.timeout(this.cfg.timeoutMs),
    });
    return { status: res.status, data: await res.json().catch(() => ({})) };
  }
  private storeToken(data: any): Promise<void> {
    return this.saveToken({
      access_token: data.access_token,
      refresh_token: data.refresh_token || this.token?.refresh_token,
      expires_at: Date.now() + (Number(data.expires_in || 3600) - 60) * 1000,
    });
  }
  private async startDeviceLogin(): Promise<DeviceLogin> {
    if (!this.cfg.clientId) throw new Error("Modo graph: falta CLIENT_ID (registro de aplicación de Entra ID). Usa el modo cookies si no lo tienes.");
    const res = await fetch(`${this.authBase}/devicecode`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: this.cfg.clientId, scope: SCOPES }),
      signal: AbortSignal.timeout(this.cfg.timeoutMs),
    });
    const d: any = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`No se pudo iniciar el login: ${d.error_description || d.error || res.status}`);
    this.lastLoginError = "";
    const interval = Math.max(Number(d.interval || 5), 2) * 1000;
    const deadline = Date.now() + Number(d.expires_in || 900) * 1000;
    this.pending = (async () => {
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, interval));
        const { status, data } = await this.tokenRequest({ grant_type: "urn:ietf:params:oauth:grant-type:device_code", client_id: this.cfg.clientId, device_code: d.device_code });
        if (status === 200 && data.access_token) return this.storeToken(data);
        if (data.error === "authorization_pending" || data.error === "slow_down") continue;
        this.lastLoginError = data.error_description || data.error || `HTTP ${status}`;
        return;
      }
      this.lastLoginError = "El código de inicio de sesión ha caducado";
    })().finally(() => {
      this.pending = null;
    });
    return { user_code: d.user_code, verification_uri: d.verification_uri, message: d.message, expires_in: d.expires_in };
  }
  private async graphToken(): Promise<string> {
    if (this.cfg.accessToken) return this.cfg.accessToken;
    await this.loadToken();
    if (!this.token) throw new Error("Sin sesión de OneDrive. Usa onedrive_login.");
    if (Date.now() < this.token.expires_at) return this.token.access_token;
    if (!this.token.refresh_token || !this.cfg.clientId) throw new Error("La sesión ha caducado. Usa onedrive_login.");
    const { status, data } = await this.tokenRequest({ grant_type: "refresh_token", client_id: this.cfg.clientId, refresh_token: this.token.refresh_token, scope: SCOPES });
    if (status !== 200 || !data.access_token) {
      await this.saveToken(null);
      throw new Error("No se pudo renovar la sesión. Usa onedrive_login.");
    }
    await this.storeToken(data);
    return this.token!.access_token;
  }

  // ---------- cookies ----------
  private async cookieHeader(host: string): Promise<string> {
    await this.loadCookies();
    const now = Date.now() / 1000;
    if (this.cookies?.length) {
      const pairs = this.cookies
        .filter((c) => (c.expires < 0 || c.expires > now) && (c.domain.startsWith(".") ? host === c.domain.slice(1) || host.endsWith(c.domain) : host === c.domain))
        .map((c) => `${c.name}=${c.value}`);
      if (pairs.length) return pairs.join("; ");
    }
    if (this.cfg.cookie) return this.cfg.cookie;
    throw new Error("Sin sesión de SharePoint. Usa onedrive_login (navegador) o rellena COOKIE en la configuración del plugin.");
  }

  private allowedHost(host: string): boolean {
    if (this.cfg.mode === "graph") return host === "graph.microsoft.com";
    const { myUrl, rootUrl } = this.urls;
    return host === new URL(myUrl).host || host === new URL(rootUrl).host;
  }

  /** Form digest para escrituras en SharePoint con cookies (cacheado por sitio). */
  private async digest(site: string): Promise<string> {
    const c = this.digests.get(site);
    if (c && c.until > Date.now()) return c.value;
    const res = await this.raw("POST", `${site}/_api/contextinfo`, undefined, { Accept: "application/json;odata=nometadata" }, false);
    const d: any = await res.json();
    const value = d.FormDigestValue;
    if (!value) throw new Error("SharePoint no devolvió el form digest");
    this.digests.set(site, { value, until: Date.now() + (Number(d.FormDigestTimeoutSeconds || 1800) - 60) * 1000 });
    return value;
  }

  private async raw(method: string, full: string, b: BodyInit | undefined, headers: Record<string, string>, withDigest = true): Promise<Response> {
    const u = new URL(full);
    if (u.protocol !== "https:" || !this.allowedHost(u.host.toLowerCase())) throw new Error("URL no permitida");
    const h: Record<string, string> = { Accept: "application/json", ...headers };
    if (this.cfg.mode === "graph") h.Authorization = `Bearer ${await this.graphToken()}`;
    else {
      await this.loadCookies();
      if (this.cookies?.length && !this.derived.has(u.host.toLowerCase())) {
        this.derived.add(u.host.toLowerCase());
        await this.ensureHostSession(u.host.toLowerCase()).catch(() => false);
      }
      h.Cookie = await this.cookieHeader(u.host.toLowerCase());
      if (withDigest && method !== "GET") h["X-RequestDigest"] = await this.digest(siteOf(full));
    }
    const res = await fetch(full, { method, headers: h, body: b, redirect: "manual", signal: AbortSignal.timeout(this.cfg.timeoutMs) });
    if (res.status >= 300 && res.status < 400) throw new Error("La sesión de SharePoint no es válida o ha caducado. Usa onedrive_login.");
    if (!res.ok) {
      const d: any = await res.json().catch(() => ({}));
      const m = d?.error?.message?.value || d?.error?.message || d?.["odata.error"]?.message?.value || res.statusText;
      const code = String(d?.error?.code || d?.["odata.error"]?.code || "");
      if (this.cfg.mode === "cookies" && (res.status === 401 || res.status === 403) && !code.includes("accessDenied"))
        throw new SpError(`SharePoint ${res.status}: ${m}. Si la sesión ha caducado, usa onedrive_login.`, res.status, code);
      throw new SpError(`${this.cfg.mode === "graph" ? "Graph" : "SharePoint"} ${method} ${res.status}: ${m}`, res.status, code);
    }
    return res;
  }

  /** Raíz de la API con forma Graph: Graph v1.0 o <sitio>/_api/v2.0. */
  private apiRoot(loc: Loc = {}): string {
    if (this.cfg.mode === "graph") return GRAPH;
    return `${loc.siteUrl ? checkSite(loc.siteUrl) : this.urls.myUrl}/_api/v2.0`;
  }

  /** Petición con forma Graph. `url` relativa a la raíz de la ubicación o absoluta (host permitido). */
  async request(method: string, url: string, body?: BodyInit | object, headers: Record<string, string> = {}, loc: Loc = {}): Promise<Response> {
    const full = url.startsWith("https://") ? url : this.apiRoot(loc) + url;
    let b: BodyInit | undefined;
    if (body !== undefined && (typeof body === "string" || body instanceof Uint8Array || body instanceof ArrayBuffer)) b = body as BodyInit;
    else if (body !== undefined) {
      b = JSON.stringify(body);
      headers = { ...headers, "Content-Type": "application/json" };
    }
    return this.raw(method, full, b, headers);
  }
  async json(method: string, url: string, body?: object, loc: Loc = {}): Promise<any> {
    const res = await this.request(method, url, body, {}, loc);
    return res.status === 204 ? {} : res.json();
  }
  private async spJson(url: string): Promise<any> {
    const res = await this.raw("GET", url, undefined, { Accept: "application/json;odata=nometadata" });
    return res.json();
  }
  private async spPost(url: string, body?: BodyInit | object, headers: Record<string, string> = {}): Promise<any> {
    let b: BodyInit | undefined;
    const h: Record<string, string> = { Accept: "application/json;odata=nometadata", ...headers };
    if (body !== undefined && !(typeof body === "string" || body instanceof Uint8Array || body instanceof ArrayBuffer)) {
      b = JSON.stringify(body);
      h["Content-Type"] = "application/json;odata=nometadata";
    } else b = body as BodyInit | undefined;
    const res = await this.raw("POST", url, b, h);
    if (res.status === 204) return {};
    const t = await res.text();
    return t ? JSON.parse(t) : {};
  }

  // ---------- alternativa: API REST clásica (/_api/web) ----------
  /** Hosts en los que /_api/v2.0 ha dado 403 en esta sesión: se va directo a la API clásica. */
  readonly classicHosts = new Set<string>();
  private personalUrl = "";
  private roots = new Map<string, string>();

  private siteHost(loc: Loc): string {
    return new URL(loc.siteUrl ? checkSite(loc.siteUrl) : this.urls.myUrl).host.toLowerCase();
  }

  /** Ejecuta la operación con /_api/v2.0 y, en modo cookies, si da 403 (o 401 no de sesión) la repite con la API clásica. */
  private async fb<T>(loc: Loc, v2: () => Promise<T>, classic: () => Promise<T>): Promise<T> {
    if (this.cfg.mode === "graph") return v2();
    const host = this.siteHost(loc);
    if (!this.classicHosts.has(host)) {
      try {
        return await v2();
      } catch (e) {
        if (!(e instanceof SpError) || (e.status !== 403 && e.status !== 401)) throw e;
        if (e.status === 403) this.classicHosts.add(host);
        console.error(`OneDrive: /_api/v2.0 respondió ${e.status} en ${host}; se usa la API clásica de SharePoint`);
      }
    }
    try {
      return await classic();
    } catch (e) {
      if (e instanceof SpError && e.status === 403)
        throw new Error("Sin permiso real sobre el recurso: pide acceso al propietario (no es un problema de sesión)");
      throw e;
    }
  }

  /** URL del OneDrive personal del usuario (https://<tenant>-my.sharepoint.com/personal/<usuario>). */
  private async personalSite(): Promise<string> {
    if (this.personalUrl) return this.personalUrl;
    const d = await this.spJson(`${this.urls.myUrl}/_api/SP.UserProfiles.PeopleManager/GetMyProperties?$select=PersonalUrl`);
    const u = siteFromWebUrl(String(d.PersonalUrl || ""));
    if (!u) throw new Error("No se pudo resolver la URL de tu OneDrive personal (PersonalUrl)");
    return (this.personalUrl = u);
  }

  /** Sitio y carpeta raíz (relativa al servidor) de una ubicación en la API clásica. */
  private async classicRoot(loc: Loc): Promise<{ site: string; origin: string; root: string }> {
    const site = loc.siteUrl ? checkSite(loc.siteUrl) : await this.personalSite();
    const origin = new URL(site).origin;
    const key = `${site}|${loc.driveId || ""}|${loc.itemId || ""}`;
    let root = this.roots.get(key);
    if (!root) {
      const sel = "?$select=ServerRelativeUrl";
      if (loc.itemId) {
        const g = asGuid(loc.itemId);
        if (!g) throw new Error("Este itemId es de la API v2.0 y no sirve con la API clásica de SharePoint (el tenant bloquea v2.0 con cookies). Usa siteUrl + path (ruta relativa a la biblioteca) o el itemId GUID que devuelven onedrive_shared_with_me/onedrive_info en este modo.");
        const f = await this.spJson(`${site}/_api/web/GetFolderById('${g}')${sel}`).catch(() => this.spJson(`${site}/_api/web/GetFileById('${g}')${sel}`));
        root = f.ServerRelativeUrl as string;
      } else if (loc.driveId) {
        const d = decodeDriveId(loc.driveId);
        if (!d) throw new Error("driveId no reconocible por la API clásica: usa siteUrl + path");
        root = (await this.spJson(`${site}/_api/web/lists(guid'${d.listId}')/RootFolder${sel}`)).ServerRelativeUrl as string;
      } else {
        root = await this.spJson(`${site}/_api/web/DefaultDocumentLibrary/RootFolder${sel}`)
          .then((x) => x.ServerRelativeUrl as string)
          .catch(() => `${new URL(site).pathname.replace(/\/+$/, "")}/Documents`);
      }
      if (!root) throw new Error("No se pudo resolver la carpeta de la ubicación");
      this.roots.set(key, root);
    }
    return { site, origin, root };
  }

  /** Metadatos clásicos de una ruta relativa a la ubicación (carpeta o fichero) en forma Graph. */
  private async classicItem(p: string, loc: Loc): Promise<{ item: any; site: string; origin: string; root: string; sru: string }> {
    const r = await this.classicRoot(loc);
    const sru = joinServer(r.root, norm(p));
    const fo = await this.spJson(`${r.site}/_api/web/GetFolderByServerRelativePath(decodedurl='${pathLit(sru)}')?$select=Exists,Name,ServerRelativeUrl,ItemCount,TimeLastModified,UniqueId`).catch(() => null);
    if (fo?.Exists) return { item: classicToGraph(fo, "folder", r.origin, r.root), sru, ...r };
    const fi = await this.spJson(`${r.site}/_api/web/GetFileByServerRelativePath(decodedurl='${pathLit(sru)}')?$select=Name,ServerRelativeUrl,Length,TimeLastModified,UniqueId`);
    return { item: classicToGraph(fi, "file", r.origin, r.root), sru, ...r };
  }
  private async classicExists(site: string, sru: string): Promise<boolean> {
    const fo = await this.spJson(`${site}/_api/web/GetFolderByServerRelativePath(decodedurl='${pathLit(sru)}')?$select=Exists`).catch(() => null);
    if (fo?.Exists) return true;
    const fi = await this.spJson(`${site}/_api/web/GetFileByServerRelativePath(decodedurl='${pathLit(sru)}')?$select=Exists`).catch(() => null);
    return !!fi?.Exists;
  }
  private kindUrl(site: string, item: any, sru: string): string {
    return `${site}/_api/web/${item.folder ? "GetFolderByServerRelativePath" : "GetFileByServerRelativePath"}(decodedurl='${pathLit(sru)}')`;
  }

  // ---------- sesión por host (raíz del tenant y -my) ----------
  /** Hosts con cookie FedAuth guardada (solo nombres de host, nunca valores). */
  async sessionHosts(): Promise<string[]> {
    await this.loadCookies();
    const now = Date.now() / 1000;
    return [...new Set((this.cookies || []).filter((c) => c.name === "FedAuth" && (c.expires < 0 || c.expires > now)).map((c) => c.domain.replace(/^\./, "").toLowerCase()))];
  }

  /** Si falta FedAuth para el host pero hay rtFa (dominio .sharepoint.com), la deriva con el flujo de
   *  autenticación de SharePoint (_forms/default.aspx → Set-Cookie FedAuth). Best effort; nunca registra valores. */
  async ensureHostSession(host: string): Promise<boolean> {
    if (this.cfg.mode !== "cookies") return true;
    host = host.toLowerCase();
    if (!this.allowedHost(host)) return false;
    if ((await this.sessionHosts()).includes(host)) return true;
    if (!this.cookies?.some((c) => c.name === "rtFa")) return false;
    let url = `https://${host}/_forms/default.aspx?ReturnUrl=%2f_layouts%2f15%2fAuthenticate.aspx%3fSource%3d%252F&Source=cookie`;
    const got: StoredCookie[] = [];
    for (let i = 0; i < 5; i++) {
      const u = new URL(url);
      if (u.protocol !== "https:" || !this.allowedHost(u.host.toLowerCase())) break;
      const res = await fetch(url, { headers: { Cookie: await this.cookieHeader(u.host.toLowerCase()) }, redirect: "manual", signal: AbortSignal.timeout(this.cfg.timeoutMs) }).catch(() => null);
      if (!res) break;
      for (const sc of res.headers.getSetCookie?.() || []) {
        const [nv] = sc.split(";");
        const k = nv.indexOf("=");
        const name = nv.slice(0, k).trim();
        const value = nv.slice(k + 1).trim();
        if (name === "FedAuth" && value) got.push({ name, value, domain: u.host.toLowerCase(), path: "/", expires: -1 });
      }
      const loc = res.headers.get("location");
      if (got.length || !loc || res.status < 300 || res.status >= 400) break;
      url = new URL(loc, url).toString();
    }
    if (!got.length) return false;
    await this.saveCookies([...(this.cookies || []).filter((c) => !(c.name === "FedAuth" && c.domain.replace(/^\./, "").toLowerCase() === host)), ...got]);
    console.error(`OneDrive: sesión derivada para ${host}`);
    return true;
  }

  /** Sigue (sin cuerpo) las redirecciones de un enlace con token usando la sesión; devuelve la URL final en el tenant. */
  private async followLink(link: string): Promise<string> {
    let url = link;
    for (let i = 0; i < 8; i++) {
      const u = new URL(url);
      const host = u.host.toLowerCase();
      if (u.protocol !== "https:" || !this.allowedHost(host)) throw new Error("El enlace redirige fuera del tenant configurado");
      const h: Record<string, string> = {};
      if (this.cfg.mode === "cookies") h.Cookie = await this.cookieHeader(host);
      const res = await fetch(url, { headers: h, redirect: "manual", signal: AbortSignal.timeout(this.cfg.timeoutMs) });
      const loc = res.headers.get("location");
      await res.body?.cancel().catch(() => {});
      if (res.status >= 300 && res.status < 400 && loc) {
        const next = new URL(loc, url);
        if (/login\.microsoftonline\.com|_forms\/default\.aspx/i.test(next.href)) throw new Error("La sesión de SharePoint no vale para este enlace. Usa onedrive_login.");
        url = next.toString();
        continue;
      }
      if (res.status === 403 || res.status === 404) throw new Error(`SharePoint ${res.status}: sin acceso al enlace (pide acceso al propietario)`);
      return url;
    }
    throw new Error("Demasiadas redirecciones al resolver el enlace");
  }

  /** Resuelve un enlace de SharePoint/OneDrive a ubicación navegable: siteUrl + driveId + ruta relativa a la biblioteca. */
  async resolveLink(link: string) {
    if (isTeamsLink(link)) return this.resolveTeamsLink(link);
    if (this.cfg.mode === "graph") {
      const id = "u!" + Buffer.from(link.trim()).toString("base64").replace(/=+$/, "").replace(/\//g, "_").replace(/\+/g, "-");
      const i = await this.json("GET", `/shares/${id}/driveItem?$select=id,name,folder,file,size,webUrl,lastModifiedDateTime,parentReference`);
      const folder = !!i.folder;
      return { name: i.name, type: folder ? "folder" : "file", driveId: i.parentReference?.driveId, itemId: folder ? i.id : undefined, path: folder ? "/" : undefined, fileItemId: folder ? undefined : i.id, webUrl: i.webUrl };
    }
    let p = parseSharePointLink(link);
    if (!this.allowedHost(p.host)) throw new Error(`El enlace es de ${p.host}, que no pertenece al tenant configurado (TENANT_URL)`);
    await this.ensureHostSession(p.host).catch(() => false);
    if (p.needsRedirect) {
      const final = await this.followLink(link);
      p = parseSharePointLink(final);
      if (p.needsRedirect) throw new Error("No se pudo resolver la ruta del enlace con token");
    }
    let site = checkSite(p.siteUrl);
    let sru = p.serverRelativePath;
    if (!sru && p.sourceDoc) sru = (await this.spJson(`${site}/_api/web/GetFileById('${p.sourceDoc}')?$select=ServerRelativeUrl`)).ServerRelativeUrl;
    if (!sru) sru = new URL(site).pathname;
    const drives = await this.siteDrives(site);
    const libs = drives.filter((d: any) => d.webUrl).map((d: any) => ({ driveId: d.driveId as string, name: d.name as string, root: decodeURIComponent(new URL(d.webUrl).pathname) }));
    const lib = pickLibrary<{ driveId: string; name: string; root: string }>(sru, libs);
    if (!lib) {
      return { kind: "site", siteUrl: site, name: decodeURIComponent(site.split("/").pop() || site), libraries: drives.map((d: any) => ({ name: d.name, driveId: d.driveId })) };
    }
    const loc: Loc = { siteUrl: site, driveId: lib.driveId };
    const info = await this.info(lib.rel, loc);
    const folder = info.type === "folder";
    return {
      kind: "item",
      name: lib.rel === "/" ? lib.name : info.name,
      type: info.type,
      siteUrl: site,
      driveId: lib.driveId,
      library: lib.name,
      path: lib.rel,
      folderPath: folder ? lib.rel : lib.rel.slice(0, lib.rel.lastIndexOf("/")) || "/",
      webUrl: info.webUrl,
      size: info.size,
      modified: info.modified,
    };
  }

  // ---------- Operaciones ----------

  async me() {
    if (this.cfg.mode === "graph") {
      const [u, d] = await Promise.all([this.json("GET", "/me?$select=displayName,userPrincipalName"), this.json("GET", "/me/drive?$select=driveType,quota,webUrl")]);
      return { user: u.displayName, upn: u.userPrincipalName, driveType: d.driveType, webUrl: d.webUrl, quota: d.quota, mode: "graph" };
    }
    const { myUrl } = this.urls;
    const u = await this.spJson(`${myUrl}/_api/web/currentuser?$select=Title,Email,UserPrincipalName`);
    const d = await this.json("GET", "/me/drive").catch(() => ({}) as any);
    return { user: u.Title, upn: u.UserPrincipalName || u.Email, driveType: d.driveType, webUrl: d.webUrl, quota: d.quota, mode: "cookies", source: await this.sessionSource(), sessionHosts: await this.sessionHosts() };
  }

  /** Elementos que otros han compartido con el usuario (driveId/itemId y, con cookies, siteUrl). */
  async sharedWithMe(top = 100) {
    return this.fb({}, () => this.sharedWithMeV2(top), () => this.sharedWithMeClassic(top));
  }
  private async sharedWithMeV2(top: number) {
    const d = await this.json("GET", `/me/drive/sharedWithMe?$top=${Math.min(top, 200)}`);
    return (d.value || []).slice(0, top).map((i: any) => {
      const r = i.remoteItem || i;
      return {
        ...summarize({ ...r, name: i.name || r.name }),
        driveId: r.parentReference?.driveId,
        itemId: r.id,
        ...(this.cfg.mode === "cookies" ? { siteUrl: siteFromWebUrl(r.webUrl || i.webUrl) } : {}),
        sharedBy: r.shared?.sharedBy?.user?.displayName || r.shared?.owner?.user?.displayName,
      };
    });
  }
  /** Compartido conmigo con la búsqueda clásica (best effort: depende del índice de búsqueda). */
  private async sharedWithMeClassic(top: number) {
    const { myUrl, rootUrl } = this.urls;
    const u = await this.spJson(`${myUrl}/_api/web/currentuser?$select=Email,UserPrincipalName`);
    const who = String(u.Email || u.UserPrincipalName || "").replace(/["']/g, "");
    if (!who) throw new Error("No se pudo resolver tu usuario para buscar lo compartido contigo");
    const qt = `'SharedWithUsersOWSUSER:"${who}" -AuthorOWSUSER:"${who}"'`;
    const sel = "'Title,Filename,Path,Size,LastModifiedTime,IsContainer,ContentClass,UniqueId,SiteId,WebId,ListId,SPWebUrl,Author'";
    const d = await this.spJson(`${rootUrl}/_api/search/query?querytext=${encodeURIComponent(qt)}&selectproperties=${encodeURIComponent(sel)}&rowlimit=${Math.min(top, 200)}&trimduplicates=false`);
    const rows = d?.PrimaryQueryResult?.RelevantResults?.Table?.Rows || [];
    return rows.slice(0, top).map((row: any) => {
      const c = searchCells(row);
      const g = searchToGraph(c);
      return {
        ...summarize(g),
        driveId: encodeDriveId(c.SiteId, c.WebId, c.ListId),
        itemId: asGuid(c.UniqueId) || undefined,
        siteUrl: siteFromWebUrl(c.SPWebUrl || c.Path),
        sharedBy: (c.Author || "").split(";")[0] || undefined,
      };
    });
  }

  /**
   * Sitios de SharePoint accesibles (la búsqueda ya filtra por permisos). Query vacía = todos los sitios, paginados con
   * top/skip; en la primera página se incluyen primero los seguidos. Cada sitio lleva followed. Con cookies, siteId es la URL.
   */
  async sites(q: string, top = 50, skip = 0): Promise<{ items: Site[]; more: boolean; total?: number }> {
    top = Math.max(1, Math.min(top, 200));
    skip = Math.max(0, skip);
    if (this.cfg.mode === "graph") {
      const followed: Site[] = await this.json("GET", `/me/followedSites?$top=200`)
        .then((d: any) => (d.value || []).map((s: any) => ({ siteId: s.id, name: s.displayName || s.name, webUrl: s.webUrl, description: s.description })))
        .catch(() => []);
      // /sites?search no admite $skip: se piden top+skip y se recorta (máx. 999)
      const d = await this.json("GET", `/sites?search=${encodeURIComponent(q.trim() || "*")}&$top=${Math.min(top + skip + 1, 999)}`);
      const all = (d.value || []).map((s: any) => ({ siteId: s.id, name: s.displayName || s.name, webUrl: s.webUrl, description: s.description }));
      const page = all.slice(skip, skip + top);
      return { items: mergeSites(followed, page, q, skip === 0), more: all.length > skip + top };
    }
    const { myUrl, rootUrl } = this.urls;
    // Seguidos en todas las páginas para poder marcarlos (solo se anteponen en la primera)
    const followed: Site[] = await this.spJson(`${myUrl}/_api/social.following/my/followed(types=4)`)
      .then((d: any) => (d.value || []).map((s: any) => ({ siteId: s.Uri || s.Url, name: s.Name, webUrl: s.Uri || s.Url, description: "" })))
      .catch(() => []);
    const qt = `'${siteQuery(q).replace(/'/g, "''")}'`;
    // Sin sortlist: Title no es ordenable en SharePoint Online y el servicio responde 400
    // («We didn't understand your search terms»). Se ordena localmente.
    const d = await this.spJson(
      `${rootUrl}/_api/search/query?querytext=${encodeURIComponent(qt)}&selectproperties=${encodeURIComponent("'Title,Path,Description'")}&rowlimit=${top}&startrow=${skip}&trimduplicates=false`,
    );
    const rel = d?.PrimaryQueryResult?.RelevantResults || {};
    const rows = rel.Table?.Rows || [];
    const found: Site[] = rows.map((r: any) => {
      const c: Record<string, string> = Object.fromEntries((r.Cells || []).map((x: any) => [x.Key, x.Value]));
      return { siteId: c.Path, name: c.Title, webUrl: c.Path, description: c.Description || "" };
    });
    found.sort((a, b) => (a.name || "").localeCompare(b.name || "", "es", { sensitivity: "base" }));
    const total = Number(rel.TotalRows) || undefined;
    return { items: mergeSites(followed, found, q, skip === 0), more: total ? skip + rows.length < total : rows.length === top, total };
  }

  /** Bibliotecas de documentos de un sitio. Con cookies, siteId es la URL del sitio y se devuelve siteUrl. */
  async siteDrives(siteId: string) {
    if (this.cfg.mode === "graph") {
      if (!/^[A-Za-z0-9.,\-_]+$/.test(siteId)) throw new Error("siteId no válido");
      const d = await this.json("GET", `/sites/${encodeURIComponent(siteId)}/drives?$select=id,name,driveType,webUrl,description`);
      return (d.value || []).map((x: any) => ({ driveId: x.id, name: x.name, driveType: x.driveType, webUrl: x.webUrl, description: x.description }));
    }
    const siteUrl = checkSite(siteId);
    return this.fb(
      { siteUrl },
      async () => {
        const d = await this.json("GET", "/drives", undefined, { siteUrl });
        return (d.value || []).map((x: any) => ({ driveId: x.id, siteUrl, name: x.name, driveType: x.driveType, webUrl: x.webUrl, description: x.description }));
      },
      async () => {
        const origin = new URL(siteUrl).origin;
        const [s, w, l] = await Promise.all([
          this.spJson(`${siteUrl}/_api/site?$select=Id`),
          this.spJson(`${siteUrl}/_api/web?$select=Id`),
          this.spJson(`${siteUrl}/_api/web/lists?$filter=BaseTemplate eq 101 and Hidden eq false&$select=Id,Title,Description,RootFolder/ServerRelativeUrl&$expand=RootFolder`),
        ]);
        return (l.value || []).map((x: any) => ({
          driveId: encodeDriveId(s.Id, w.Id, x.Id),
          siteUrl,
          name: x.Title,
          driveType: "documentLibrary",
          webUrl: x.RootFolder?.ServerRelativeUrl ? origin + encodeURI(x.RootFolder.ServerRelativeUrl) : undefined,
          description: x.Description,
        }));
      },
    );
  }

  // ---------- Equipos de Teams (sitios conectados a grupo de M365) ----------
  /** KQL de equipos que funcionó en este tenant (índice en teamQueries), para no reintentar las demás. */
  private teamQueryIdx = -1;

  /** Búsqueda clásica de sitios: filas con Title, Path, Description, GroupId, SiteGroupId, RelatedGroupId, WebTemplate. */
  private async searchSites(kql: string, top: number, skip: number) {
    const sel = "'Title,Path,Description,GroupId,SiteGroupId,RelatedGroupId,WebTemplate'";
    // Sin sortlist: Title no es ordenable (400). Se ordena en local.
    const d = await this.spJson(
      `${this.urls.rootUrl}/_api/search/query?querytext=${encodeURIComponent(`'${kql.replace(/'/g, "''")}'`)}&selectproperties=${encodeURIComponent(sel)}&rowlimit=${top}&startrow=${skip}&trimduplicates=false`,
    );
    const rel = d?.PrimaryQueryResult?.RelevantResults || {};
    const rows: Record<string, string>[] = (rel.Table?.Rows || []).map(searchCells);
    return { rows, total: Number(rel.TotalRows) || 0 };
  }

  /**
   * Equipos de Teams del usuario: modo graph /me/joinedTeams; modo cookies, búsqueda de sitios de grupo (WebTemplate:GROUP
   * y alternativas) excluyendo sitios de canal privado. Paginado con top/skip; orden alfabético local.
   */
  async teams(q: string, top = 50, skip = 0): Promise<{ items: { teamId: string; groupId?: string; name: string; siteUrl?: string; description?: string }[]; more: boolean; total?: number; query?: string }> {
    top = Math.max(1, Math.min(top, 200));
    skip = Math.max(0, skip);
    const byName = (a: { name: string }, b: { name: string }) => (a.name || "").localeCompare(b.name || "", "es", { sensitivity: "base" });
    if (this.cfg.mode === "graph") {
      const d = await this.json("GET", "/me/joinedTeams?$select=id,displayName,description");
      const t = q.trim().toLowerCase();
      const all = (d.value || [])
        .map((x: any) => ({ teamId: x.id, groupId: x.id, name: x.displayName, description: x.description || "" }))
        .filter((x: any) => !t || `${x.name} ${x.description}`.toLowerCase().includes(t))
        .sort(byName);
      return { items: all.slice(skip, skip + top), more: all.length > skip + top, total: all.length };
    }
    const cands = teamQueries(q);
    const order = this.teamQueryIdx >= 0 ? [this.teamQueryIdx] : cands.map((_, i) => i);
    let lastErr: unknown = null;
    for (const i of order) {
      const c = cands[i];
      let r;
      try {
        r = await this.searchSites(c.kql, c.localFilter ? 200 : top, c.localFilter ? 0 : skip);
      } catch (e) {
        lastErr = e; // p.ej. 400 si la propiedad no es consultable: siguiente candidata
        continue;
      }
      let rows = r.rows.filter((x) => !isChannelSite(x.WebTemplate));
      if (c.localFilter) rows = rows.filter((x) => rowGroupId(x));
      if (!rows.length && !(this.teamQueryIdx === i)) continue;
      if (q.trim() === "") this.teamQueryIdx = i;
      const items = rows.map((x) => ({ teamId: x.Path, groupId: rowGroupId(x) || undefined, name: x.Title, siteUrl: x.Path, description: x.Description || "" })).sort(byName);
      if (c.localFilter) return { items: items.slice(skip, skip + top), more: items.length > skip + top, total: items.length, query: c.kql };
      return { items, more: r.total ? skip + r.rows.length < r.total : r.rows.length === top, total: r.total || undefined, query: c.kql };
    }
    if (lastErr && order.length === 1) throw lastErr;
    return { items: [], more: false, total: 0 };
  }

  /** Sitio raíz de un grupo de M365 por su GUID (modo cookies). Prueba varias propiedades y se queda con la primera que responda. */
  async groupSite(groupId: string): Promise<{ siteUrl: string; name: string }> {
    const g = asGuid(groupId);
    if (!g) throw new Error("groupId no válido");
    for (const kql of groupSiteQueries(g)) {
      const r = await this.searchSites(kql, 5, 0).catch(() => null);
      const row = r?.rows.find((x) => !isChannelSite(x.WebTemplate) && x.Path) || r?.rows.find((x) => x.Path);
      if (row) return { siteUrl: checkSite(row.Path), name: row.Title };
    }
    throw new Error("No se encontró el sitio de SharePoint del equipo (¿no eres miembro o la búsqueda aún no lo ha indexado?). Prueba con «Obtener vínculo» de la pestaña Archivos del canal");
  }

  /** Biblioteca por defecto del sitio («Documentos compartidos»/Shared Documents): driveId, nombre y carpeta raíz. */
  async defaultDrive(siteUrl: string): Promise<{ driveId: string; name: string; root: string; webUrl?: string }> {
    siteUrl = checkSite(siteUrl);
    const drives = await this.siteDrives(siteUrl);
    const rootSru: string = await this.spJson(`${siteUrl}/_api/web/DefaultDocumentLibrary/RootFolder?$select=ServerRelativeUrl`)
      .then((x) => x.ServerRelativeUrl as string)
      .catch(() => "");
    const withRoot = drives.filter((d: any) => d.webUrl).map((d: any) => ({ ...d, root: decodeURIComponent(new URL(d.webUrl).pathname) }));
    const hit =
      (rootSru && withRoot.find((d: any) => d.root.toLowerCase() === rootSru.toLowerCase())) ||
      withRoot.find((d: any) => /\/(shared documents|documentos compartidos|documents)$/i.test(d.root)) ||
      withRoot[0];
    if (!hit) throw new Error("El sitio del equipo no tiene bibliotecas visibles");
    return { driveId: hit.driveId, name: hit.name, root: hit.root, webUrl: hit.webUrl };
  }

  /**
   * «Canales» de un equipo. Modo cookies (teamId = URL del sitio): carpetas de primer nivel de la biblioteca por defecto
   * (cada canal estándar es una carpeta) + sitios de canales privados/compartidos localizables por búsqueda
   * (WebTemplate:TEAMCHANNEL + RelatedGroupId, best effort). Modo graph (teamId = id del grupo): /teams/{id}/channels y
   * su filesFolder.
   */
  async teamChannels(teamId: string, groupId?: string) {
    if (this.cfg.mode === "graph") {
      const g = asGuid(teamId);
      if (!g) throw new Error("teamId no válido (id del grupo/equipo)");
      const [drive, ch] = await Promise.all([
        this.json("GET", `/groups/${g}/drive?$select=id,name,webUrl`),
        this.json("GET", `/teams/${g}/channels?$select=id,displayName,membershipType`),
      ]);
      const channels = await Promise.all(
        (ch.value || []).map(async (c: any) => {
          const f = await this.json("GET", `/teams/${g}/channels/${encodeURIComponent(c.id)}/filesFolder`).catch(() => null);
          return { name: c.displayName, membershipType: c.membershipType || "standard", channelId: c.id, driveId: f?.parentReference?.driveId, itemId: f?.id, path: "/", webUrl: f?.webUrl };
        }),
      );
      return { teamId: g, library: { driveId: drive.id, name: drive.name, webUrl: drive.webUrl }, channels: channels.sort((a, b) => a.name.localeCompare(b.name, "es")), privateChannelsNote: "" };
    }
    const siteUrl = checkSite(teamId);
    const lib = await this.defaultDrive(siteUrl);
    const loc: Loc = { siteUrl, driveId: lib.driveId };
    const items: any[] = await this.list("/", 1000, loc);
    const channels: any[] = items
      .filter((i) => i.type === "folder" && !/^forms$/i.test(i.name))
      .map((i) => ({ name: i.name, membershipType: "standard", siteUrl, driveId: lib.driveId, path: "/" + i.name, webUrl: i.webUrl }));
    let note = "";
    let gid = groupId ? asGuid(groupId) : null;
    if (!gid) {
      const r = await this.searchSites(`contentclass:STS_Site Path:"${siteUrl}"`, 1, 0).catch(() => null);
      gid = r?.rows[0] ? rowGroupId(r.rows[0]) || null : null;
    }
    if (gid) {
      let found = false;
      for (const kql of channelSiteQueries(gid)) {
        const r = await this.searchSites(kql, 100, 0).catch(() => null);
        if (!r?.rows.length) continue;
        found = true;
        for (const x of r.rows) {
          if (!x.Path || siteKey(x.Path) === siteKey(siteUrl)) continue;
          channels.push({ name: x.Title, membershipType: "private", siteUrl: x.Path, webUrl: x.Path });
        }
        break;
      }
      if (!found) note = "No se encontraron sitios de canales privados/compartidos (puede que no haya o que no seas miembro); si tienes el enlace del canal, ábrelo con «Abrir enlace».";
    } else note = "No se pudo obtener el groupId del sitio: los canales privados/compartidos no se listan.";
    channels.sort((a, b) => a.name.localeCompare(b.name, "es", { sensitivity: "base" }));
    return { teamId: siteUrl, siteUrl, library: { driveId: lib.driveId, name: lib.name, webUrl: lib.webUrl }, channels, privateChannelsNote: note };
  }

  /** Resuelve un enlace de equipo/canal de Teams a ubicación navegable (tenantId del enlace se ignora). */
  private async resolveTeamsLink(link: string) {
    const t = parseTeamsLink(link);
    if (this.cfg.mode === "graph") {
      if (t.threadId && t.kind === "channel") {
        const f = await this.json("GET", `/teams/${t.groupId}/channels/${encodeURIComponent(t.threadId)}/filesFolder`);
        return { kind: "item", source: "teams", name: f.name || t.channelName, type: "folder", driveId: f.parentReference?.driveId, itemId: f.id, path: "/", folderPath: "/", webUrl: f.webUrl, groupId: t.groupId };
      }
      const d = await this.json("GET", `/groups/${t.groupId}/drive?$select=id,name,webUrl`);
      return { kind: "item", source: "teams", name: d.name, type: "folder", driveId: d.id, library: d.name, path: "/", folderPath: "/", webUrl: d.webUrl, groupId: t.groupId };
    }
    const site = await this.groupSite(t.groupId);
    const lib = await this.defaultDrive(site.siteUrl);
    const base = { kind: "item", source: "teams", type: "folder", siteUrl: site.siteUrl, driveId: lib.driveId, library: lib.name, team: site.name, groupId: t.groupId };
    if (t.channelName) {
      const p = "/" + t.channelName;
      const info = await this.info(p, { siteUrl: site.siteUrl, driveId: lib.driveId }).catch(() => null);
      if (info && info.type === "folder") return { ...base, name: `${site.name} › ${t.channelName}`, path: p, folderPath: p, webUrl: info.webUrl };
      // Canal privado/compartido: sitio propio
      for (const kql of channelSiteQueries(t.groupId)) {
        const r = await this.searchSites(kql, 100, 0).catch(() => null);
        const row = r?.rows.find((x) => (x.Title || "").toLowerCase().endsWith(t.channelName!.toLowerCase()) || decodeURIComponent(x.Path || "").toLowerCase().endsWith("-" + t.channelName!.toLowerCase().replace(/\s+/g, "")));
        if (row) {
          const s = checkSite(row.Path);
          const l = await this.defaultDrive(s);
          return { ...base, siteUrl: s, driveId: l.driveId, library: l.name, name: `${site.name} › ${t.channelName}`, path: "/", folderPath: "/", webUrl: l.webUrl, privateChannel: true };
        }
      }
      return { ...base, name: site.name, path: "/", folderPath: "/", webUrl: lib.webUrl, note: `No se encontró la carpeta del canal «${t.channelName}»; se abre la biblioteca del equipo` };
    }
    return { ...base, name: site.name, path: "/", folderPath: "/", webUrl: lib.webUrl };
  }

  async list(p: string, top = 200, loc: Loc = {}) {
    return this.fb(
      loc,
      async () => {
        const out: any[] = [];
        let url: string | undefined = `${sub(p, loc, "children")}?$top=${Math.min(top, 999)}`;
        while (url && out.length < top) {
          const d: any = await this.json("GET", url, undefined, loc);
          out.push(...(d.value || []));
          url = d["@odata.nextLink"];
        }
        return out.slice(0, top).map(summarize);
      },
      async () => {
        const { site, origin, root } = await this.classicRoot(loc);
        const f = `${site}/_api/web/GetFolderByServerRelativePath(decodedurl='${pathLit(joinServer(root, norm(p)))}')`;
        const n = Math.min(top, 5000);
        const [fo, fi] = await Promise.all([
          this.spJson(`${f}/Folders?$select=Name,ServerRelativeUrl,ItemCount,TimeLastModified,UniqueId&$top=${n}`),
          this.spJson(`${f}/Files?$select=Name,ServerRelativeUrl,Length,TimeLastModified,UniqueId&$top=${n}`),
        ]);
        const folders = (fo.value || []).filter((x: any) => !(isRoot(p) && x.Name === "Forms")).map((x: any) => classicToGraph(x, "folder", origin, root));
        const files = (fi.value || []).map((x: any) => classicToGraph(x, "file", origin, root));
        return [...folders, ...files].slice(0, top).map(summarize);
      },
    );
  }

  async info(p: string, loc: Loc = {}) {
    return this.fb(
      loc,
      async () => {
        const i = await this.json("GET", itemPath(p, loc), undefined, loc);
        return { ...summarize(i), driveId: i.parentReference?.driveId, itemId: i.id, ...(loc.siteUrl ? { siteUrl: loc.siteUrl } : {}) };
      },
      async () => {
        const { item, site } = await this.classicItem(p, loc);
        return { ...summarize(item), driveId: loc.driveId, itemId: item.id, siteUrl: loc.siteUrl || site };
      },
    );
  }

  async search(q: string, top = 50, loc: Loc = {}) {
    return this.fb(
      loc,
      async () => {
        const d = await this.json("GET", `${base(loc)}/search(q='${encodeURIComponent(q.replace(/'/g, "''"))}')?$top=${top}`, undefined, loc);
        return (d.value || []).map((i: any) => ({ ...summarize(i), path: parentPath(i), driveId: i.parentReference?.driveId, itemId: i.id }));
      },
      async () => {
        const { site, origin, root } = await this.classicRoot(loc);
        const scope = (origin + encodeURI(root)).replace(/"/g, "");
        const qt = `'${`${q} path:"${scope}"`.replace(/'/g, "''")}'`;
        const sel = "'Title,Filename,Path,Size,LastModifiedTime,IsContainer,ContentClass,UniqueId'";
        const d = await this.spJson(`${site}/_api/search/query?querytext=${encodeURIComponent(qt)}&selectproperties=${encodeURIComponent(sel)}&rowlimit=${Math.min(top, 200)}&trimduplicates=false`);
        const rows = d?.PrimaryQueryResult?.RelevantResults?.Table?.Rows || [];
        return rows.slice(0, top).map((row: any) => {
          const c = searchCells(row);
          const i = searchToGraph(c, root);
          return { ...summarize(i), path: relFromUrl(c.Path, origin, root) ?? c.Path, driveId: loc.driveId, itemId: i.id };
        });
      },
    );
  }

  async download(p: string, loc: Loc = {}): Promise<{ bytes: Buffer; name: string; mime: string }> {
    return this.fb(
      loc,
      async () => {
        const item = await this.json("GET", itemPath(p, loc), undefined, loc);
        if (item.folder) throw new Error("Es una carpeta");
        const res = await this.request("GET", sub(p, loc, "content"), undefined, {}, loc).catch(async (e) => {
          // Algunas respuestas de /content redirigen a una URL pre-autenticada
          const u = item["@microsoft.graph.downloadUrl"] || item["@content.downloadUrl"];
          if (!u) throw e;
          const r = await fetch(u, { signal: AbortSignal.timeout(this.cfg.timeoutMs) });
          if (!r.ok) throw e;
          return r;
        });
        return { bytes: Buffer.from(await res.arrayBuffer()), name: item.name, mime: item.file?.mimeType || "application/octet-stream" };
      },
      async () => {
        const { item, site, sru } = await this.classicItem(p, loc);
        if (item.folder) throw new Error("Es una carpeta");
        const res = await this.raw("GET", `${this.kindUrl(site, item, sru)}/$value`, undefined, { Accept: "*/*" }).catch((e) => {
          // 403 «accessremoved»: la política del tenant solo permite el visor web
          if (e instanceof SpError && e.status === 403) throw new Error(downloadBlockedMessage(item.webUrl));
          throw e;
        });
        return { bytes: Buffer.from(await res.arrayBuffer()), name: item.name, mime: item.file?.mimeType || "application/octet-stream" };
      },
    ).catch((e) => {
      if (e instanceof SpError && e.status === 403) throw new Error(downloadBlockedMessage());
      throw e;
    });
  }

  // ---------- vista previa (pantalla) ----------
  /** Metadatos + tipo de vista previa + URL del visor embebido (Office/PDF) si se puede construir. */
  async previewInfo(p: string, loc: Loc = {}) {
    const finish = (s: any, embedUrl?: string) => {
      const kind = previewKind(s.name || "", s.mimeType);
      if (!embedUrl && (kind === "office" || kind === "pdf") && typeof s.webUrl === "string" && /[?&]action=default\b/.test(s.webUrl)) embedUrl = s.webUrl.replace(/([?&]action=)default\b/, "$1embedview");
      const text = kind === "text" ? { format: textFormat(s.name || ""), ...(embedUrl || s.webUrl ? { viewerUrl: embedUrl || s.webUrl } : {}) } : {};
      return { ...s, kind, method: previewMethod(kind), ...text, ...(embedUrl && (kind === "office" || kind === "pdf") ? { embedUrl } : {}) };
    };
    return this.fb(
      loc,
      async () => finish(summarize(await this.json("GET", itemPath(p, loc), undefined, loc))),
      async () => {
        const { item, origin, sru } = await this.classicItem(p, loc);
        const k = previewKind(item.name || "", item.file?.mimeType);
        return finish(summarize(item), k === "text" ? textViewerUrl(origin, sru, item.id, item.webUrl) : embedViewUrl(origin, sru, item.id));
      },
    );
  }

  /** Miniatura de imagen (bytes) por el proxy: /thumbnails (forma Graph) o getpreview.ashx (clásica); último recurso, el fichero. */
  async previewImage(p: string, loc: Loc = {}): Promise<{ bytes: Buffer; mime: string }> {
    const asImage = async (res: Response) => {
      const mime = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      if (!mime.startsWith("image/")) throw new Error("La miniatura no es una imagen");
      return { bytes: Buffer.from(await res.arrayBuffer()), mime };
    };
    try {
      return await this.fb(
        loc,
        async () => asImage(await this.request("GET", sub(p, loc, "thumbnails/0/large/content"), undefined, { Accept: "image/*" }, loc)),
        async () => {
          const { item, site } = await this.classicItem(p, loc);
          if (!item.directUrl) throw new Error("Sin URL de fichero");
          return asImage(await this.raw("GET", getPreviewUrl(site, item.directUrl), undefined, { Accept: "image/*" }));
        },
      );
    } catch {
      const f = await this.download(p, loc);
      if (f.bytes.length > 15 * 1024 * 1024 || !f.mime.startsWith("image/") || f.mime === "image/svg+xml") throw new Error("No hay vista previa disponible para esta imagen");
      return { bytes: f.bytes, mime: f.mime };
    }
  }

  /** Texto para la vista previa (máx. 256 KB, se trunca). */
  // Modo cookies: prueba varias vías (textSourceUrls) porque la política de descarga del tenant (403 accessremoved)
  // puede no afectar a todas; si todas fallan, error con viewerUrl para que la pantalla muestre el visor web.
  async previewText(p: string, loc: Loc = {}): Promise<{ text: string; truncated: boolean; format: "markdown" | "plain"; via: string }> {
    const max = 256 * 1024;
    const asText = async (res: Response, via: string, name: string) => {
      const ct = (res.headers.get("content-type") || "").toLowerCase();
      if (ct.includes("text/html") && !/\.html?$/i.test(name)) throw new Error("Respuesta HTML (página de bloqueo o login)");
      const b = Buffer.from(await res.arrayBuffer());
      return { text: b.subarray(0, max).toString("utf8"), truncated: b.length > max, format: textFormat(name), via };
    };
    return this.fb(
      loc,
      async () => {
        const f = await this.download(p, loc);
        return { text: f.bytes.subarray(0, max).toString("utf8"), truncated: f.bytes.length > max, format: textFormat(f.name), via: "content" };
      },
      async () => {
        const { item, site, origin, sru } = await this.classicItem(p, loc);
        if (item.folder) throw new Error("Es una carpeta");
        let last: unknown;
        for (const u of textSourceUrls(site, sru, item.id)) {
          try {
            return await asText(await this.raw("GET", u, undefined, { Accept: "*/*" }), u.replace(/^.*\/(_api|_layouts)\//, "$1/").replace(/\(.*\)/, "(…)").split("?")[0], item.name);
          } catch (e) {
            last = e;
          }
        }
        const viewer = textViewerUrl(origin, sru, item.id, item.webUrl);
        const blocked = last instanceof SpError && last.status === 403;
        const err: any = new Error(blocked ? downloadBlockedMessage() : `No se pudo leer el contenido: ${(last as Error)?.message || "error"}`);
        err.viewerUrl = viewer;
        throw err;
      },
    );
  }

  async upload(p: string, bytes: Uint8Array, conflict: "fail" | "replace" | "rename" = "fail", loc: Loc = {}) {
    if (isRoot(p)) throw new Error("Indica la ruta del fichero destino");
    return this.fb(loc, () => this.uploadV2(p, bytes, conflict, loc), async () => {
      const { site, origin, root } = await this.classicRoot(loc);
      const parent = joinServer(root, path.posix.dirname(norm(p)));
      let name = path.posix.basename(norm(p));
      if (conflict !== "replace" && (await this.classicExists(site, `${parent}/${name}`))) {
        if (conflict === "fail") throw new Error(`Ya existe ${norm(p)} (usa conflict=replace o rename)`);
        let n = 1;
        while (await this.classicExists(site, `${parent}/${altName(name, n)}`)) n++;
        name = altName(name, n);
      }
      const url = `${site}/_api/web/GetFolderByServerRelativePath(decodedurl='${pathLit(parent)}')/Files/add(url='${pathLit(name)}',overwrite=${conflict === "replace"})`;
      const d = await this.spPost(url, bytes, { "Content-Type": "application/octet-stream" });
      return summarize(classicToGraph(d, "file", origin, root));
    });
  }
  private async uploadV2(p: string, bytes: Uint8Array, conflict: "fail" | "replace" | "rename", loc: Loc) {
    const cb = this.cfg.mode === "graph" ? "@microsoft.graph.conflictBehavior" : "@name.conflictBehavior";
    if (bytes.length <= 4 * 1024 * 1024) {
      const res = await this.request("PUT", `${sub(p, loc, "content")}?${cb}=${conflict}`, bytes, { "Content-Type": "application/octet-stream" }, loc);
      return summarize(await res.json());
    }
    const s = await this.json("POST", sub(p, loc, "createUploadSession"), { item: { [cb]: conflict } }, loc);
    const chunk = 320 * 1024 * 20;
    let last: any = null;
    for (let i = 0; i < bytes.length; i += chunk) {
      const part = bytes.subarray(i, Math.min(i + chunk, bytes.length));
      // uploadUrl es pre-autenticada: sin credenciales
      const res = await fetch(s.uploadUrl, {
        method: "PUT",
        headers: { "Content-Length": String(part.length), "Content-Range": `bytes ${i}-${i + part.length - 1}/${bytes.length}` },
        body: part as unknown as BodyInit,
        signal: AbortSignal.timeout(this.cfg.timeoutMs * 5),
      });
      if (!res.ok) throw new Error(`Subida fallida en el byte ${i}: HTTP ${res.status}`);
      last = await res.json().catch(() => null);
    }
    return last ? summarize(last) : { name: path.posix.basename(p) };
  }

  async mkdir(p: string, loc: Loc = {}) {
    const parent = path.posix.dirname(norm(p));
    const name = path.posix.basename(norm(p));
    if (!name) throw new Error("Ruta de carpeta vacía");
    const cb = this.cfg.mode === "graph" ? "@microsoft.graph.conflictBehavior" : "@name.conflictBehavior";
    return this.fb(
      loc,
      async () => summarize(await this.json("POST", sub(parent, loc, "children"), { name, folder: {}, [cb]: "fail" }, loc)),
      async () => {
        const { site, origin, root } = await this.classicRoot(loc);
        const sru = joinServer(root, norm(p));
        if (await this.classicExists(site, sru)) throw new Error(`Ya existe ${norm(p)}`);
        const d = await this.spPost(`${site}/_api/web/GetFolderByServerRelativePath(decodedurl='${pathLit(joinServer(root, parent))}')/Folders/AddUsingPath(decodedurl='${pathLit(name)}')`);
        return summarize(classicToGraph({ ItemCount: 0, ...d }, "folder", origin, root));
      },
    );
  }

  async remove(p: string, loc: Loc = {}) {
    if (isRoot(p)) throw new Error("No se puede borrar la raíz de la ubicación");
    await this.fb(
      loc,
      async () => void (await this.request("DELETE", itemPath(p, loc), undefined, {}, loc)),
      async () => {
        const { item, site, sru } = await this.classicItem(p, loc);
        await this.spPost(`${this.kindUrl(site, item, sru)}/recycle()`);
      },
    );
  }

  async move(from: string, to: string, loc: Loc = {}) {
    if (isRoot(from)) throw new Error("No se puede mover la raíz");
    const parent = path.posix.dirname(norm(to));
    const name = path.posix.basename(norm(to));
    return this.fb(
      loc,
      async () => {
        const ref = await this.json("GET", itemPath(parent, loc), undefined, loc);
        return summarize(await this.json("PATCH", itemPath(from, loc), { name, parentReference: { id: ref.id } }, loc));
      },
      async () => {
        const { item, site, root, sru } = await this.classicItem(from, loc);
        const dest = joinServer(root, norm(to));
        const op = item.folder ? `MoveTo(newUrl='${pathLit(dest)}')` : `MoveTo(newurl='${pathLit(dest)}',flags=0)`;
        await this.spPost(`${this.kindUrl(site, item, sru)}/${op}`);
        return summarize((await this.classicItem(to, loc)).item);
      },
    );
  }

  async share(p: string, type: "view" | "edit", scope: "anonymous" | "organization", loc: Loc = {}) {
    return this.fb(
      loc,
      async () => {
        const op = this.cfg.mode === "graph" ? "createLink" : "action.createLink";
        const d = await this.json("POST", sub(p, loc, op), { type, scope }, loc);
        return { url: d.link?.webUrl, type, scope };
      },
      async () => {
        // API clásica: ListItemAllFields/ShareLink (puede estar restringida por la política del tenant)
        const { item, site, sru } = await this.classicItem(p, loc);
        const d = await this.spPost(`${this.kindUrl(site, item, sru)}/ListItemAllFields/ShareLink`, { request: { createLink: true, settings: { linkKind: linkKind(type, scope) } } });
        const url = d?.sharingLinkInfo?.Url || d?.ShareLink?.sharingLinkInfo?.Url;
        if (!url) throw new Error("SharePoint no devolvió el enlace (la API clásica no permite crear este tipo de enlace en este tenant): créalo desde la web de OneDrive/SharePoint");
        return { url, type, scope };
      },
    );
  }
}

export const SESSION_EXPIRED_MSG = "La sesión ha caducado. Vuelve a iniciar sesión.";

/** ¿El error indica sesión no válida/caducada (401/403 no accessDenied, o redirección al login)? */
export function isSessionExpiredError(e: unknown): boolean {
  if (e instanceof SpError) return (e.status === 401 || e.status === 403) && !e.code.includes("accessDenied");
  return e instanceof Error && /no es válida o ha caducado/.test(e.message);
}

export interface SessionCheck {
  session: boolean;
  expired?: boolean;
  source?: string | null;
  me?: unknown;
  error?: string;
}

/** Comprueba la sesión llamando a me(); si ha caducado, descarta la sesión guardada (nunca la config manual). */
export async function checkSession(od: {
  sessionSource(): Promise<string | null>;
  me(): Promise<unknown>;
  logout(): Promise<void>;
}): Promise<SessionCheck> {
  const source = await od.sessionSource();
  if (!source) return { session: false, source };
  try {
    return { session: true, source, me: await od.me() };
  } catch (e) {
    if (!isSessionExpiredError(e)) return { session: false, source, error: e instanceof Error ? e.message : String(e) };
    const manual = source === "manual" || source === "graph-manual";
    if (!manual) await od.logout();
    return {
      session: false,
      expired: true,
      source,
      error: manual ? `${SESSION_EXPIRED_MSG} La cookie/token manual de la configuración no es válida: actualízala o bórrala en la configuración del plugin.` : SESSION_EXPIRED_MSG,
    };
  }
}

/** Error HTTP de SharePoint/Graph con estado y código (sin datos de sesión). */
export class SpError extends Error {
  constructor(message: string, public status: number, public code: string) {
    super(message);
  }
}

// ---------- utilidades de rutas ----------
/** Ubicación base: vacío = Mis archivos; driveId = otra unidad; driveId + itemId = carpeta concreta.
 *  siteUrl (solo modo cookies) = sitio de SharePoint/OneDrive que aloja driveId. */
export interface Loc {
  driveId?: string;
  itemId?: string;
  siteUrl?: string;
}
const ID_RE = /^[A-Za-z0-9!_\-.,]+$/;
export function base(loc: Loc = {}): string {
  if (loc.driveId && !ID_RE.test(loc.driveId)) throw new Error("driveId no válido");
  if (loc.itemId && !ID_RE.test(loc.itemId)) throw new Error("itemId no válido");
  if (loc.itemId && !loc.driveId) throw new Error("itemId requiere driveId");
  const drive = loc.driveId ? `/drives/${encodeURIComponent(loc.driveId)}` : "/me/drive";
  return loc.itemId ? `${drive}/items/${encodeURIComponent(loc.itemId)}` : `${drive}/root`;
}
/** Valida una URL de sitio (https://<x>.sharepoint.com[/sites|teams|personal/<nombre>]). */
export function checkSite(u: string): string {
  const m = /^https:\/\/([a-z0-9-]+\.sharepoint\.com)(\/(?:sites|teams|personal)\/[^/?#]+)?\/?$/i.exec(u.trim());
  if (!m) throw new Error("URL de sitio de SharePoint no válida (https://<tenant>.sharepoint.com/sites/<nombre>)");
  return `https://${m[1].toLowerCase()}${m[2] || ""}`;
}
/** Sitio que aloja una URL de elemento (/personal/x, /sites/x, /teams/x o raíz). */
export function siteFromWebUrl(u?: string): string | undefined {
  const m = u && /^(https:\/\/[a-z0-9-]+\.sharepoint\.com)(\/(?:sites|teams|personal)\/[^/?#]+)?/i.exec(u);
  return m ? `${m[1].toLowerCase()}${m[2] || ""}` : undefined;
}
function siteOf(full: string): string {
  return full.split("/_api/")[0];
}
function enc(p: string) {
  return norm(p).split("/").map(encodeURIComponent).join("/");
}
function sub(p: string, loc: Loc, op: string): string {
  return isRoot(p) ? `${base(loc)}/${op}` : `${base(loc)}:${enc(p)}:/${op}`;
}
export function norm(p: string): string {
  const s = ("/" + (p || "").replace(/\\/g, "/")).replace(/\/+/g, "/").replace(/\/$/, "");
  if (s.split("/").some((seg) => seg === ".." || seg === ".")) throw new Error("Ruta no válida");
  return s || "/";
}
function isRoot(p: string) {
  return norm(p) === "/";
}
export function itemPath(p: string, loc: Loc = {}): string {
  return isRoot(p) ? base(loc) : `${base(loc)}:${enc(p)}`;
}
function parentPath(i: any): string {
  const pp = (i.parentReference?.path || "").replace(/^\/drives?(\/[^/]+)?\/root:?/, "");
  return `${decodeURIComponent(pp)}/${i.name}`.replace(/\/+/g, "/");
}
export function summarize(i: any) {
  return {
    name: i.name,
    type: i.folder ? "folder" : "file",
    size: i.size,
    children: i.folder?.childCount,
    mimeType: i.file?.mimeType,
    modified: i.lastModifiedDateTime,
    webUrl: i.webUrl,
    ...(i.eTag ? { eTag: i.eTag } : {}),
    ...(i.directUrl ? { directUrl: i.directUrl } : {}),
  };
}
