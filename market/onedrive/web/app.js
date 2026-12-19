// Explorador de OneDrive/SharePoint (sin dependencias). Habla solo con el servidor local del plugin.
const $ = (id) => document.getElementById(id);
const H = { "x-atalaya-onedrive": "1" };
let cwd = "/";
// Ubicación actual: {label, driveId?, itemId?, siteUrl?, tab?}
let loc = { label: "Mis archivos" };

// ---------- iconos SVG inline (coloreados con variables CSS) ----------
const doc = (color, letter) =>
  `<svg viewBox="0 0 24 24"><path d="M6 2h8l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z" fill="var(${color})" opacity=".16"/><path d="M6 2h8l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z" fill="none" stroke="var(${color})" stroke-width="1.4"/><path d="M14 2v5h5" fill="none" stroke="var(${color})" stroke-width="1.4"/>${letter ? `<rect x="2" y="11" width="12" height="9" rx="1.5" fill="var(${color})"/><text x="8" y="18" font-size="7" font-weight="700" text-anchor="middle" fill="#fff" font-family="system-ui,sans-serif">${letter}</text>` : ""}</svg>`;
const ICONS = {
  folder: `<svg viewBox="0 0 24 24"><path d="M2 6a2 2 0 0 1 2-2h5l2 2h9a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z" fill="var(--folder)"/><path d="M2 9h20v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z" fill="var(--folder)" style="filter:brightness(1.12)"/></svg>`,
  word: doc("--word", "W"), excel: doc("--excel", "X"), ppt: doc("--ppt", "P"), pdf: doc("--pdf", "PDF"),
  img: `<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2" fill="var(--img)" opacity=".16" stroke="var(--img)" stroke-width="1.4"/><circle cx="9" cy="9.5" r="1.8" fill="var(--img)"/><path d="M4 18l5-5 3 3 3-4 5 6" fill="none" stroke="var(--img)" stroke-width="1.6" stroke-linejoin="round"/></svg>`,
  video: `<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2" fill="var(--vid)" opacity=".16" stroke="var(--vid)" stroke-width="1.4"/><path d="M10 9v6l5-3z" fill="var(--vid)"/></svg>`,
  zip: doc("--zip", "ZIP"), code: doc("--code", "</>"), text: doc("--txt", ""), file: doc("--txt", ""),
  site: `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="var(--site)" opacity=".16" stroke="var(--site)" stroke-width="1.4"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" fill="none" stroke="var(--site)" stroke-width="1.3"/></svg>`,
  lib: `<svg viewBox="0 0 24 24"><rect x="3" y="4" width="4" height="16" rx="1" fill="var(--lib)"/><rect x="8.5" y="4" width="4" height="16" rx="1" fill="var(--lib)" opacity=".7"/><path d="M14.5 5.5l3.8-1 3 14.6-3.8 1z" fill="var(--lib)" opacity=".45"/></svg>`,
  home: `<svg viewBox="0 0 24 24"><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>`,
  shared: `<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="17" cy="9" r="2.5" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M16 14c3 0 5 2 5 5" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>`,
  team: `<svg viewBox="0 0 24 24"><rect x="2" y="6" width="12" height="12" rx="2" fill="var(--site)" opacity=".85"/><text x="8" y="15.5" font-size="8" font-weight="700" text-anchor="middle" fill="#fff" font-family="system-ui,sans-serif">T</text><circle cx="18" cy="8" r="2.6" fill="none" stroke="var(--site)" stroke-width="1.4"/><path d="M15 18v-3a3 3 0 0 1 6 0v3" fill="none" stroke="var(--site)" stroke-width="1.4"/></svg>`,
  channel: `<svg viewBox="0 0 24 24"><path d="M9 3L7 21M17 3l-2 18M4 8.5h17M3 15.5h17" fill="none" stroke="var(--site)" stroke-width="1.7" stroke-linecap="round"/></svg>`,
  link: `<svg viewBox="0 0 24 24"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" fill="none" stroke="var(--muted)" stroke-width="1.7" stroke-linecap="round"/></svg>`,
  star: `<svg viewBox="0 0 24 24"><path d="M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8 6.6 19.7l1.1-6.1L3.2 9.4l6.1-.8z" fill="var(--folder)"/></svg>`,
  back: `<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7" fill="none" stroke="var(--muted)" stroke-width="2" stroke-linecap="round"/></svg>`,
  cloud: `<svg viewBox="0 0 24 24"><path d="M7 18a5 5 0 0 1-.6-10A6 6 0 0 1 18 9a4.5 4.5 0 0 1-.5 9z" fill="var(--accent)" opacity=".85"/></svg>`,
  emptyFolder: `<svg viewBox="0 0 24 24"><path d="M2 6a2 2 0 0 1 2-2h5l2 2h9a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z" fill="none" stroke="var(--muted)" stroke-width="1.2" stroke-dasharray="2 2"/></svg>`,
};
const EXT = {
  word: "doc docx docm dot dotx odt rtf", excel: "xls xlsx xlsm xlsb csv ods", ppt: "ppt pptx pptm pps ppsx odp",
  pdf: "pdf", img: "png jpg jpeg gif bmp svg webp heic tif tiff ico", video: "mp4 mov avi mkv webm wmv mp3 wav m4a",
  zip: "zip rar 7z tar gz tgz", code: "js ts json xml html css java py sql yml yaml sh ps1 md", text: "txt log",
};
const EXT_MAP = Object.fromEntries(Object.entries(EXT).flatMap(([k, v]) => v.split(" ").map((e) => [e, k])));
const iconFor = (it) => (it.type === "folder" ? "folder" : EXT_MAP[(it.name.split(".").pop() || "").toLowerCase()] || "file");
const icon = (name) => {
  const s = document.createElement("span");
  s.className = "ico";
  s.innerHTML = ICONS[name] || ICONS.file; // SVG constante del propio código (no datos remotos)
  return s;
};
document.querySelectorAll("[data-icon]").forEach((el) => (el.innerHTML = ICONS[el.dataset.icon] || ""));
$("brandIcon").replaceWith(icon("cloud"));
$("loginIcon").innerHTML = ICONS.cloud;
$("emptyIcon").innerHTML = ICONS.emptyFolder;

// ---------- utilidades ----------
async function api(method, url, body, headers = {}) {
  const r = await fetch(url, { method, body, headers: method === "GET" ? headers : { ...H, ...headers } });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || r.statusText);
  return d;
}
const jpost = (method, url, obj) => api(method, url, JSON.stringify(obj), { "Content-Type": "application/json" });
const q = (p) => {
  const s = new URLSearchParams({ path: p });
  if (loc?.driveId) s.set("driveId", loc.driveId);
  if (loc?.itemId) s.set("itemId", loc.itemId);
  if (loc?.siteUrl) s.set("siteUrl", loc.siteUrl);
  return s.toString();
};
const join = (a, b) => (a === "/" ? "" : a) + "/" + b;
// Mensajes: los errores quedan fijos en la barra; los avisos de éxito van a un toast (no bloqueante).
const msg = (t, err = false) => {
  $("msg").textContent = err ? t || "" : "";
  $("msg").classList.toggle("err", !!err);
  if (t && !err && !/…$/.test(t)) toast(t, { type: "ok" });
  else if (t && !err) $("msg").textContent = t;
};
const size = (n) => (n == null ? "" : n < 1024 ? n + " B" : n < 1048576 ? (n / 1024).toFixed(1) + " KB" : n < 1073741824 ? (n / 1048576).toFixed(1) + " MB" : (n / 1073741824).toFixed(2) + " GB");
const rtf = new Intl.RelativeTimeFormat("es", { numeric: "auto" });
function when(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  const s = (d.getTime() - Date.now()) / 1000;
  if (Math.abs(s) < 3600) return rtf.format(Math.round(s / 60), "minute");
  if (Math.abs(s) < 86400) return rtf.format(Math.round(s / 3600), "hour");
  if (Math.abs(s) < 7 * 86400) return rtf.format(Math.round(s / 86400), "day");
  return d.toLocaleDateString("es", { day: "numeric", month: "short", year: "numeric" });
}

function loading(on) {
  $("loading").hidden = !on;
  if (on) {
    $("rows").textContent = "";
    $("empty").hidden = true;
  }
}
function empty(text) {
  $("empty").hidden = !text;
  if (text) $("emptyText").textContent = text;
}

// ---------- identidad de favoritos (espejo de favoriteKey en src/favorites.ts) ----------
let favKeys = new Set();
const KINDS = ["folder", "file", "site", "library", "team", "channel", "link"];
function kindOf(l) {
  if (l.kind && KINDS.includes(l.kind)) return l.kind;
  if (l.siteUrl && !l.driveId && !l.itemId) return "site";
  if (!l.driveId && !l.siteUrl && !l.itemId && l.link) return "link";
  return "folder";
}
function favKey(l) {
  const k = kindOf(l);
  const low = (v) => (v || "").toLowerCase().replace(/\/+$/, "");
  if (k === "site") return `site:${low(l.siteUrl || l.link)}`;
  if (k === "team") return `team:${low(l.teamId || l.groupId || l.siteUrl)}`;
  if (k === "link") return `link:${l.link || ""}`;
  const p = low(l.path || "/") || "/";
  const where = l.driveId || l.itemId ? `${l.driveId || ""}|${l.itemId || ""}` : low(l.siteUrl);
  return `${k === "file" ? "file" : "loc"}:${where}|${p}`;
}
function starBtn(fav) {
  const b = document.createElement("button");
  b.className = "fav";
  const paint = () => {
    const on = favKeys.has(favKey(fav));
    b.textContent = on ? "★" : "☆";
    b.classList.toggle("on", on);
    b.title = on ? "Quitar de favoritos" : "Marcar como favorito";
  };
  b.dataset.key = favKey(fav);
  paint();
  b.onclick = async (e) => {
    e.stopPropagation();
    try {
      const r = await jpost("POST", "/api/favorites/toggle", fav);
      msg(r.favorite ? `«${fav.label}» añadido a favoritos` : `«${fav.label}» quitado de favoritos`);
      await loadFavs();
    } catch (err) {
      msg(err.message, true);
    }
  };
  b.onkeydown = (e) => e.stopPropagation();
  return b;
}
function repaintStars() {
  document.querySelectorAll("button.fav[data-key]").forEach((b) => {
    const on = favKeys.has(b.dataset.key);
    b.textContent = on ? "★" : "☆";
    b.classList.toggle("on", on);
    b.title = on ? "Quitar de favoritos" : "Marcar como favorito";
  });
}
const here = () => ({ driveId: loc.driveId, itemId: loc.itemId, siteUrl: loc.siteUrl });

// ---------- Documentos de Atalaya (sources/onedrive) ----------
let linked = new Map(); // originKey → rel
const oKey = (l, p) => `${l.driveId || ""}|${l.itemId || ""}|${(l.siteUrl || "").toLowerCase().replace(/\/+$/, "")}|${(p || "/").replace(/\/+$/, "") || "/"}`;
async function loadLinked() {
  const { items } = await api("GET", "/api/atalaya/linked").catch(() => ({ items: [] }));
  linked = new Map(items.map((r) => [oKey(r.origin, r.origin.path), r.rel]));
}
function syncSummary(reps) {
  const t = { added: 0, updated: 0, unchanged: 0, skipped: [], deleted: [], errors: [] };
  for (const r of reps) {
    t.added += r.added.length; t.updated += r.updated.length; t.unchanged += r.unchanged;
    t.skipped.push(...r.skipped.map((s) => `${s.path}: ${s.reason}`));
    t.deleted.push(...r.deletedRemote);
    t.errors.push(...r.errors.map((e) => `${e.path}: ${e.error}`));
  }
  toast(`Atalaya: ${t.added} nuevos, ${t.updated} actualizados, ${t.unchanged} sin cambios`, { type: "ok" });
  const warn = [
    t.skipped.length && `Saltados (más de 50 MB o límite):\n${t.skipped.join("\n")}`,
    t.deleted.length && `Borrados en OneDrive (se conservan en Atalaya):\n${t.deleted.join("\n")}`,
    t.errors.length && `Errores:\n${t.errors.join("\n")}`,
  ].filter(Boolean);
  if (warn.length) uiAlert(warn.join("\n\n"), { title: "Avisos de la copia a Atalaya" });
}
async function addToAtalaya(name, query, folder) {
  const ok = await uiConfirm(`Se copiará ${folder ? "la carpeta (con todo su contenido)" : "el archivo"} «${name}» a Documentos de Atalaya (sources/onedrive/, scope global). Atalaya lo procesará a memoria.`, { title: "Añadir a Atalaya", okText: "Añadir a Atalaya" });
  if (!ok) return;
  try {
    msg("Copiando a Atalaya…");
    const rep = await api("POST", "/api/atalaya/add?" + query);
    msg("");
    syncSummary([rep]);
    await loadLinked();
  } catch (e) {
    msg(e.message, true);
  }
}
async function updateFromOneDrive(rel) {
  const ok = await uiConfirm(rel ? `Se volverá a descargar lo que haya cambiado en OneDrive de «${rel}».` : "Se volverá a descargar lo que haya cambiado en OneDrive de todo lo añadido a Atalaya.", { title: "Actualizar desde OneDrive", okText: "Actualizar" });
  if (!ok) return;
  try {
    msg("Actualizando desde OneDrive…");
    const { reports } = await jpost("POST", "/api/atalaya/update", rel ? { rel } : {});
    msg("");
    syncSummary(reports);
    await loadLinked();
  } catch (e) {
    msg(e.message, true);
  }
}
const atalayaAction = (name, l, p, query, folder) => {
  const rel = linked.get(oKey(l, p));
  return rel ? ["Actualizar desde OneDrive", () => updateFromOneDrive(rel)] : ["Añadir a Atalaya", () => addToAtalaya(name, query, folder)];
};

// ---------- sesión ----------
function showLogin(text) {
  $("login").hidden = false;
  $("browser").hidden = true;
  $("logout").hidden = true;
  $("atalayaUpdate").hidden = true;
  $("who").textContent = "";
  if (text) $("loginMsg").textContent = text;
}

async function status() {
  let s;
  try {
    s = await api("GET", "/api/status");
  } catch (e) {
    return showLogin(`No se pudo comprobar la sesión: ${e.message}`);
  }
  if (!s || !s.session) {
    showLogin(s && s.error);
    if (s && s.pending) setTimeout(status, 3000);
    return;
  }
  $("login").hidden = true;
  $("browser").hidden = false;
  $("logout").hidden = false;
  $("atalayaUpdate").hidden = false;
  $("who").textContent = `${s.me?.user || ""} · ${s.me?.upn || ""}`;
  try {
    await loadFavs();
    await loadLinked();
    loadRecents();
    return showHome();
  } catch (e) {
    msg(e.message, true);
  }
}

let curTab = "home";
function setTab(tab) {
  document.querySelectorAll(".tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
  curTab = tab;
  $("home").hidden = tab !== "home";
  $("list").hidden = tab === "home";
  $("sitesBar").hidden = tab !== "sites" && tab !== "teams";
  $("siteQ").placeholder = tab === "teams" ? "Filtrar equipos (Intro = buscar en SharePoint)…" : "Filtrar sitios (Intro = buscar en SharePoint)…";
  $("filesBar").hidden = tab === "home" || tab === "sites" || tab === "shared" || tab === "teams";
  $("more").hidden = true;
}

function crumbs() {
  const nav = $("crumbs");
  nav.textContent = "";
  const parts = cwd.split("/").filter(Boolean);
  const add = (label, p, first) => {
    if (!first) {
      const s = document.createElement("span");
      s.className = "sep";
      s.textContent = "›";
      nav.append(s);
    }
    const a = document.createElement("a");
    a.textContent = label;
    a.onclick = () => load(p);
    nav.append(a);
  };
  add(loc.label, "/", true);
  parts.forEach((x, i) => add(x, "/" + parts.slice(0, i + 1).join("/")));
}

function row({ icon: ic, name, detail, sz, onOpen, actions = [], cls = "", fav }) {
  const r = document.createElement("div");
  r.className = "row " + cls;
  const n = document.createElement("div");
  n.className = "name";
  n.tabIndex = 0;
  const t = document.createElement("span");
  t.className = "t";
  t.textContent = name;
  t.title = name;
  if (fav) n.append(starBtn({ ...fav, label: fav.label || name }));
  n.append(icon(ic), t);
  n.onclick = onOpen;
  n.onkeydown = (e) => e.key === "Enter" && onOpen();
  const d = document.createElement("div");
  d.className = "det";
  d.textContent = detail || "";
  d.title = detail || "";
  const s = document.createElement("div");
  s.className = "sz";
  s.textContent = sz || "";
  const act = document.createElement("div");
  act.className = "acts";
  for (const [label, fn] of actions) {
    const b = document.createElement("button");
    b.textContent = label;
    b.onclick = (e) => {
      e.stopPropagation();
      fn();
    };
    act.append(b);
  }
  r.append(n, d, s, act);
  $("rows").append(r);
}
const openWeb = (u) => () => window.open(u, "_blank", "noopener");

function render(items, withPath) {
  loading(false);
  $("rows").textContent = "";
  items.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name, "es") : a.type === "folder" ? -1 : 1));
  for (const it of items) {
    const p = withPath && it.path ? it.path : join(cwd, it.name);
    const actions = [];
    if (it.webUrl) actions.push(["Abrir en web", openWeb(it.webUrl)]);
    if (it.type !== "folder") actions.push(["Descargar", () => downloadFile({ name: it.name, webUrl: it.webUrl }, q(p))]);
    actions.push(atalayaAction(it.name, here(), p, q(p), it.type === "folder"));
    actions.push(["Renombrar", async () => {
      const to = await uiPrompt("Nueva ruta o nombre", { title: "Renombrar o mover", value: p, okText: "Renombrar" });
      if (!to || to === p) return;
      await run(() => jpost("POST", "/api/move?" + q("/"), { from: p, to: to.startsWith("/") ? to : join(cwd, to) }));
    }]);
    actions.push(["Eliminar", async () => {
      if (!(await uiConfirm(`Se enviará «${p}» a la papelera.`, { title: "Eliminar", danger: true, okText: "Enviar a la papelera" }))) return;
      await run(() => api("DELETE", "/api/item?" + q(p)));
    }]);
    const file = it.type !== "folder";
    row({
      fav: { kind: file ? "file" : "folder", label: it.name, ...here(), path: p, webUrl: it.webUrl, mimeType: it.mimeType, link: file ? undefined : loc.link },
      icon: iconFor(it),
      name: withPath && it.path ? it.path : it.name,
      detail: when(it.modified),
      sz: it.type === "folder" ? (it.children != null ? `${it.children} elem.` : "") : size(it.size),
      onOpen: () => (it.type === "folder" ? load(p) : openPreview({ name: it.name, size: it.size, modified: it.modified, mimeType: it.mimeType, webUrl: it.webUrl }, q(p))),
      actions,
    });
  }
  empty(items.length ? "" : withPath ? "Sin resultados" : "Esta carpeta está vacía");
}

async function load(p) {
  setTab(loc.tab || "mine");
  cwd = p;
  crumbs();
  $("star").hidden = false;
  msg("");
  loading(true);
  try {
    render((await api("GET", "/api/list?" + q(p))).items);
  } catch (e) {
    loading(false);
    msg(e.message, true);
  }
}
async function run(fn) {
  try {
    msg("Trabajando…");
    await fn();
    await load(cwd);
  } catch (e) {
    msg(e.message, true);
  }
}

async function showShared() {
  setTab("shared");
  msg("");
  loading(true);
  try {
    const { items } = await api("GET", "/api/shared");
    loading(false);
    for (const it of items) {
      const folder = it.type === "folder";
      row({
        fav: { kind: folder ? "folder" : "file", label: it.name, driveId: it.driveId, itemId: it.itemId, siteUrl: it.siteUrl, path: "/", webUrl: it.webUrl, mimeType: it.mimeType },
        icon: iconFor(it), name: it.name, detail: [it.sharedBy && `de ${it.sharedBy}`, when(it.modified)].filter(Boolean).join(" · "),
        sz: folder ? "" : size(it.size),
        onOpen: () => {
          if (!it.driveId && !it.siteUrl) return msg("Sin unidad accesible", true);
          if (folder) {
            loc = { label: it.name, driveId: it.driveId, itemId: it.itemId, siteUrl: it.siteUrl, tab: "shared" };
            return load("/");
          }
          const sp = new URLSearchParams({ path: "/", driveId: it.driveId || "", itemId: it.itemId || "" });
          if (it.siteUrl) sp.set("siteUrl", it.siteUrl);
          openPreview({ name: it.name, size: it.size, modified: it.modified, mimeType: it.mimeType, webUrl: it.webUrl }, sp.toString());
        },
        actions: [
          ...(it.webUrl ? [["Abrir en web", openWeb(it.webUrl)]] : []),
          ...(it.driveId || it.siteUrl
            ? [(() => {
                const l = { driveId: it.driveId, itemId: it.itemId, siteUrl: it.siteUrl };
                const sp = new URLSearchParams({ path: "/", driveId: it.driveId || "", itemId: it.itemId || "" });
                if (it.siteUrl) sp.set("siteUrl", it.siteUrl);
                return atalayaAction(it.name, l, "/", sp.toString(), folder);
              })()]
            : []),
        ],
      });
    }
    empty(items.length ? "" : "No hay elementos compartidos contigo");
  } catch (e) {
    loading(false);
    msg(e.message, true);
  }
}

let sitesState = { term: "", items: [], skip: 0, more: false };
const PAGE = 100;
function renderSites() {
  $("rows").textContent = "";
  const f = $("siteQ").value.trim().toLowerCase();
  const list = f && f !== sitesState.term.toLowerCase() ? sitesState.items.filter((s) => `${s.name} ${s.webUrl} ${s.description || ""}`.toLowerCase().includes(f)) : sitesState.items;
  for (const s of list)
    row({ fav: { kind: "site", label: s.name || s.webUrl, siteUrl: s.webUrl, path: "/", webUrl: s.webUrl }, icon: "site", name: (s.followed ? "★ " : "") + (s.name || s.webUrl), detail: [s.followed && "Seguido", s.description || s.webUrl].filter(Boolean).join(" · "), onOpen: () => showDrives(s), actions: s.webUrl ? [["Abrir en web", openWeb(s.webUrl)]] : [] });
  $("sitesInfo").textContent = `${list.length} sitio(s)${sitesState.more ? " · hay más" : ""}`;
  $("more").hidden = !sitesState.more;
  empty(list.length ? "" : sitesState.term || f ? "Ningún sitio coincide (Intro para buscar en SharePoint)" : "No tienes acceso a ningún sitio");
}
async function showSites(term = "", append = false) {
  setTab("sites");
  msg("");
  if (!append) {
    sitesState = { term, items: [], skip: 0, more: false };
    loading(true);
  }
  try {
    const d = await api("GET", `/api/sites?q=${encodeURIComponent(term)}&top=${PAGE}&skip=${sitesState.skip}`);
    loading(false);
    const seen = new Set(sitesState.items.map((s) => (s.webUrl || "").toLowerCase()));
    sitesState.items.push(...d.items.filter((s) => !seen.has((s.webUrl || "").toLowerCase())));
    sitesState.skip += PAGE;
    sitesState.more = !!d.more;
    renderSites();
  } catch (e) {
    loading(false);
    msg(e.message, true);
  }
}
$("moreBtn").onclick = () => (curTab === "teams" ? showTeams(teamsState.term, true) : showSites(sitesState.term, true));

// ---------- equipos de Teams ----------
let teamsState = { term: "", items: [], skip: 0, more: false };
function renderTeams() {
  $("rows").textContent = "";
  const f = $("siteQ").value.trim().toLowerCase();
  const list = f && f !== teamsState.term.toLowerCase() ? teamsState.items.filter((t) => `${t.name} ${t.siteUrl || ""} ${t.description || ""}`.toLowerCase().includes(f)) : teamsState.items;
  for (const t of list)
    row({ fav: { kind: "team", label: t.name || t.siteUrl, teamId: t.teamId, groupId: t.groupId, siteUrl: t.siteUrl, path: "/", webUrl: t.siteUrl }, icon: "team", name: t.name || t.siteUrl, detail: t.description || t.siteUrl || "", onOpen: () => showChannels(t), actions: t.siteUrl ? [["Abrir en web", openWeb(t.siteUrl)]] : [] });
  $("sitesInfo").textContent = `${list.length} equipo(s)${teamsState.more ? " · hay más" : ""}`;
  $("more").hidden = !teamsState.more;
  empty(list.length ? "" : teamsState.term || f ? "Ningún equipo coincide (Intro para buscar en SharePoint)" : "No se encontraron equipos de Teams (prueba «Abrir enlace» con el enlace del equipo)");
}
async function showTeams(term = "", append = false) {
  setTab("teams");
  msg("");
  if (!append) {
    teamsState = { term, items: [], skip: 0, more: false };
    loading(true);
  }
  try {
    const d = await api("GET", `/api/teams?q=${encodeURIComponent(term)}&top=${PAGE}&skip=${teamsState.skip}`);
    loading(false);
    const seen = new Set(teamsState.items.map((t) => (t.teamId || "").toLowerCase()));
    teamsState.items.push(...d.items.filter((t) => !seen.has((t.teamId || "").toLowerCase())));
    teamsState.items.sort((a, b) => (a.name || "").localeCompare(b.name || "", "es", { sensitivity: "base" }));
    teamsState.skip += PAGE;
    teamsState.more = !!d.more;
    renderTeams();
  } catch (e) {
    loading(false);
    msg(e.message, true);
  }
}
async function showChannels(team) {
  setTab("teams");
  msg("");
  $("more").hidden = true;
  loading(true);
  try {
    const sp = new URLSearchParams({ teamId: team.teamId });
    if (team.groupId) sp.set("groupId", team.groupId);
    const d = await api("GET", "/api/team-channels?" + sp);
    loading(false);
    $("sitesInfo").textContent = `${team.name} · ${d.channels.length} canal(es)`;
    row({ icon: "back", name: "Equipos", cls: "back", onOpen: () => (teamsState.items.length ? (setTab("teams"), renderTeams()) : showTeams("")) });
    row({ fav: { kind: "library", label: `${team.name} › ${d.library.name}`, driveId: d.library.driveId, siteUrl: d.siteUrl, path: "/", webUrl: d.library.webUrl, link: d.library.webUrl }, icon: "lib", name: `${d.library.name} (todo el equipo)`, detail: team.name, onOpen: () => openLocation({ label: `${team.name} › ${d.library.name}`, driveId: d.library.driveId, siteUrl: d.siteUrl, path: "/", link: d.library.webUrl }), actions: d.library.webUrl ? [["Abrir en web", openWeb(d.library.webUrl)]] : [] });
    for (const c of d.channels) {
      const priv = c.membershipType !== "standard";
      row({
        fav: c.driveId
          ? { kind: "channel", label: `${team.name} › ${c.name}`, driveId: c.driveId, itemId: c.itemId, siteUrl: c.siteUrl, path: c.itemId ? "/" : c.path || "/", webUrl: c.webUrl, link: c.webUrl }
          : { kind: "channel", label: `${team.name} › ${c.name}`, siteUrl: c.siteUrl, path: "/", webUrl: c.webUrl },
        icon: "channel", name: c.name, detail: priv ? `Canal ${c.membershipType === "shared" ? "compartido" : "privado"} (sitio propio)` : "Canal",
        onOpen: () => {
          const label = `${team.name} › ${c.name}`;
          if (c.driveId) return openLocation({ label, driveId: c.driveId, itemId: c.itemId, siteUrl: c.siteUrl, path: c.itemId ? "/" : c.path || "/", link: c.webUrl });
          return showDrives({ siteId: c.siteUrl, name: label });
        },
        actions: c.webUrl ? [["Abrir en web", openWeb(c.webUrl)]] : [],
      });
    }
    if (d.privateChannelsNote) msg(d.privateChannelsNote);
    empty(d.channels.length ? "" : "El equipo no tiene carpetas de canal");
  } catch (e) {
    loading(false);
    msg(e.message, true);
  }
}

async function showDrives(site) {
  msg("");
  $("more").hidden = true;
  loading(true);
  try {
    const { items } = await api("GET", "/api/site-drives?siteId=" + encodeURIComponent(site.siteId));
    loading(false);
    row({ icon: "back", name: "Sitios", cls: "back", onOpen: () => (sitesState.items.length ? (setTab("sites"), renderSites()) : showSites("")) });
    for (const d of items) {
      row({ fav: { kind: "library", label: `${site.name} › ${d.name}`, driveId: d.driveId, siteUrl: d.siteUrl, path: "/", webUrl: d.webUrl, link: d.webUrl }, icon: "lib", name: d.name, detail: site.name, onOpen: () => {
        loc = { label: `${site.name} › ${d.name}`, driveId: d.driveId, siteUrl: d.siteUrl, tab: "sites" };
        addRecent({ label: loc.label, driveId: d.driveId, siteUrl: d.siteUrl, path: "/", link: d.webUrl });
        load("/");
      }, actions: d.webUrl ? [["Abrir en web", openWeb(d.webUrl)]] : [] });
    }
    empty(items.length ? "" : "El sitio no tiene bibliotecas visibles");
  } catch (e) {
    loading(false);
    msg(e.message, true);
  }
}

// ---------- recientes ----------
async function addRecent(l) {
  try {
    renderRecents((await jpost("POST", "/api/recents", l)).items);
  } catch {}
}
async function loadRecents() {
  renderRecents((await api("GET", "/api/recents").catch(() => ({ items: [] }))).items);
}
function btn(text, title, fn) {
  const b = document.createElement("button");
  b.className = "x";
  b.textContent = text;
  b.title = title;
  b.onclick = (e) => {
    e.stopPropagation();
    fn().catch((err) => msg(err.message, true));
  };
  return b;
}
function renderRecents(items) {
  const ul = $("recents");
  ul.textContent = "";
  $("recentsEmpty").hidden = items.length > 0;
  $("recentsClear").hidden = !items.length;
  for (const r of items) {
    const li = document.createElement("li");
    li.title = `${r.label} — ${r.path}${r.openedAt ? " · " + when(r.openedAt) : ""}`;
    const l = document.createElement("span");
    l.className = "lbl";
    l.textContent = r.label;
    const fav = btn("☆", "Pasar a favoritos", async () => {
      const label = await uiPrompt("Nombre del favorito", { title: "Añadir a favoritos", value: r.label, okText: "Guardar" });
      if (!label) return;
      const { id, openedAt, ...rest } = r;
      await jpost("POST", "/api/favorites", { ...rest, label });
      msg(`Guardado «${label}» en favoritos`);
      loadFavs();
    });
    const x = btn("✕", "Quitar de recientes", async () => {
      await api("DELETE", "/api/recents?id=" + encodeURIComponent(r.id));
      loadRecents();
    });
    li.append(icon("link"), l, fav, x);
    li.onclick = () => openLocation(r);
    ul.append(li);
  }
}
$("recentsClear").onclick = async () => {
  if (!(await uiConfirm("Se vaciará la lista de recientes.", { title: "Vaciar recientes", danger: true, okText: "Vaciar" }))) return;
  await api("DELETE", "/api/recents");
  loadRecents();
};
function openFavorite(f) {
  const k = kindOf(f);
  if (k === "file") return openPreview({ name: f.label, mimeType: f.mimeType, webUrl: f.webUrl }, favQuery(f));
  if (k === "team") return showChannels({ teamId: f.teamId || f.siteUrl, groupId: f.groupId, name: f.label });
  if (k === "site") return (setTab("sites"), showDrives({ siteId: f.siteUrl, name: f.label }));
  if (k === "channel" && !f.driveId) return (setTab("teams"), showDrives({ siteId: f.siteUrl, name: f.label }));
  return openLocation(f);
}
function favQuery(f) {
  const sp = new URLSearchParams({ path: f.path || "/" });
  for (const k of ["driveId", "itemId", "siteUrl"]) if (f[k]) sp.set(k, f[k]);
  return sp.toString();
}
function downloadFav(f) {
  return downloadFile({ name: f.label, webUrl: f.webUrl }, favQuery(f));
}

// ---------- vista previa en modal (0.10.0; 90% de la ventana y visor Markdown en 0.11.0) ----------
// Nunca se navega la pestaña a /api/*: todo va por fetch y los errores se muestran como texto en el modal.
const PREVIEW_EXT = {
  image: "png jpg jpeg gif bmp webp heic tif tiff svg",
  text: "txt md markdown json csv log xml yml yaml ini sql js ts java py sh css html properties",
  pdf: "pdf",
  office: "doc docx docm dot dotx rtf odt xls xlsx xlsm xlsb ods ppt pptx pptm pps ppsx odp vsdx",
  video: "mp4 mov avi mkv webm wmv mp3 wav m4a",
};
const PREVIEW_MAP = Object.fromEntries(Object.entries(PREVIEW_EXT).flatMap(([k, v]) => v.split(" ").map((e) => [e, k])));
const previewKindOf = (name) => PREVIEW_MAP[(name.split(".").pop() || "").toLowerCase()] || "none";
const KIND_TEXT = { image: "Imagen", text: "Texto", pdf: "PDF", office: "Documento de Office", video: "Audio/vídeo", none: "Archivo" };
const friendly = (e) => {
  const m = String(e?.message || e || "");
  if (/política|accessremoved|AccessDenied|403|permiso/i.test(m)) return "No se puede obtener el contenido desde Atalaya: la descarga está bloqueada por la política del tenant o no tienes permiso. Usa «Abrir en web».";
  if (/sesión/i.test(m)) return "La sesión de SharePoint no es válida o ha caducado. Vuelve a iniciar sesión.";
  return m.replace(/^\{.*\}$/s, "No se pudo cargar la vista previa.") || "No se pudo cargar la vista previa.";
};

async function downloadFile(meta, query, onError) {
  try {
    msg("Descargando…");
    const r = await fetch("/api/download?" + query);
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
    const blob = await r.blob();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = meta.name || "fichero";
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    msg("");
    toast(`Descargado «${meta.name}»`, { type: "ok" });
  } catch (e) {
    msg("");
    if (onError) return onError(friendly(e));
    toast(friendly(e), { type: "err" });
  }
}

let previewOpen = null;
function openPreview(meta, query) {
  previewOpen?.();
  const prevFocus = document.activeElement;
  const back = document.createElement("div");
  back.className = "nx-backdrop";
  const box = document.createElement("div");
  box.className = "nx-modal pv-modal";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-modal", "true");
  box.setAttribute("aria-labelledby", "pv-title");
  box.tabIndex = -1;
  const head = document.createElement("div");
  head.className = "nx-modal-head";
  const ic = icon(iconFor({ name: meta.name, type: "file" }));
  const h = document.createElement("h2");
  h.id = "pv-title";
  h.textContent = meta.name;
  h.title = meta.name;
  const x = document.createElement("button");
  x.type = "button";
  x.className = "nx-btn pv-x";
  x.textContent = "✕";
  x.title = "Cerrar";
  x.setAttribute("aria-label", "Cerrar");
  const tog = document.createElement("button");
  tog.type = "button";
  tog.className = "nx-btn pv-tog";
  tog.hidden = true;
  tog.title = "Alternar vista renderizada / fuente";
  tog.setAttribute("aria-pressed", "false");
  head.append(ic, h, tog, x);
  const metaLine = document.createElement("div");
  metaLine.className = "pv-meta";
  const body = document.createElement("div");
  body.className = "nx-modal-body pv-body";
  const stage = document.createElement("div");
  stage.className = "pv-stage";
  const note = document.createElement("div");
  note.className = "pv-note";
  note.setAttribute("aria-live", "polite");
  body.append(metaLine, stage, note);
  const foot = document.createElement("div");
  foot.className = "nx-modal-foot";
  const web = document.createElement("button");
  web.type = "button";
  web.className = "nx-btn primary";
  web.textContent = "↗ Abrir en web";
  const dl = document.createElement("button");
  dl.type = "button";
  dl.className = "nx-btn";
  dl.textContent = "⤓ Descargar";
  const close = document.createElement("button");
  close.type = "button";
  close.className = "nx-btn";
  close.textContent = "Cerrar";
  foot.append(dl, close, web);
  box.append(head, body, foot);
  back.append(box);
  let blobUrl = "";
  const setNote = (t, cls = "") => {
    note.textContent = t || "";
    note.className = "pv-note " + cls;
  };
  const paintMeta = (m) => {
    metaLine.textContent = [KIND_TEXT[m.kind || previewKindOf(m.name)], m.size != null ? size(m.size) : "", m.modified ? `Modificado ${when(m.modified)}` : ""].filter(Boolean).join(" · ");
    web.hidden = !m.webUrl;
    web.onclick = () => window.open(m.webUrl, "_blank", "noopener");
  };
  function onKey(e) {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      shut();
    } else if (e.key === "Tab") {
      const f = [...box.querySelectorAll("button:not([hidden]), a[href], iframe")];
      const i = f.indexOf(document.activeElement);
      const n = e.shiftKey ? (i <= 0 ? f.length - 1 : i - 1) : i === f.length - 1 ? 0 : i + 1;
      e.preventDefault();
      f[n]?.focus();
    }
  }
  function shut() {
    document.removeEventListener("keydown", onKey, true);
    back.remove();
    if (blobUrl) URL.revokeObjectURL(blobUrl);
    previewOpen = null;
    prevFocus?.focus?.({ preventScroll: true });
  }
  previewOpen = shut;
  x.onclick = shut;
  close.onclick = shut;
  back.onmousedown = (e) => e.target === back && shut();
  dl.onclick = () => downloadFile(meta, query, (t) => setNote(t, "err"));
  document.addEventListener("keydown", onKey, true);
  document.body.append(back);
  paintMeta(meta);
  close.focus();

  const fallbackCard = (m, text) => {
    stage.textContent = "";
    const c = document.createElement("div");
    c.className = "pv-card";
    const bi = document.createElement("span");
    bi.className = "pv-big";
    bi.innerHTML = ICONS[iconFor({ name: m.name, type: "file" })] || ICONS.file; // SVG constante
    const p = document.createElement("p");
    p.textContent = text || "No hay vista previa disponible para este tipo de archivo en Atalaya.";
    c.append(bi, p);
    if (m.webUrl) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "nx-btn primary";
      b.textContent = "↗ Abrir en web";
      b.onclick = () => window.open(m.webUrl, "_blank", "noopener");
      c.append(b);
    }
    stage.append(c);
  };
  const viewerFrame = (url, name) => {
    const fr = document.createElement("iframe");
    fr.className = "pv-frame";
    fr.title = `Vista previa de ${name}`;
    fr.referrerPolicy = "no-referrer";
    fr.src = url;
    stage.textContent = "";
    stage.classList.add("pv-fill");
    stage.append(fr);
  };
  // Texto: Markdown con el visor de Atalaya (web/md-view.js, saneado) o texto plano; botón «Vista / Fuente».
  const showText = (text, isMd) => {
    stage.textContent = "";
    stage.classList.add("pv-fill");
    const view = document.createElement("div");
    view.className = "pv-doc";
    const src = document.createElement("pre");
    src.className = "pv-text";
    src.textContent = text; // fuente siempre como texto
    const render = globalThis.nxMarkdown?.renderMarkdown;
    if (isMd && render) {
      view.innerHTML = render(text); // HTML generado escapando todo el texto (ver md-view.js)
      view.className = "pv-doc md-doc";
    } else view.append(src.cloneNode(true));
    let showingSrc = false;
    stage.append(view);
    tog.hidden = !(isMd && render);
    tog.textContent = "Fuente";
    tog.onclick = () => {
      showingSrc = !showingSrc;
      stage.textContent = "";
      stage.append(showingSrc ? src : view);
      tog.textContent = showingSrc ? "Vista" : "Fuente";
      tog.setAttribute("aria-pressed", String(showingSrc));
    };
  };
  const loadingBox = () => {
    stage.textContent = "";
    const l = document.createElement("div");
    l.className = "pv-loading";
    l.textContent = "Cargando vista previa…";
    stage.append(l);
  };

  (async () => {
    loadingBox();
    let m = { ...meta, kind: previewKindOf(meta.name) };
    try {
      const info = await api("GET", "/api/preview-info?" + query);
      m = { ...m, ...info, webUrl: info.webUrl || meta.webUrl };
      h.textContent = m.name;
      paintMeta(m);
    } catch (e) {
      setNote(friendly(e), "warn");
    }
    if (!document.body.contains(back)) return;
    try {
      if (m.kind === "image") {
        const r = await fetch("/api/preview-image?" + query);
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
        blobUrl = URL.createObjectURL(await r.blob());
        const img = document.createElement("img");
        img.className = "pv-img";
        img.alt = m.name;
        img.src = blobUrl;
        stage.textContent = "";
        stage.append(img);
      } else if (m.kind === "text") {
        let d;
        try {
          d = await api("GET", "/api/preview-text?" + query);
        } catch (e) {
          // Contenido no legible (p. ej. descarga bloqueada por el tenant): visor web de SharePoint, nunca vacío
          const viewer = m.viewerUrl || m.webUrl;
          if (!viewer) throw e;
          viewerFrame(viewer, m.name);
          setNote(`${friendly(e)} Se muestra el visor web de SharePoint (usa la sesión de Microsoft de tu navegador; si no carga, «Abrir en web»).`, "warn");
          return;
        }
        showText(d.text, (d.format || m.format) === "markdown" || /\.(md|markdown)$/i.test(m.name));
        if (d.truncated) setNote("Se muestran los primeros 256 KB.", "");
      } else if ((m.kind === "pdf" || m.kind === "office") && m.embedUrl) {
        const fr = document.createElement("iframe");
        fr.className = "pv-frame";
        fr.title = `Vista previa de ${m.name}`;
        fr.referrerPolicy = "no-referrer";
        fr.src = m.embedUrl;
        stage.textContent = "";
        stage.append(fr);
        setNote("El visor usa la sesión de Microsoft de tu navegador. Si no se ve (no has iniciado sesión o SharePoint no permite incrustarlo), usa «Abrir en web».", "");
      } else fallbackCard(m);
    } catch (e) {
      fallbackCard(m, friendly(e));
    }
  })();
}
function openLocation(f) {
  if (!f.driveId && !f.siteUrl && !f.itemId && f.link) return openLink(f.link);
  if (f.siteUrl && !f.driveId && !f.itemId) return showDrives({ siteId: f.siteUrl, name: f.label });
  loc = { label: f.label, driveId: f.driveId, itemId: f.itemId, siteUrl: f.siteUrl, link: f.link, tab: f.kind === "channel" ? "teams" : f.siteUrl ? "sites" : f.itemId ? "shared" : "mine", base: f.path };
  addRecent({ label: f.label, driveId: f.driveId, itemId: f.itemId, siteUrl: f.siteUrl, path: f.path || "/", link: f.link });
  return load(f.path || "/");
}

// ---------- abrir enlace ----------
const resolveLink = (link) => jpost("POST", "/api/resolve", { link });
async function openLink(link) {
  msg("Resolviendo enlace…");
  loading(true);
  try {
    const r = await resolveLink(link);
    if (r.kind === "site") {
      loading(false);
      msg("");
      addRecent({ label: r.name || r.siteUrl, siteUrl: r.siteUrl, path: "/", link });
      return showDrives({ siteId: r.siteUrl, name: r.name });
    }
    loc = { label: r.source === "teams" ? r.team || r.name || r.library : r.library, driveId: r.driveId, itemId: r.itemId, siteUrl: r.siteUrl, tab: r.source === "teams" ? "teams" : "sites", link };
    addRecent({ label: r.name || r.library, driveId: r.driveId, itemId: r.itemId, siteUrl: r.siteUrl, path: r.folderPath || "/", link });
    await load(r.folderPath || "/");
    if (r.type === "file") msg(`Enlace a fichero: «${r.name}» está en esta carpeta`);
    if (r.note) msg(r.note);
  } catch (e) {
    loading(false);
    msg(e.message, true);
  }
}
$("linkForm").onsubmit = (ev) => {
  ev.preventDefault();
  const v = $("link").value.trim();
  if (v) openLink(v);
};
$("saveLink").onclick = async () => {
  const link = $("link").value.trim();
  if (!link) return msg("Pega primero un enlace para guardarlo", true);
  try {
    msg("Resolviendo enlace…");
    const r = await resolveLink(link);
    msg("");
    const label = await uiPrompt("Nombre del favorito", { title: "Guardar enlace en favoritos", value: r.name || r.library || link, okText: "Guardar" });
    if (!label) return;
    const body = r.kind === "site" ? { label, siteUrl: r.siteUrl, path: "/", link } : { label, driveId: r.driveId, itemId: r.itemId, siteUrl: r.siteUrl, path: r.folderPath || "/", link };
    await jpost("POST", "/api/favorites", body);
    msg(`Guardado «${label}» en favoritos`);
    loadFavs();
  } catch (e) {
    msg(e.message, true);
  }
};

// ---------- favoritos ----------
async function loadFavs() {
  const sort = $("favSort").value;
  const { items } = await api("GET", "/api/favorites?sort=" + sort).catch(() => ({ items: [] }));
  favKeys = new Set(items.map((f) => f.key));
  repaintStars();
  if (curTab === "home") renderHome();
  const ul = $("favs");
  ul.textContent = "";
  $("favsEmpty").hidden = items.length > 0;
  const patch = (f, body) => jpost("PATCH", `/api/favorites?id=${encodeURIComponent(f.id)}`, body);
  for (const f of items) {
    const li = document.createElement("li");
    li.title = `${f.label} — ${f.path}${f.uses ? ` · ${f.uses} uso(s)` : ""}`;
    const l = document.createElement("span");
    l.className = "lbl";
    l.textContent = f.label;
    const u = document.createElement("span");
    u.className = "uses";
    u.textContent = f.uses ? String(f.uses) : "";
    u.title = "Usos";
    const parts = [icon(favIcon(f)), l, u];
    if (sort === "manual") {
      parts.push(btn("↑", "Subir", async () => (await patch(f, { move: -1 }), loadFavs())));
      parts.push(btn("↓", "Bajar", async () => (await patch(f, { move: 1 }), loadFavs())));
    }
    parts.push(btn("✎", "Renombrar", async () => {
      const label = await uiPrompt("Nuevo nombre", { title: "Renombrar favorito", value: f.label, okText: "Renombrar" });
      if (!label || label === f.label) return;
      await patch(f, { label });
      loadFavs();
    }));
    parts.push(btn("✕", "Quitar", async () => {
      if (!(await uiConfirm(`Se quitará «${f.label}» de favoritos.`, { title: "Quitar favorito", danger: true, okText: "Quitar" }))) return;
      await api("DELETE", `/api/favorites?id=${encodeURIComponent(f.id)}`);
      loadFavs();
    }));
    li.append(...parts);
    li.onclick = () => {
      patch(f, { use: true }).then(() => sort === "uses" && loadFavs()).catch(() => {});
      openFavorite(f);
    };
    ul.append(li);
  }
}
$("favSort").value = localStorage.getItem("onedrive.favSort") === "uses" ? "uses" : "manual";
$("favSort").onchange = () => {
  localStorage.setItem("onedrive.favSort", $("favSort").value);
  loadFavs();
};
$("star").onclick = async () => {
  const def = cwd === "/" ? loc.label : cwd.split("/").filter(Boolean).pop();
  const label = await uiPrompt("Nombre del favorito", { title: "Añadir a favoritos", value: def, okText: "Guardar" });
  if (!label) return;
  try {
    await jpost("POST", "/api/favorites", { kind: "folder", label, driveId: loc.driveId, itemId: loc.itemId, siteUrl: loc.siteUrl, path: cwd, link: loc.link });
    msg(`Guardado «${label}» en favoritos`);
    loadFavs();
  } catch (e) {
    msg(e.message, true);
  }
};

// ---------- Inicio (dashboard de favoritos) ----------
const KIND_LABEL = { folder: "Carpeta", file: "Archivo", site: "Sitio", library: "Biblioteca", team: "Equipo", channel: "Canal", link: "Enlace" };
const KIND_ICON = { site: "site", library: "lib", team: "team", channel: "channel", link: "link", folder: "folder" };
const ICON_COLOR = { folder: "--folder", word: "--word", excel: "--excel", ppt: "--ppt", pdf: "--pdf", img: "--img", video: "--vid", zip: "--zip", code: "--code", text: "--txt", file: "--txt", site: "--site", lib: "--lib", team: "--site", channel: "--site", link: "--muted" };
function favIcon(f) {
  const k = kindOf(f);
  if (k !== "file") return KIND_ICON[k];
  return EXT_MAP[(f.ext || (f.label.split(".").pop() || "")).toLowerCase()] || "file";
}
function where(f) {
  const k = kindOf(f);
  if (k === "site" || k === "team") return (f.siteUrl || f.webUrl || "").replace(/^https:\/\//, "");
  const p = f.path && f.path !== "/" ? f.path : "";
  return [KIND_LABEL[k], k === "file" && f.ext ? f.ext.toUpperCase() : "", p].filter(Boolean).join(" · ");
}
// Paleta de colores de los tiles (misma lista que FAV_COLORS en src/favorites.ts; valores en app.css --tile-<color>).
const FAV_COLORS = ["blue", "indigo", "violet", "pink", "red", "orange", "amber", "green", "teal", "slate"];
const COLOR_LABEL = { blue: "Azul", indigo: "Índigo", violet: "Violeta", pink: "Rosa", red: "Rojo", orange: "Naranja", amber: "Ámbar", green: "Verde", teal: "Turquesa", slate: "Gris" };
const tileColor = (f, ic) => (FAV_COLORS.includes(f.color) ? `var(--tile-${f.color})` : `var(${ICON_COLOR[ic] || "--accent"})`);

// Menú contextual de un tile (acciones + selector de color). Uno abierto a la vez; Esc o clic fuera lo cierran.
let openMenu = null;
function closeMenu() {
  if (!openMenu) return;
  openMenu.el.remove();
  openMenu.btn.setAttribute("aria-expanded", "false");
  document.removeEventListener("mousedown", openMenu.out, true);
  document.removeEventListener("keydown", openMenu.key, true);
  openMenu = null;
}
function tileMenu(anchor, items, colorOf) {
  closeMenu();
  const m = document.createElement("div");
  m.className = "tile-menu";
  m.setAttribute("role", "menu");
  for (const [label, fn, cls] of items) {
    const b = document.createElement("button");
    b.type = "button";
    b.setAttribute("role", "menuitem");
    b.className = cls || "";
    b.textContent = label;
    b.onclick = (e) => {
      e.stopPropagation();
      closeMenu();
      Promise.resolve(fn()).catch((err) => msg(err.message, true));
    };
    m.append(b);
  }
  if (colorOf) {
    const h = document.createElement("div");
    h.className = "tile-menu-h";
    h.textContent = "Color";
    const g = document.createElement("div");
    g.className = "swatches";
    for (const c of ["auto", ...FAV_COLORS]) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "swatch" + (c === "auto" ? " auto" : "") + ((colorOf.current || "auto") === c ? " on" : "");
      b.setAttribute("role", "menuitemradio");
      b.setAttribute("aria-checked", String((colorOf.current || "auto") === c));
      b.title = c === "auto" ? "Automático (por tipo)" : COLOR_LABEL[c];
      b.setAttribute("aria-label", b.title);
      if (c !== "auto") b.style.setProperty("--sw", `var(--tile-${c})`);
      b.onclick = (e) => {
        e.stopPropagation();
        closeMenu();
        colorOf.set(c).catch((err) => msg(err.message, true));
      };
      g.append(b);
    }
    m.append(h, g);
  }
  anchor.parentElement.append(m);
  anchor.setAttribute("aria-expanded", "true");
  const out = (e) => !m.contains(e.target) && e.target !== anchor && closeMenu();
  const key = (e) => {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    closeMenu();
    anchor.focus();
  };
  document.addEventListener("mousedown", out, true);
  document.addEventListener("keydown", key, true);
  openMenu = { el: m, btn: anchor, out, key };
  m.querySelector("button")?.focus();
}

function card(f, { recent = false } = {}) {
  const wrap = document.createElement("div");
  wrap.className = "tile-wrap";
  const ic = favIcon(f);
  const c = document.createElement("button");
  c.type = "button";
  c.className = "nx-tile fav-tile" + (FAV_COLORS.includes(f.color) ? " colored" : "");
  c.style.setProperty("--tile", tileColor(f, ic));
  c.title = `${f.label}${f.webUrl ? "\n" + f.webUrl : ""}`;
  const k = document.createElement("span");
  k.className = "nx-tile-kicker";
  k.textContent = recent ? [KIND_LABEL[kindOf(f)], f.openedAt && when(f.openedAt)].filter(Boolean).join(" · ") : [KIND_LABEL[kindOf(f)] + (kindOf(f) === "file" && f.ext ? ` · ${f.ext.toUpperCase()}` : ""), f.uses ? `${f.uses} uso(s)` : ""].filter(Boolean).join(" · ");
  const t = document.createElement("span");
  t.className = "nx-tile-title";
  t.textContent = f.label;
  c.append(t, k);
  c.setAttribute("aria-label", `Abrir ${f.label} (${where(f)})`);
  c.onclick = () => {
    if (!recent) jpost("PATCH", `/api/favorites?id=${encodeURIComponent(f.id)}`, { use: true }).catch(() => {});
    return recent ? openLocation(f) : openFavorite(f);
  };
  const more = document.createElement("button");
  more.type = "button";
  more.className = "tile-more";
  more.textContent = "⋯";
  more.title = "Opciones";
  more.setAttribute("aria-label", `Opciones de ${f.label}`);
  more.setAttribute("aria-haspopup", "menu");
  more.setAttribute("aria-expanded", "false");
  const patch = (body) => jpost("PATCH", `/api/favorites?id=${encodeURIComponent(f.id)}`, body);
  more.onclick = (e) => {
    e.stopPropagation();
    if (openMenu?.btn === more) return closeMenu();
    if (recent)
      return tileMenu(more, [["☆ Pasar a favoritos", async () => {
        const { id, openedAt, ...rest } = f;
        await jpost("POST", "/api/favorites", rest);
        msg(`Guardado «${f.label}» en favoritos`);
        await loadFavs();
      }]]);
    const items = [];
    if (kindOf(f) === "file") items.push(["⤓ Descargar", () => downloadFav(f)]);
    if (f.webUrl) items.push(["↗ Abrir en web", () => openWeb(f.webUrl)()]);
    items.push(["✎ Renombrar", async () => {
      const label = await uiPrompt("Nuevo nombre", { title: "Renombrar favorito", value: f.label, okText: "Renombrar" });
      if (!label || label === f.label) return;
      await patch({ label });
      await loadFavs();
    }]);
    items.push(["✕ Quitar de favoritos", async () => {
      if (!(await uiConfirm(`Se quitará «${f.label}» de favoritos.`, { title: "Quitar favorito", danger: true, okText: "Quitar" }))) return;
      await api("DELETE", `/api/favorites?id=${encodeURIComponent(f.id)}`);
      msg(`«${f.label}» quitado de favoritos`);
      await loadFavs();
    }, "danger"]);
    tileMenu(more, items, { current: f.color, set: async (color) => (await patch({ color }), loadFavs()) });
  };
  wrap.append(c, more);
  return wrap;
}
function section(title, items, opts) {
  const s = document.createElement("section");
  const h = document.createElement("h2");
  h.textContent = title;
  const n = document.createElement("span");
  n.className = "count";
  n.textContent = String(items.length);
  h.append(n);
  const g = document.createElement("div");
  g.className = "nx-tiles";
  items.forEach((f) => g.append(card(f, opts)));
  s.append(h, g);
  return s;
}
async function showHome() {
  setTab("home");
  msg("");
  await renderHome();
}
async function renderHome() {
  const box = $("home");
  try {
    const d = await api("GET", "/api/home");
    box.textContent = "";
    if (!d.total) {
      const e = document.createElement("div");
      e.className = "home-empty";
      const bi = document.createElement("span");
      bi.className = "big-icon";
      bi.innerHTML = ICONS.star;
      const h = document.createElement("h3");
      h.textContent = "Aún no tienes favoritos";
      const p = document.createElement("p");
      p.innerHTML = "Pulsa <b>☆</b> junto a cualquier carpeta, archivo, sitio, biblioteca, equipo o canal (en Mis archivos, Compartido conmigo, SharePoint, Equipos de Teams o en los resultados de búsqueda) y aparecerá aquí. También puedes pegar un enlace arriba y pulsar «★ Guardar».";
      e.append(bi, h, p);
      box.append(e);
    }
    if (d.top.length > 2) box.append(section("Más usados", d.top));
    if (d.groups.folders.length) box.append(section("Carpetas", d.groups.folders));
    if (d.groups.files.length) box.append(section("Archivos", d.groups.files));
    if (d.groups.places.length) box.append(section("Sitios, equipos, canales y bibliotecas", d.groups.places));
  } catch (e) {
    msg(e.message, true);
  }
}

// ---------- eventos ----------
document.querySelectorAll(".tabs button").forEach((b) => (b.onclick = () => {
  if (b.dataset.tab === "home") return showHome();
  if (b.dataset.tab === "mine") {
    loc = { label: "Mis archivos", tab: "mine" };
    return load("/");
  }
  if (b.dataset.tab === "shared") return showShared();
  $("siteQ").value = "";
  if (b.dataset.tab === "teams") return showTeams("");
  return showSites("");
}));
$("siteQ").oninput = () => (curTab === "teams" ? teamsState.items.length && renderTeams() : sitesState.items.length && renderSites());
$("siteQ").onkeydown = (ev) => ev.key === "Enter" && (curTab === "teams" ? showTeams(ev.target.value.trim()) : showSites(ev.target.value.trim()));

$("loginBtn").onclick = async () => {
  try {
    const d = await api("POST", "/api/login");
    const el = $("loginMsg");
    if (d.kind === "browser") {
      el.textContent = d.message + " Esta pantalla se actualizará sola.";
      setTimeout(status, 3000);
      return;
    }
    el.textContent = "Abre ";
    const a = document.createElement("a");
    a.href = d.verification_uri;
    a.target = "_blank";
    a.rel = "noopener";
    a.textContent = d.verification_uri;
    el.append(a, ` e introduce el código ${d.user_code}. Esta pantalla se actualizará sola.`);
    setTimeout(status, 3000);
  } catch (e) {
    $("loginMsg").textContent = e.message;
  }
};
$("atalayaUpdate").onclick = () => updateFromOneDrive();
$("logout").onclick = async () => {
  let err = "";
  try {
    await api("POST", "/api/logout");
  } catch (e) {
    err = e.message;
  }
  showLogin(err ? `Error al cerrar sesión: ${err}` : "Sesión cerrada.");
  await status();
};
$("refresh").onclick = () => load(cwd);
$("newFolder").onclick = async () => {
  const n = await uiPrompt("Nombre de la carpeta", { title: "Nueva carpeta", okText: "Crear", validate: (v) => (/[\\/:*?"<>|]/.test(v) ? "No uses \\ / : * ? \" < > |" : "") });
  if (n) await run(() => api("POST", "/api/folder?" + q(join(cwd, n))));
};
$("file").onchange = async (ev) => {
  const files = [...ev.target.files];
  ev.target.value = "";
  await run(async () => {
    for (const f of files) {
      msg(`Subiendo ${f.name}…`);
      await api("PUT", "/api/upload?" + q(join(cwd, f.name)) + "&conflict=rename", f, { "Content-Type": "application/octet-stream" });
    }
  });
};
$("q").onkeydown = async (ev) => {
  if (ev.key !== "Enter") return;
  const term = ev.target.value.trim();
  if (!term) return load(cwd);
  msg("");
  loading(true);
  try {
    render((await api("GET", "/api/search?" + q("/") + "&q=" + encodeURIComponent(term))).items, !loc.itemId);
  } catch (e) {
    loading(false);
    msg(e.message, true);
  }
};
status().catch((e) => msg(e.message, true));
