// Pantalla del plugin Jira para Atalaya: espejo Markdown (árbol a ancho completo + modal de fichero con vista/edición),
// backlog (agrupación, rank, filtros), tablero, modal unificado de issue (campos, transiciones, sprint, enlaces,
// adjuntos, comentarios, cambios de Atalaya) y novedades. Sin build ni dependencias: el HTML se genera escapando el contenido.
"use strict";

// Inserción de nodos a prueba de null: replaceChildren/append(null) insertan el texto «null». La pantalla vive en su
// propio iframe, así que se filtran null/undefined/false en todos los métodos de inserción.
for (const m of ["replaceChildren", "append", "prepend", "after", "before"]) {
  const orig = Element.prototype[m];
  Element.prototype[m] = function (...n) { return orig.apply(this, n.flat().filter((x) => x !== null && x !== undefined && x !== false)); };
}
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const h = (tag, attrs = {}, ...children) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
};
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const store = {
  get: (k, d) => { try { const v = localStorage.getItem(`jira.${k}`); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(`jira.${k}`, JSON.stringify(v)); } catch { /* sin almacenamiento */ } },
};

const S = { config: null, project: "", view: "mirror", tree: [], backlog: [], group: store.get("group", ""), board: null, fm: null, im: null, sel: new Set(), mirrorSel: new Set(), aiOnly: false, proposals: {} };

// ── Iconos (SVG constantes, estilo lucide) ───────────────────────────────────

const ICONS = {
  jira: '<path d="M12 2 2 12l10 10 10-10L12 2Zm0 6 4 4-4 4-4-4 4-4Z" fill="currentColor" stroke="none"/>',
  file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  "folder-open": '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v1H8a2 2 0 0 0-1.9 1.4L4 19"/><path d="M4 19h14l3-8H7z"/>',
  epic: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  board: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18M15 3v18"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  "chev-down": '<path d="m6 9 6 6 6-6"/>',
  "chev-right": '<path d="m9 6 6 6-6 6"/>',
  star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>',
  download: '<path d="M12 3v12m0 0-4-4m4 4 4-4M4 21h16"/>',
  upload: '<path d="M12 21V9m0 0-4 4m4-4 4 4M4 3h16"/>',
  save: '<path d="M5 3h11l3 3v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M7 3v5h8V3M7 21v-7h10v7"/>',
  filter: '<path d="M3 4h18l-7 8v6l-4 2v-8z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  ext: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  diff: '<path d="M12 3v14M5 10h14M5 21h14"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  link: '<path d="M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1"/><path d="M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/>',
  clip: '<path d="m21 12-8.5 8.5a6 6 0 0 1-8.5-8.5L13 3.5a4 4 0 0 1 5.7 5.7L10 18a2 2 0 0 1-2.8-2.8L15 7.5"/>',
  chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  sprint: '<path d="M21 12a9 9 0 1 1-9-9"/><path d="M21 3v6h-6"/>',
  ai: '<path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/><circle cx="12" cy="12" r="2.5"/>',
  atalaya: '<circle cx="12" cy="12" r="3"/><circle cx="5" cy="5" r="2"/><circle cx="19" cy="5" r="2"/><circle cx="12" cy="20" r="2"/><path d="m7 7 3 3M17 7l-3 3M12 15v3"/>',
  back: '<path d="M19 12H5m0 0 6-6m-6 6 6 6"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  alert: '<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17h.01"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 8h.01M11 12h1v5h1"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M6 6l1 15h10l1-15"/>',
  sub: '<path d="M6 3v12a3 3 0 0 0 3 3h9"/><path d="m15 15 3 3-3 3"/>',
  bulb: '<path d="M9 18h6M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.3 1 2.1V18h6v-1.2c0-.8.4-1.6 1-2.1A7 7 0 0 0 12 2z"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>',
};
function ico(name, size) {
  const s = h("span", { class: "ico", "aria-hidden": "true" });
  if (size) s.style.width = s.style.height = `${size}px`;
  s.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ""}</svg>`;
  return s;
}
function hydrateIcons(root = document) {
  for (const el of $$("[data-ico]", root)) {
    if (el.classList.contains("logo")) { el.replaceChildren(ico(el.dataset.ico, 16)); el.removeAttribute("data-ico"); }
    else el.replaceWith(ico(el.dataset.ico));
  }
}

// ── Tema: respeta el del dashboard (?mode=&theme= o postMessage) y si no, el del sistema ─

// Colores de la paleta elegida en Atalaya (mismos nombres de variable que aquí)
function applyColors(colores) {
  for (const k of ["bg", "surface-solid", "text", "text-2", "muted", "accent", "ok", "warn", "err"]) {
    if (/^#[0-9a-f]{6}$/i.test(colores?.[k])) document.documentElement.style.setProperty(`--${k}`, colores[k]);
  }
  if (/^#[0-9a-f]{6}$/i.test(colores?.accent)) {
    document.documentElement.style.setProperty("--accent-2", colores.accent);
    document.documentElement.style.setProperty("--bg-glow-1", `color-mix(in srgb, ${colores.accent} 14%, transparent)`);
  }
}
function applyTheme(mode, theme) {
  const root = document.documentElement;
  if (mode === "dark" || mode === "light") root.dataset.mode = mode;
  if (theme && /^[a-z]+$/.test(theme)) root.dataset.theme = theme;
}
function initTheme() {
  const q = new URLSearchParams(location.search);
  const mq = matchMedia("(prefers-color-scheme: dark)");
  const fixed = q.get("mode") || q.get("theme-mode");
  applyTheme(fixed || store.get("mode", null) || (mq.matches ? "dark" : "light"), q.get("theme") || store.get("theme", null));
  if (!fixed) mq.addEventListener?.("change", (e) => { if (!store.get("mode", null)) applyTheme(e.matches ? "dark" : "light"); });
  addEventListener("message", (e) => {
    const d = e.data;
    if (!d || typeof d !== "object" || !/^atalaya[:-]theme$/.test(String(d.type))) return;
    if (e.source !== window.parent) return;
    applyTheme(d.mode, d.theme);
    applyColors(d.colores);
    store.set("mode", d.mode || null);
    store.set("theme", d.theme || null);
  });
}

// ── API, toasts ───────────────────────────────────────────────────────────────

async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (data.code === "SESSION_EXPIRED") setSession(false, data.error);
    const err = new Error(data.error || `Error ${res.status}`);
    err.code = data.code;
    throw err;
  }
  return data;
}

function toast(msg, isErr = false) {
  const box = $("#toasts");
  const t = h("div", { class: `toast ${isErr ? "err" : "ok"}`, role: isErr ? "alert" : "status" },
    ico(isErr ? "alert" : "check"), h("div", { class: "grow" }, msg),
    h("button", { class: "x", "aria-label": "Cerrar aviso", onclick: () => close() }, ico("x", 13)));
  const close = () => { t.classList.add("out"); setTimeout(() => t.remove(), 250); };
  box.append(t);
  while (box.children.length > 4) box.firstChild.remove();
  setTimeout(close, isErr ? 8000 : 4000);
}

async function run(fn, okMsg) {
  try {
    const r = await fn();
    if (okMsg) toast(typeof okMsg === "function" ? okMsg(r) : okMsg);
    return r;
  } catch (e) {
    toast(e.message, true);
    return undefined;
  }
}

// ── Modales (apilables, Esc, overlay, foco) ─────────────────────────────────

const modals = [];
/** Abre un modal. size: "" | "wide" | "full". beforeClose puede devolver false (o Promise<false>) para impedir el cierre. */
function openModal({ title, icon, size = "", body, foot, onClose, beforeClose, label }) {
  const prevFocus = document.activeElement;
  const titleEl = h("span", { class: "t" }, title);
  const head = h("div", { class: "modal-head" },
    h("h2", { id: `mt-${modals.length}` }, icon ? ico(icon) : null, titleEl),
    h("span", { class: "head-extra row" }),
    h("button", { class: "btn icon sm ghost", "aria-label": "Cerrar (Esc)", title: "Cerrar (Esc)", onclick: () => m.close() }, ico("x")));
  const bodyEl = h("div", { class: "modal-body" });
  const footEl = h("div", { class: "modal-foot" });
  const box = h("div", { class: `modal glass ${size}`, role: "dialog", "aria-modal": "true", "aria-labelledby": `mt-${modals.length}`, "aria-label": label, tabindex: "-1" }, head, bodyEl, footEl);
  const back = h("div", { class: "backdrop" }, box);
  let downOnBack = false;
  back.addEventListener("mousedown", (e) => { downOnBack = e.target === back; });
  back.addEventListener("click", (e) => { if (e.target === back && downOnBack) m.close(); });
  const m = {
    el: box, body: bodyEl, foot: footEl, head, extra: $(".head-extra", head), closed: false,
    setTitle(t, i) { titleEl.textContent = t; if (i !== undefined) { const old = $("h2 .ico", head); if (old) old.replaceWith(ico(i)); } },
    setBody(...n) { bodyEl.replaceChildren(...n.filter(Boolean)); },
    setFoot(...n) { footEl.replaceChildren(...n.filter(Boolean)); footEl.classList.toggle("hidden", !footEl.children.length); },
    async close(force = false) {
      if (m.closed) return;
      if (!force && beforeClose && (await beforeClose()) === false) return;
      m.closed = true;
      back.remove();
      modals.splice(modals.indexOf(m), 1);
      onClose?.();
      if (prevFocus && document.contains(prevFocus)) prevFocus.focus?.();
    },
  };
  if (body) m.setBody(...(Array.isArray(body) ? body : [body]));
  m.setFoot(...(foot || []));
  $("#modals").append(back);
  modals.push(m);
  setTimeout(() => (box.querySelector("[autofocus], input:not([type=hidden]), select, textarea") || box).focus(), 0);
  return m;
}

/** Diálogo con botones: resuelve el value del botón pulsado; Esc/cerrar resuelve el del primero (cancelar). */
function modal(title, body, buttons, opts = {}) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (done) return; done = true; resolve(v); };
    const m = openModal({
      title, icon: opts.icon, size: opts.size || "", body: body instanceof Node ? body : h("p", { style: "margin:0;line-height:1.55" }, body),
      onClose: () => finish(buttons[0]?.value),
    });
    m.setFoot(...buttons.map((b) => h("button", { class: `btn ${b.class || ""}`, onclick: () => { finish(b.value); m.close(true); } }, b.label)));
    if (opts.onOpen) opts.onOpen(m, (v) => { finish(v); m.close(true); });
    const primary = $(".btn.primary", m.foot);
    if (primary && !(body instanceof Node && body.querySelector?.("input,select,textarea"))) setTimeout(() => primary.focus(), 0);
  });
}
const confirmBox = (title, text, okLabel = "Confirmar", danger = false) =>
  modal(title, text, [{ label: "Cancelar", value: false }, { label: okLabel, value: true, class: danger ? "primary danger" : "primary" }], { icon: danger ? "alert" : "info" });

// ── Markdown → HTML (escapado) ───────────────────────────────────────────────

function inline(s) {
  let out = esc(s);
  out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/(^|[^*])\*([^*]+)\*/g, "$1<em>$2</em>");
  out = out.replace(/~~([^~]+)~~/g, "<del>$1</del>");
  out = out.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, (_, t, u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${t}</a>`);
  return out.replace(/\\([\\`*_[\]<>|~#.-])/g, "$1");
}

const META_LABELS = { key: "Clave", type: "Tipo", status: "Estado", priority: "Prioridad", assignee: "Asignado", storyPoints: "SP", sprint: "Sprint", parent: "Padre", labels: "Etiquetas" };
function frontMatter(md) {
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(md);
  if (!m) return { meta: null, rest: md };
  const meta = {};
  for (const line of m[1].split("\n")) { const x = /^([A-Za-z_]+):\s*(.*)$/.exec(line); if (x) meta[x[1]] = x[2].trim(); }
  return { meta, rest: md.slice(m[0].length) };
}

function mdToHtml(md, withMeta = false) {
  const { meta, rest } = frontMatter(md);
  const lines = rest.split("\n");
  const out = [];
  if (withMeta && meta) {
    const avatarHtml = (name) => { let n = 0; for (const c of name) n = (n * 31 + c.charCodeAt(0)) >>> 0; return `<span class="avatar xs" style="background:hsl(${n % 360} 55% 48%)">${esc(initials(name))}</span>`; };
    const val = (k, v) => {
      if (k === "assignee") {
        const m = /^(.*?)\s*\(([^()]+)\)\s*$/.exec(v);
        const name = (m ? m[1] : v).trim();
        return `<span class="chip" title="${esc(m ? `accountId: ${m[2]}` : name)}"><span class="muted">Asignado</span> ${avatarHtml(name)}<b>${esc(name)}</b></span>`;
      }
      if (k === "labels") {
        const list = v.replace(/^\[|\]$/g, "").split(",").map((x) => x.trim()).filter(Boolean);
        return list.length ? `<span class="chip"><span class="muted">Etiquetas</span></span>${list.map((l) => `<span class="chip accent">${esc(l)}</span>`).join("")}` : "";
      }
      return `<span class="chip${k === "status" ? " accent" : ""}"><span class="muted">${esc(META_LABELS[k])}</span> <b>${esc(v)}</b></span>`;
    };
    const chips = Object.keys(META_LABELS).filter((k) => meta[k] && meta[k] !== "[]").map((k) => val(k, meta[k])).filter(Boolean);
    if (chips.length) out.push(`<div class="meta-card">${chips.join("")}</div>`);
  }
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (/^(```|~~~)/.test(line)) {
      const buf = [];
      i++;
      while (i < lines.length && !/^(```|~~~)/.test(lines[i])) buf.push(lines[i++]);
      i++;
      out.push(`<pre><code>${esc(buf.join("\n"))}</code></pre>`);
      continue;
    }
    let m;
    if ((m = /^(#{1,6})\s+(.*)$/.exec(line))) {
      const lvl = m[1].length;
      out.push(`<h${lvl}>${inline(m[2])}</h${lvl}>`);
      i++;
      // Sección vacía: siguiente línea no vacía es otro encabezado del mismo nivel o superior (o fin)
      let j = i;
      while (j < lines.length && !lines[j].trim()) j++;
      const nx = j < lines.length ? /^(#{1,6})\s/.exec(lines[j]) : null;
      if (lvl >= 2 && (j >= lines.length || (nx && nx[1].length <= lvl))) {
        const t = m[2].toLowerCase();
        const ph = /criterio/.test(t) ? "Sin criterios" : /tarea/.test(t) ? "Sin tareas" : /descrip/.test(t) ? "Sin descripción" : "Sin contenido";
        out.push(`<p class="placeholder">${ph}</p>`);
      }
      continue;
    }
    if (/^\s*([-*+]|\d+[.)])\s/.test(line)) {
      const ordered = /^\s*\d/.test(line);
      const items = [];
      while (i < lines.length && /^\s*([-*+]|\d+[.)])\s|^\s{2,}\S/.test(lines[i])) {
        const it = lines[i].replace(/^\s*([-*+]|\d+[.)])\s/, "");
        items.push(`<li>${inline(it.replace(/^\[ \] /, "☐ ").replace(/^\[x\] /i, "☑ "))}</li>`);
        i++;
      }
      out.push(ordered ? `<ol>${items.join("")}</ol>` : `<ul>${items.join("")}</ul>`);
      continue;
    }
    if (/^\|/.test(line)) {
      const rows = [];
      while (i < lines.length && /^\|/.test(lines[i])) rows.push(lines[i++]);
      const cells = (r) => r.replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      const body = rows.filter((r, j) => !(j === 1 && /^\|[\s|:-]+\|$/.test(r)));
      out.push(`<table>${body.map((r, j) => `<tr>${cells(r).map((c) => (j === 0 ? `<th>${inline(c)}</th>` : `<td>${inline(c)}</td>`)).join("")}</tr>`).join("")}</table>`);
      continue;
    }
    if (/^>/.test(line)) {
      const buf = [];
      while (i < lines.length && /^>/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, ""));
      out.push(`<blockquote>${inline(buf.join(" "))}</blockquote>`);
      continue;
    }
    if (/^---+$/.test(line)) { out.push("<hr>"); i++; continue; }
    if (/^<!--.*-->$/.test(line.trim())) { out.push(`<p class="lock">🔒 ${esc(line.replace(/<!--\s*|\s*-->/g, ""))}</p>`); i++; continue; }
    if (!line.trim()) { i++; continue; }
    const buf = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|```|~~~|>|\||\s*([-*+]|\d+[.)])\s)/.test(lines[i])) buf.push(lines[i++]);
    out.push(`<p>${buf.map(inline).join("<br>")}</p>`);
  }
  return out.join("\n");
}
function mdEl(md, withMeta = false, cls = "md") {
  const div = h("div", { class: cls });
  div.innerHTML = mdToHtml(md, withMeta);
  return div;
}

// ── Diff por líneas (LCS) ─────────────────────────────────────────────────────

function diffLines(a, b) {
  const x = a.split("\n"), y = b.split("\n");
  const n = x.length, m = y.length;
  if (n * m > 4_000_000) return [...x.map((l) => ["-", l]), ...y.map((l) => ["+", l])];
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (x[i] === y[j]) { out.push([" ", x[i]]); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) out.push(["-", x[i++]]);
    else out.push(["+", y[j++]]);
  }
  while (i < n) out.push(["-", x[i++]]);
  while (j < m) out.push(["+", y[j++]]);
  return out;
}

function diffView(a, b, labels = ["local", "Jira"]) {
  const box = h("div", { class: "diff" });
  for (const [op, line] of diffLines(a, b)) box.append(h("div", { class: op === "+" ? "add" : op === "-" ? "del" : "" }, `${op === "+" ? "+ " : op === "-" ? "- " : "  "}${line}`));
  return h("div", { class: "stack" }, h("div", { class: "row" }, h("span", { class: "chip err" }, `− ${labels[0]}`), h("span", { class: "chip ok" }, `+ ${labels[1]}`)), box);
}

// ── Piezas visuales: avatar, tipo, prioridad, estado ─────────────────────────

function initials(name) {
  const p = String(name || "").trim().split(/\s+/).filter(Boolean);
  return ((p[0]?.[0] || "") + (p.length > 1 ? p[p.length - 1][0] : p[0]?.[1] || "")).toUpperCase() || "?";
}
function avatar(name) {
  if (!name) return h("span", { class: "avatar none", title: "Sin asignar" }, ico("user", 12));
  let n = 0;
  for (const c of name) n = (n * 31 + c.charCodeAt(0)) >>> 0;
  const a = h("span", { class: "avatar", title: name }, initials(name));
  a.style.background = `hsl(${n % 360} 55% 48%)`;
  return a;
}
function typeKind(type, isEpic, isSubtask) {
  const t = String(type || "").toLowerCase();
  if (isEpic || /epic|épica|epica/.test(t)) return ["epic", "E"];
  if (isSubtask || /sub/.test(t)) return ["sub", "S"];
  if (/bug|error|incid/.test(t)) return ["bug", "B"];
  if (/story|historia/.test(t)) return ["story", "H"];
  return ["task", "T"];
}
function typeBadge(i) {
  const [k, l] = typeKind(i.type, i.isEpic, i.isSubtask);
  return h("span", { class: `type ${k}`, title: i.type || "" }, l);
}
function prioBadge(p) {
  if (!p) return null;
  const t = p.toLowerCase();
  const [c, s] = /highest|blocker|cr[ií]tic|muy alta|urgent/.test(t) ? ["p1", "⇈"] : /high|alta|major/.test(t) ? ["p2", "↑"] : /low|baja|minor|trivial/.test(t) ? ["p4", "↓"] : ["p3", "="];
  return h("span", { class: `prio ${c}`, title: `Prioridad: ${p}` }, s);
}
const statusChip = (status, cat) => h("span", { class: `chip ${cat === "done" ? "done" : cat === "indeterminate" ? "indeterminate" : ""}` }, status || "—");
const spBadge = (sp) => (sp !== "" && sp !== null && sp !== undefined ? h("span", { class: "sp", title: "Story points" }, sp) : null);
const fmtDate = (v) => { const d = new Date(v); return isNaN(d.getTime()) ? String(v || "").slice(0, 16) : d.toLocaleString("es-ES", { dateStyle: "medium", timeStyle: "short" }); };
const skeleton = (n, cls = "sk-line") => Array.from({ length: n }, (_, i) => { const s = h("div", { class: `skeleton ${cls}` }); if (cls === "sk-line") s.style.width = `${60 + ((i * 37) % 35)}%`; return s; });
const emptyState = (icon, title, text, ...actions) => h("div", { class: "empty" }, ico(icon, 44), h("h3", {}, title), text ? h("p", {}, text) : null, actions.length ? h("div", { class: "row", style: "justify-content:center" }, actions) : null);

// ── Sesión y configuración ────────────────────────────────────────────────────

function setSession(valid, msg) {
  const s = $("#session");
  s.replaceChildren(h("span", {}, valid ? "Sesión activa" : msg || "Sin sesión"));
  s.title = valid ? "Sesión de Jira activa" : msg || "Sin sesión de Jira";
  s.className = "session " + (valid ? "ok" : "bad");
  $("#btn-login").classList.toggle("hidden", valid);
}

async function checkSession() {
  try {
    const s = await api("GET", "/api/session");
    setSession(s.valid, s.loginInProgress ? "Inicio de sesión en curso…" : s.error);
    return s.valid;
  } catch (e) {
    setSession(false, e.message);
    return false;
  }
}

async function loadConfig() {
  S.config = await api("GET", "/api/config");
  S.project = S.config.project || "";
  renderProjectButton();
}

async function saveConfig(patch) {
  S.config = await api("PUT", "/api/config", { project: S.project || undefined, ...patch });
}

// ── Selector de proyectos ─────────────────────────────────────────────────────

async function fetchProjects() {
  if (!S.projects) S.projects = (await api("GET", "/api/projects")).projects;
  return S.projects;
}
const projectName = (key) => S.projects?.find((p) => p.key === key)?.name || "";

function renderProjectButton() {
  const name = projectName(S.project);
  $("#project-btn .lbl").textContent = S.project ? `${S.project}${name ? ` · ${name}` : ""}` : "Elige un proyecto";
  const fav = $("#btn-fav");
  fav.classList.toggle("hidden", !S.project);
  const isFav = (S.config?.favorites || []).includes(S.project);
  fav.classList.toggle("on", isFav);
  fav.title = isFav ? "Quitar de favoritos" : "Marcar como favorito";
  fav.setAttribute("aria-pressed", String(isFav));
}

async function toggleFavorite(key) {
  const favs = new Set(S.config.favorites || []);
  favs.has(key) ? favs.delete(key) : favs.add(key);
  await run(() => saveConfig({ favorites: [...favs] }));
  renderProjectButton();
}

async function pickProject() {
  const input = h("input", { type: "search", placeholder: "Buscar por clave o nombre…", style: "width:100%", autofocus: true, "aria-label": "Buscar proyecto" });
  const list = h("div", { class: "picker-list", role: "listbox" }, ...skeleton(6));
  let act = 0;
  let rows = [];
  const key = await modal("Proyecto de Jira", h("div", {}, h("div", { class: "search", style: "width:100%" }, ico("search"), input), list), [{ label: "Cancelar", value: null }], {
    icon: "folder", size: "",
    onOpen: (_m, choose) => {
      const render = () => {
        const q = input.value.trim().toLowerCase();
        const all = (S.projects || []).filter((p) => !q || p.key.toLowerCase().includes(q) || p.name.toLowerCase().includes(q));
        const favs = S.config.favorites || [];
        const row = (p) => h("div", { class: "opt" + (p.key === S.project ? " sel" : ""), role: "option", onclick: () => choose(p.key) },
          h("button", { class: "star", title: "Favorito", "aria-label": `Favorito ${p.key}`, onclick: async (e) => { e.stopPropagation(); await toggleFavorite(p.key); render(); } }, favs.includes(p.key) ? "★" : "☆"),
          h("span", { class: "k" }, p.key), h("span", {}, p.name));
        const fav = all.filter((p) => favs.includes(p.key));
        const rest = all.filter((p) => !favs.includes(p.key));
        rows = [...fav, ...rest.slice(0, 300)];
        act = Math.min(act, Math.max(0, rows.length - 1));
        list.replaceChildren(
          fav.length ? h("h5", {}, "Favoritos") : null, ...fav.map(row),
          fav.length && rest.length ? h("h5", {}, "Todos") : null, ...rest.slice(0, 300).map(row),
          rest.length > 300 ? h("p", { class: "muted", style: "padding:8px" }, `… y ${rest.length - 300} más: afina la búsqueda`) : null,
          all.length ? null : h("p", { class: "muted", style: "padding:8px" }, "Ningún proyecto coincide."));
        $$(".opt", list)[act]?.classList.add("act");
      };
      input.addEventListener("input", () => { act = 0; render(); });
      input.addEventListener("keydown", (e) => {
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          act = Math.max(0, Math.min(rows.length - 1, act + (e.key === "ArrowDown" ? 1 : -1)));
          $$(".opt", list).forEach((o, i) => o.classList.toggle("act", i === act));
          $$(".opt", list)[act]?.scrollIntoView({ block: "nearest" });
        } else if (e.key === "Enter") { e.preventDefault(); if (rows[act]) choose(rows[act].key); }
      });
      fetchProjects().then(render).catch((e) => list.replaceChildren(h("p", { class: "muted", style: "padding:8px" }, `No se pudieron cargar los proyectos: ${e.message}`)));
    },
  });
  if (key) await selectProject(key);
}

async function selectProject(key) {
  if (!key || key === S.project) return;
  S.project = key;
  await run(() => saveConfig({ project: key }));
  renderProjectButton();
  refreshView();
}

// ── Espejo: árbol a ancho completo ────────────────────────────────────────────

const openDirs = () => {
  S.openDirs = S.openDirs?.project === S.project ? S.openDirs : { project: S.project, set: new Set(store.get(`open.${S.project}`, [])) };
  return S.openDirs.set;
};
const saveOpen = () => store.set(`open.${S.project}`, [...openDirs()]);

async function loadTree() {
  const box = $("#tree");
  if (!S.project) {
    $("#mirror-board").replaceChildren();
    box.replaceChildren(emptyState("folder", "Elige un proyecto", "Selecciona un proyecto de Jira arriba para ver su espejo Markdown. La bajada es siempre de un proyecto (y opcionalmente de un tablero).", h("button", { class: "btn primary", onclick: pickProject }, "Elegir proyecto")));
    return;
  }
  if (!S.tree.length || S.treeProject !== S.project) box.replaceChildren(...skeleton(10));
  const project = S.project;
  loadMirrorBoards(project);
  loadViewBoards();
  const r = await run(() => api("GET", `/api/tree?project=${encodeURIComponent(project)}`));
  if (!r || project !== S.project) return;
  S.tree = r.tree;
  S.treeProject = project;
  fillTreeFilters();
  renderTree();
  // Sin bajada automática: la bajada es explícita (proyecto o tablero) para no agotar el límite de la API de Jira
  if (r.pulling) watchPull(r.pulling.jobId, S.project);
}

/** Boards de un proyecto (misma fuente que el Tablero), con caché por proyecto. */
async function fetchBoards(project) {
  S.boardsCache = S.boardsCache || {};
  if (!S.boardsCache[project]) {
    const r = await api("GET", `/api/boards?project=${encodeURIComponent(project)}`);
    S.boardsCache[project] = (r?.boards || []).sort((a, b) => a.name.localeCompare(b.name));
  }
  return S.boardsCache[project];
}

/** Alternador «Ver tablero»: tableros bajados de todos los proyectos (+ «Todo el proyecto»). */
async function loadViewBoards() {
  const sel = $("#mirror-view");
  if (!sel) return;
  let boards = [];
  try { boards = (await api("GET", "/api/mirror/boards")).boards || []; } catch { boards = []; }
  const cur = store.get("mirrorView", "");
  sel.replaceChildren(h("option", { value: "" }, `Todo ${S.project || "el proyecto"}`),
    ...boards.map((b) => h("option", { value: `${b.project}:${b.id}` }, `${b.name || `Tablero ${b.id}`} · ${b.project}`)));
  const vb = parseViewBoard(cur);
  sel.value = vb && vb.project === S.project && boards.some((b) => `${b.project}:${b.id}` === cur) ? cur : "";
}
/** Tablero activo del alternador (solo si es del proyecto actual). */
function viewBoard() {
  const vb = parseViewBoard($("#mirror-view")?.value);
  return vb && vb.project === S.project ? vb.board : "";
}
async function onViewBoard(value) {
  store.set("mirrorView", value);
  const vb = parseViewBoard(value);
  if (vb && vb.project !== S.project) { await selectProject(vb.project); return; }
  renderTree();
}

/** «Tablero a bajar» cambia: si ya está bajado, «Ver tablero» pasa a él; si no, se avisa de que hay que bajarlo. */
async function onMirrorBoard(value) {
  store.set(`mirrorBoard.${S.project}`, value);
  const view = $("#mirror-view");
  const target = mirrorViewFor(S.project, value, [...view.options].map((o) => o.value));
  const hint = $("#mirror-board-hint");
  if (target !== null) {
    hint.classList.add("hidden");
    if (view.value !== target) { view.value = target; await onViewBoard(target); }
    return;
  }
  hint.textContent = "Este tablero aún no está bajado: pulsa «Bajar» para traerlo.";
  hint.classList.remove("hidden");
}

async function loadMirrorBoards(project) {
  const sel = $("#mirror-board");
  sel.replaceChildren(h("option", { value: "" }, "Todo el proyecto"));
  let boards = [];
  try { boards = await fetchBoards(project); } catch (e) { toast(e.message, true); }
  if (project !== S.project) return;
  const remembered = String(store.get(`mirrorBoard.${project}`, ""));
  sel.replaceChildren(h("option", { value: "" }, "Todo el proyecto"),
    ...boards.map((b) => h("option", { value: b.id, selected: String(b.id) === remembered || undefined }, `${b.name} (${b.id})`)));
  sel.value = boards.some((b) => String(b.id) === remembered) ? remembered : "";
  $("#mirror-board-hint")?.classList.add("hidden");
}

/** Rellena un selector de personas conservando las opciones fijas (todos / yo / sin asignar) y el valor actual. */
function fillPeople(sel, people) {
  const cur = sel.value;
  const fixed = [...sel.options].filter((o) => ["", "me", "none"].includes(o.value)).map((o) => o.cloneNode(true));
  if (sel.dataset.field === "assignee" && !fixed.some((o) => o.value === "none")) fixed.push(h("option", { value: "none" }, "Sin asignar"));
  const opts = people.map((p) => h("option", { value: p.id }, p.name));
  if (cur && ![...fixed, ...opts].some((o) => o.value === cur)) opts.push(h("option", { value: cur }, cur));
  sel.replaceChildren(...fixed, ...opts);
  sel.value = cur;
}

/** Usuarios asignables del proyecto desde Jira (una petición por proyecto y sesión de pantalla; el servidor también cachea). */
function projectPeople(project) {
  S.peopleCache = S.peopleCache || {};
  if (!S.peopleCache[project]) {
    S.peopleCache[project] = api("GET", `/api/people?project=${encodeURIComponent(project)}`)
      .then((r) => (r?.users || []).map((u) => ({ id: u.accountId, name: u.displayName })))
      .catch(() => { delete S.peopleCache[project]; return []; });
  }
  return S.peopleCache[project];
}

/** Rellena con las personas presentes y, al llegar, añade los asignables del proyecto. */
function fillPeopleFor(sel, present) {
  fillPeople(sel, present);
  const project = S.project;
  if (!project) return;
  projectPeople(project).then((list) => { if (project === S.project) fillPeople(sel, mergePeople(list, present)); });
}

function fillTreeFilters() {
  fillPeopleFor($("#tree-reporter"), peopleOf(S.tree, "reporter"));
  fillPeopleFor($("#tree-assignee"), peopleOf(S.tree, "assignee"));
  const st = $("#tree-status");
  const cur = st.value;
  const statuses = new Set();
  const walk = (l) => { for (const n of l || []) { if (n.status) statuses.add(n.status); walk(n.children); } };
  walk(S.tree);
  st.replaceChildren(h("option", { value: "" }, "Todos"), ...[...statuses].sort().map((s) => h("option", { value: s }, s)));
  st.value = statuses.has(cur) ? cur : "";
  fillOriginFilter();
}

function fillOriginFilter() {
  const sel = $("#tree-origin");
  const cur = sel.value;
  const list = draftOriginsOf(S.tree);
  sel.replaceChildren(h("option", { value: "" }, "Todos"), ...list.map((o) => h("option", { value: o.key, title: o.title }, o.title ? `${o.key} · ${o.title.length > 50 ? `${o.title.slice(0, 49)}…` : o.title}` : o.key)));
  if (cur && !list.some((o) => o.key === cur)) sel.append(h("option", { value: cur }, cur));
  sel.value = cur;
  sel.disabled = !list.length && !cur;
  sel.title = list.length ? "Borradores generados a partir de esta épica/historia (padre, enlace o cambio de generación)" : "No hay borradores con origen en el espejo";
}

/** Fija el filtro «Origen» (clic en el chip de un borrador). */
function setOriginFilter(key) {
  const sel = $("#tree-origin");
  if (key && ![...sel.options].some((o) => o.value === key)) sel.append(h("option", { value: key }, key));
  sel.value = key || "";
  renderTree();
}

function renderEmptyMirror() {
  const board = $("#mirror-board").value;
  const bname = board ? $("#mirror-board").selectedOptions[0]?.textContent : "";
  return emptyState("download", `El espejo de ${S.project} está vacío`,
    "Elige arriba el tablero (o «Todo el proyecto») y baja sus épicas, historias y tareas como Markdown. Solo se consulta ese proyecto/tablero.",
    h("button", { class: "btn primary", onclick: () => pullProject() }, ico("download"), board ? `Bajar tablero ${bname}` : `Bajar ${S.project}`));
}

async function pullProject() {
  const project = S.project;
  if (!project) { toast("Elige un proyecto antes de bajar el espejo", true); return pickProject(); }
  const board = Number($("#mirror-board").value) || undefined;
  const boardName = board ? ($("#mirror-board").selectedOptions[0]?.textContent || "").replace(/\s*\(\d+\)$/, "") : "";
  const r = await run(() => api("POST", "/api/pull", { project, ...(board ? { board, boardName } : {}), async: true }));
  if (r) watchPull(r.jobId, project);
}

function showProgress(job) {
  const box = $("#pull-progress");
  if (!job) return box.classList.add("hidden");
  const p = job.progress || {};
  box.classList.remove("hidden");
  box.classList.toggle("indet", p.phase !== "write" || !p.total);
  box.querySelector(".bar span").style.width = p.phase === "write" && p.total ? `${Math.max(5, Math.round((100 * p.done) / p.total))}%` : "";
  box.querySelector(".txt").textContent = p.phase === "write" && p.total ? `Bajando ${job.project}: ${p.done}/${p.total} ficheros…`
    : p.done ? `Consultando Jira (${job.project || "…"}): ${p.done} issues leídos…` : `Consultando Jira (${job.project || "…"})…`;
}

async function watchPull(jobId, project) {
  if (S.watching === jobId) return;
  S.watching = jobId;
  $("#btn-pull").disabled = true;
  try {
    for (;;) {
      let job;
      try { job = await api("GET", `/api/pull/${jobId}`); } catch (e) { toast(e.message, true); break; }
      if (S.project === project) showProgress(job);
      if (job.state === "running") { await sleep(1000); continue; }
      if (job.state === "error") toast(`Bajada de ${project}: ${job.error?.error || "error"}`, true);
      else {
        const x = job.result;
        toast(`Bajados ${x.project}: ${x.written.length} escritos, ${x.unchanged} sin cambios, ${x.skippedDirty.length} con cambios locales, ${x.conflicts.length} en conflicto`);
        if (x.truncated) toast(`Bajada de ${x.project} incompleta: se leyeron ${x.searched ?? "?"} issues (límite alcanzado). No se ha limpiado nada; acota la bajada por épica o clave.`, true);
      }
      break;
    }
  } finally {
    S.watching = null;
    showProgress(null);
    $("#btn-pull").disabled = false;
    if (S.project === project && S.view === "mirror") {
      const r = await run(() => api("GET", `/api/tree?project=${encodeURIComponent(project)}`));
      if (r) { S.tree = r.tree; fillTreeFilters(); renderTree(); }
      await loadViewBoards();
      onMirrorBoard($("#mirror-board").value);
    }
  }
}

function countFiles(n) { return n.type === "file" ? 1 : (n.children || []).reduce((a, c) => a + countFiles(c), 0); }
function splitName(n) {
  const m = /^([A-Za-z][A-Za-z0-9_]*-\d+)\s+(.*)$/.exec(n.name);
  return m ? [m[1], m[2]] : [null, n.name];
}

function renderTree() {
  const box = $("#tree");
  if (!S.tree.length) { box.replaceChildren(renderEmptyMirror()); return; }
  const q = $("#tree-filter").value.trim().toLowerCase();
  const selfMatch = (n) => n.name.toLowerCase().includes(q) || (n.title || "").toLowerCase().includes(q) || originText(n, q);
  // Si una carpeta coincide por sí misma (p. ej. la clave de la épica) se muestra con TODO su contenido
  const match = (n) => !q || selfMatch(n) || (n.children || []).some(match);
  const open = openDirs();
  const fr = $("#tree-reporter").value, fa = $("#tree-assignee").value, fs = $("#tree-status").value, fo = $("#tree-origin").value;
  const fb = viewBoard();
  const people = fr || fa || fs || fb || fo;
  let nodes = S.aiOnly ? pruneTree(S.tree, (k) => Boolean(S.proposals[k])) : S.tree;
  const focus = store.get("treeFocus", "");
  const focusNode = focus ? findDir(nodes, focus) || findDir(S.tree, focus) : null;
  if (focusNode) nodes = [focusNode];
  const focusChip = focus ? h("div", { class: "row tree-focus", style: "margin:4px 0 8px" },
    h("span", { class: "chip accent", title: focus }, ico("epic", 12), focusNode ? `Enfocado: ${focusNode.title ? `${splitName(focusNode)[0] || ""} ${focusNode.title}`.trim() : focusNode.name}` : `Carpeta enfocada no encontrada: ${focus}`,
      h("button", { class: "btn sm ghost", "aria-label": "Quitar el foco", title: "Quitar el foco", style: "margin-left:4px;padding:0 4px", onclick: () => setTreeFocus("") }, "✕"))) : null;
  // Ficheros sin dato de tablero (bajados antes de 2.7.0 o solo por proyecto): se ocultan con tablero elegido y se avisa
  const noData = fb ? filterTree(nodes, (n) => n.key && !n.epic && !Array.isArray(n.boards)).length : 0;
  if (people) nodes = filterTree(nodes, (n) => matchBoard(n, fb) && matchPerson(n, "reporter", fr) && matchPerson(n, "assignee", fa) && (!fs || n.status === fs) && matchOrigin(n, fo));
  const warn = noData ? h("div", { class: "chip accent", style: "margin:4px 0 8px" }, ico("alert", 12),
    "Hay ficheros sin dato de tablero (bajados por proyecto o con una versión anterior): se ocultan. Pulsa «Bajar» con este tablero para incluirlos.") : null;
  if (people && !nodes.length) { box.replaceChildren(focusChip || "", warn || "", emptyState("search", "Sin resultados", fb ? "Nada del espejo pertenece a este tablero: pulsa «Bajar» para bajarlo." : "Ningún fichero del espejo coincide con los filtros.")); updateMirrorSel(); return; }
  if (S.aiOnly && !nodes.length) { box.replaceChildren(focusChip || "", emptyState("ai", "Sin propuestas de la IA", "Ningún fichero del espejo tiene una propuesta pendiente.")); updateMirrorSel(); return; }
  const flags = (n) => h("span", { class: "meta" },
    n.dirty ? h("span", { class: "chip accent", title: "Cambios pendientes de subir" }, h("span", { class: "dot dirty" }), "pendiente") : null,
    n.conflict ? h("span", { class: "chip err", title: "Conflicto con Jira" }, h("span", { class: "dot conflict" }), "conflicto") : null);
  const label = (n) => { const [k, t] = splitName(n); return h("span", { class: "nm" }, k ? h("b", {}, k) : null, n.name === "_sin-epica" ? "Sin épica" : n.title || t); };
  const build = (nodes, depth, all = false) =>
    h("ul", { role: depth ? "group" : undefined }, nodes.filter((n) => all || match(n)).map((n) => {
      if (n.type === "dir") {
        const full = all || (Boolean(q) && selfMatch(n));
        const isOpen = open.has(n.path) || (Boolean(q) && !full) || (full && !all) || S.aiOnly || Boolean(people) || (focusNode && n === focusNode);
        const toggle = () => { isOpen ? open.delete(n.path) : open.add(n.path); saveOpen(); renderTree(); $(`.node[data-path="${CSS.escape(n.path)}"]`)?.focus(); };
        const isEpic = Boolean(n.key) && n.name !== "_sin-epica";
        const focused = focusNode && n.path === focusNode.path;
        return h("li", { role: "treeitem", "aria-expanded": String(isOpen) },
          h("div", { class: "node dir", tabindex: "0", "data-path": n.path, onclick: toggle,
            onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); } else if (e.key === "ArrowRight" && !isOpen) toggle(); else if (e.key === "ArrowLeft" && isOpen) toggle(); } },
            h("span", { class: `tw${isOpen ? " open" : ""}` }, ico("chev-right", 14)), isEpic ? mirrorBox(n) : null, ico(isEpic ? "epic" : isOpen ? "folder-open" : "folder"), label(n),
            h("span", { class: "count" }, `${countFiles(n)} ${countFiles(n) === 1 ? "fichero" : "ficheros"}`), flags(n),
            h("button", { class: "btn sm ghost focus-btn", title: focused ? "Quitar el foco" : "Enfocar esta carpeta: el árbol muestra solo ella y todo su contenido",
              "aria-label": focused ? "Quitar el foco" : `Enfocar ${n.name}`,
              onclick: (e) => { e.stopPropagation(); setTreeFocus(focused ? "" : n.path); }, onkeydown: (e) => e.stopPropagation() }, ico("filter", 12), focused ? "Quitar foco" : "Enfocar")),
          isOpen ? build(n.children || [], depth + 1, full) : null);
      }
      const sel = S.fm?.path === n.path;
      return h("li", { role: "treeitem" },
        h("div", { class: `node${n.epic ? " epicfile" : ""}${sel ? " sel" : ""}`, tabindex: "0", "data-path": n.path, title: n.path, onclick: () => openFile(n.path),
          onkeydown: (e) => { if (e.key === "Enter") { e.preventDefault(); openFile(n.path); } } },
          h("span", { class: "tw" }), n.key ? mirrorBox(n) : null, ico(n.epic ? "epic" : "file"), label(n),
          n.epic ? h("span", { class: "chip", style: "color:#a78bfa" }, "Épica") : null,
          n.draft ? h("span", { class: "chip accent", title: "Borrador: issue nueva aún no creada en Jira. Revísala y súbela con «Subir cambios»." }, ico("ai", 10), `Borrador${n.issueType ? ` · ${n.issueType}` : ""}`) : null,
          ...(n.draft ? (n.origins || []).map((o) => h("button", { class: `chip origin-chip${fo === o ? " accent" : ""}`, "data-origin": o,
            title: fo === o ? `Quitar el filtro por origen ${o}` : `Origen: ${o}${n.source ? ` (cambio ${n.source})` : ""}. Clic para ver solo los borradores salidos de ${o}`,
            onclick: (e) => { e.stopPropagation(); setOriginFilter(fo === o ? "" : o); }, onkeydown: (e) => e.stopPropagation() }, ico("epic", 10), `de ${o}`)) : []),
          n.key ? aiBadge(n.key) : null, flags(n)));
    }));
  box.replaceChildren(...(focusChip ? [focusChip] : []), ...(warn ? [warn] : []), build(nodes, 0));
  updateMirrorSel();
}

/** Busca una carpeta del árbol por ruta. */
function findDir(nodes, path) {
  for (const n of nodes || []) {
    if (n.type !== "dir") continue;
    if (n.path === path) return n;
    const c = findDir(n.children, path);
    if (c) return c;
  }
  return null;
}
/** Fija (o quita con "") el foco del árbol del Espejo en una carpeta; se recuerda en localStorage. */
function setTreeFocus(path) {
  store.set("treeFocus", path || "");
  if (path) { const open = openDirs(); open.add(path); saveOpen(); toast("Árbol enfocado en la carpeta"); }
  renderTree();
}

/** Casilla de selección del árbol; en una carpeta de épica con hijas pregunta si va sola o con ellas. */
function mirrorBox(n) {
  const all = n.type === "dir" ? subtreeKeys(n) : [n.key];
  const on = all.some((k) => S.mirrorSel.has(k));
  const box = h("input", { type: "checkbox", class: "sel-box", "aria-label": `Seleccionar ${n.key}`, checked: on || undefined,
    onclick: (e) => e.stopPropagation(), onkeydown: (e) => e.stopPropagation(),
    onchange: async (e) => {
      if (!e.target.checked) { for (const k of all) S.mirrorSel.delete(k); renderTree(); return; }
      let keys = [n.key];
      if (n.type === "dir" && all.length > 1) {
        const withChildren = await modal("Seleccionar épica", `${n.key} tiene ${all.length - 1} issue${all.length > 2 ? "s" : ""} hija${all.length > 2 ? "s" : ""}. ¿La incluyes sola o con sus hijas?`,
          [{ label: "Cancelar", value: null }, { label: "Solo la épica", value: false }, { label: "Con sus hijas", value: true, class: "primary" }], { icon: "epic" });
        if (withChildren === null) { e.target.checked = false; return; }
        keys = expandEpic(n, withChildren);
      }
      for (const k of keys) S.mirrorSel.add(k);
      renderTree();
    } });
  if (n.type === "dir" && on && !all.every((k) => S.mirrorSel.has(k))) box.indeterminate = true;
  return box;
}
function updateMirrorSel() {
  const n = S.mirrorSel.size;
  const b = $("#btn-mirror-ai");
  if (!b) return;
  b.classList.toggle("hidden", !n);
  b.lastChild.textContent = ` Cambio con IA (${n})`;
  const g = $("#btn-mirror-gen");
  if (g) { g.classList.toggle("hidden", !n); g.lastChild.textContent = ` Generar con Atalaya (${n})`; }
}

function toggleAll() {
  const open = openDirs();
  const dirs = [];
  const walk = (ns) => ns.forEach((n) => { if (n.type === "dir") { dirs.push(n.path); walk(n.children || []); } });
  walk(S.tree);
  const allOpen = dirs.every((d) => open.has(d));
  dirs.forEach((d) => (allOpen ? open.delete(d) : open.add(d)));
  saveOpen();
  renderTree();
}

// ── Espejo: modal de fichero (vista por defecto, editar con vista previa) ────

function computeSections(text) {
  const out = [];
  let fence = false;
  text.split("\n").forEach((line, i) => {
    if (/^(```|~~~)/.test(line)) fence = !fence;
    if (!fence && /^#{1,3}\s/.test(line)) out.push({ name: line.replace(/^#+\s+/, ""), line: i, level: /^(#+)/.exec(line)[1].length });
  });
  return out;
}
function sectionRange(lines, sections, idx) {
  const sec = sections[idx];
  let end = lines.length;
  for (const s of sections.slice(idx + 1)) if (s.level <= sec.level) { end = s.line; break; }
  return { start: sec.line, end };
}

function fileTitle(f) {
  const m = /^#\s+([A-Za-z][A-Za-z0-9_]*-\d+)\s+·\s+(.+)$/m.exec(f.text || "");
  return m ? `${m[1]} · ${m[2].trim()}` : f.path.split("/").pop().replace(/\.md$/, "");
}
function findNode(path, nodes = S.tree) {
  for (const n of nodes || []) {
    if (n.path === path && !(n.type === "dir" && n.virtual)) return n;
    const c = n.children && findNode(path, n.children);
    if (c) return c;
  }
  return null;
}
/** Ruta del fichero como breadcrumb compacto (Proyecto › Épica › Historia); ruta completa en tooltip y botón copiar. */
function breadcrumb(path) {
  const parts = path.split("/");
  const segs = parts.map((p, i) => {
    const sub = parts.slice(0, i + 1).join("/");
    const node = findNode(sub);
    const [k, t] = splitName({ name: p.replace(/\.md$/, "") });
    const text = i === 0 ? p : p === "_sin-epica" ? "Sin épica" : `${k ? `${k} · ` : ""}${node?.title || t}`;
    return h("span", { class: "crumb", title: text }, text);
  });
  const out = h("nav", { class: "crumbs", "aria-label": "Ruta", title: path });
  segs.forEach((s, i) => out.append(i ? h("span", { class: "sep", "aria-hidden": "true" }, "›") : null, s));
  out.append(h("button", { class: "btn icon sm ghost", title: `Copiar ruta: ${path}`, "aria-label": "Copiar ruta", onclick: async () => {
    try { await navigator.clipboard.writeText(path); toast("Ruta copiada"); } catch { toast(path); }
  } }, ico("copy", 13)));
  return out;
}

async function openFile(path, opts = {}) {
  const f = await run(() => api("GET", `/api/file?path=${encodeURIComponent(path)}`));
  if (!f) return;
  if (S.fm && !S.fm.m.closed) {
    if (modals[modals.length - 1] === S.fm.m) {
      if (S.fm.path === path && S.fm.unsaved) { if (opts.edit && S.fm.mode !== "edit") S.fm.setMode("edit"); return; }
      if (S.fm.path !== path && !(await S.fm.confirmDiscard())) return;
      S.fm.load(f, opts.edit ? "edit" : "view");
      return;
    }
    // Hay otro modal encima (p. ej. el de issue): se cierra el de fichero de abajo y se abre arriba
    if (!(await S.fm.confirmDiscard())) return;
    await S.fm.m.close(true);
  }
  const F = { path, file: f, mode: opts.edit ? "edit" : "view", section: -1, unsaved: false, preview: store.get("preview", true), rich: store.get("richEdit", true), blocks: null };
  S.fm = F;
  const textarea = h("textarea", { spellcheck: "false", "aria-label": "Markdown" });
  const preview = h("div", { class: "md" });
  F.confirmDiscard = async () => !F.unsaved || (await confirmBox("Cambios sin guardar", "Hay cambios sin guardar en este fichero. ¿Descartarlos?", "Descartar", true));
  F.m = openModal({
    title: path.split("/").pop().replace(/\.md$/, ""), icon: "file", size: "full", label: "Fichero del espejo",
    beforeClose: () => F.confirmDiscard(),
    onClose: () => { S.fm = null; clearHash(); renderTree(); },
  });
  F.m.el.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); if (F.mode === "edit") saveFile(); }
    else if (e.key.toLowerCase() === "e" && F.mode === "view" && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && !e.ctrlKey && !e.metaKey) { e.preventDefault(); F.setMode("edit"); }
  });
  F.fullText = () => {
    if (F.mode !== "edit") return F.file.text;
    if (F.rich) return F.blocks ? F.blocks.text() : F.file.text;
    if (F.section < 0) return textarea.value;
    const lines = F.file.text.split("\n");
    const { start, end } = sectionRange(lines, F.sections, F.section);
    return [...lines.slice(0, start), ...textarea.value.split("\n"), ...lines.slice(end)].join("\n");
  };
  F.showSection = (idx) => {
    F.file.text = F.fullText();
    F.sections = computeSections(F.file.text);
    F.section = idx < F.sections.length ? idx : -1;
    if (F.section < 0) textarea.value = F.file.text;
    else { const lines = F.file.text.split("\n"); const { start, end } = sectionRange(lines, F.sections, F.section); textarea.value = lines.slice(start, end).join("\n"); }
    preview.innerHTML = mdToHtml(textarea.value, F.section < 0);
  };
  F.setMode = async (mode) => {
    if (mode === "view" && F.unsaved && !(await confirmBox("Cambios sin guardar", "¿Descartar los cambios y volver a la vista?", "Descartar", true))) return;
    if (mode === "view" && F.unsaved) { F.unsaved = false; F.file.text = F.saved; }
    F.mode = mode;
    F.render();
    if (mode === "edit" && !F.rich) setTimeout(() => textarea.focus(), 0);
  };
  /** Conmuta entre el editor por bloques y el Markdown crudo completo, conservando lo editado. */
  F.toggleRich = () => {
    const text = F.fullText();
    F.rich = !F.rich;
    store.set("richEdit", F.rich);
    F.file.text = text;
    F.section = -1;
    textarea.value = text;
    F.render();
    if (!F.rich) setTimeout(() => textarea.focus(), 0);
  };
  F.load = (file, mode = "view") => {
    F.file = file; F.path = file.path; F.saved = file.text; F.unsaved = false; F.section = -1; F.mode = mode;
    F.m.setTitle(fileTitle(file));
    setHash(`file/${encodeURIComponent(file.path)}`);
    F.render();
    renderTree();
  };
  textarea.addEventListener("input", () => {
    if (!F.unsaved) { F.unsaved = true; F.renderFlags(); }
    clearTimeout(F.pt);
    F.pt = setTimeout(() => { preview.innerHTML = mdToHtml(textarea.value, F.section < 0); }, 200);
  });
  const flagsEl = h("span", { class: "row" });
  F.renderFlags = () => flagsEl.replaceChildren(
    F.file.key ? h("span", { class: "chip mono accent" }, F.file.key) : null,
    F.file.dirty ? h("span", { class: "chip accent" }, h("span", { class: "dot dirty" }), "pendiente de subir") : null,
    F.file.conflict ? h("span", { class: "chip err" }, h("span", { class: "dot conflict" }), "conflicto") : null,
    F.unsaved ? h("span", { class: "chip warn" }, "sin guardar") : null);
  F.render = () => {
    const f = F.file;
    F.renderFlags();
    const common = [
      h("button", { class: "btn sm", title: "Bajar este issue desde Jira", onclick: async () => {
        if (!f.key) return toast("Este fichero no tiene clave de Jira", true);
        if (f.dirty && !(await confirmBox("Bajar", "El fichero tiene cambios locales: no se sobrescribirá; si cambió en Jira quedará en conflicto. ¿Continuar?"))) return;
        pull(f.key);
      } }, ico("download"), "Bajar"),
      h("button", { class: "btn sm", title: "Previsualizar la subida de este fichero", onclick: () => push([F.path]) }, ico("upload"), "Subir"),
      f.conflict ? h("button", { class: "btn sm warn", onclick: () => f.key && showDiff(f.key) }, ico("diff"), "Ver diff") : null,
      f.key ? h("button", { class: "btn sm ghost", title: "Abrir el detalle del issue", onclick: () => openIssue(f.key) }, ico("info"), "Issue") : null,
    ];
    const aiKey = f.key || mdKey(f.text);
    const banner = aiKey ? proposalBanner(F.ai(aiKey), aiKey, F.beforeDecide) : null;
    if (F.mode === "view") {
      F.m.setBody(
        h("div", { class: "file-bar" }, breadcrumb(F.path), flagsEl, ...common,
          F.path.includes("/") ? h("button", { class: "btn sm ghost", title: "Enfocar el árbol en la carpeta (épica) de este fichero", onclick: () => setTreeFocus(F.path.slice(0, F.path.lastIndexOf("/"))) }, ico("epic"), "Ir a su épica") : null,
          h("button", { class: "btn sm primary", title: "Editar (E)", onclick: () => F.setMode("edit") }, ico("edit"), "Editar")),
        banner,
        aiSplit([h("div", { class: "file-view" }, mdEl(f.text, true))], aiKey ? aiPromptBox(F.ai(aiKey), { key: aiKey }) : null));
      F.m.setFoot();
      return;
    }
    const mdBtn = h("button", { class: "btn sm ghost", "aria-pressed": String(!F.rich), title: F.rich ? "Ver y editar el Markdown crudo completo (usuarios avanzados)" : "Volver al editor por bloques", onclick: F.toggleRich }, ico(F.rich ? "file" : "list"), F.rich ? "Markdown" : "Editor por bloques");
    F.m.setFoot(
      h("button", { class: "btn", onclick: () => F.setMode("view") }, ico("eye"), "Ver"),
      h("button", { class: "btn primary", onclick: saveFile }, ico("save"), "Guardar"));
    if (F.rich) {
      if (F.blocks && F.unsaved) f.text = F.blocks.text();
      F.blocks?.destroy();
      F.blocks = blockEditor(F, f.text);
      F.m.setBody(
        h("div", { class: "file-bar" }, breadcrumb(F.path), flagsEl, mdBtn, ...F.blocks.tools, ...common),
        banner,
        aiSplit([F.blocks.el,
          h("div", { class: "hint" }, "Cada bloque se pliega o despliega en su cabecera · ", h("span", { class: "kbd" }, "Ctrl/⌘ B · I · K · E"), " formato · ", h("span", { class: "kbd" }, "Ctrl/⌘ S"), " guarda en local; después «Subir» previsualiza el envío a Jira · estado y sprint son de solo lectura")],
        aiKey ? aiPromptBox(F.ai(aiKey), { key: aiKey }) : null));
      return;
    }
    F.blocks?.destroy();
    F.blocks = null;
    const sel = h("select", { "aria-label": "Sección", onchange: (e) => F.showSection(Number(e.target.value)) });
    const pv = h("button", { class: "btn sm ghost", "aria-pressed": String(F.preview), title: "Mostrar u ocultar la vista previa", onclick: () => { F.preview = !F.preview; store.set("preview", F.preview); F.render(); } }, ico("eye"), F.preview ? "Ocultar vista previa" : "Vista previa");
    F.m.setBody(
      h("div", { class: "file-bar" }, breadcrumb(F.path), flagsEl, mdBtn, sel, pv, ...common),
      banner,
      aiSplit([h("div", { class: `file-edit${F.preview ? "" : " solo"}` }, textarea, F.preview ? preview : null),
        h("div", { class: "hint" }, "Secciones ", h("code", {}, "##"), " = campos de Jira · tareas ", h("code", {}, "### CLAVE · título [estado] @asignado"), " · nueva tarea: ", h("code", {}, "### NUEVA: título"), " · estado y sprint son de solo lectura · ", h("span", { class: "kbd" }, "Ctrl/⌘ S"), " guarda")],
      aiKey ? aiPromptBox(F.ai(aiKey), { key: aiKey }) : null));
    if (F.section < 0 && !F.unsaved) textarea.value = f.text;
    F.showSection(F.section);
    sel.replaceChildren(h("option", { value: -1 }, "Fichero completo"), ...F.sections.map((s, i) => h("option", { value: i, selected: i === F.section }, `${"#".repeat(s.level)} ${s.name}`)));
  };
  /** Adaptador para reutilizar el banner/prompt del modal de issue en el visor del .md. */
  F.ai = (key) => ({ key, m: F.m, refresh: async () => {
    const nf = await api("GET", `/api/file?path=${encodeURIComponent(F.path)}`).catch(() => null);
    if (nf && S.fm === F && !F.m.closed) F.load(nf, F.mode);
    loadTree();
  } });
  /** Antes de aprobar: si hay cambios sin guardar, guardarlos o descartarlos. */
  F.beforeDecide = async (action) => {
    if (action !== "approve" || !F.unsaved) return true;
    const c = await modal("Cambios sin guardar", "Aprobar la propuesta sobrescribe el fichero. ¿Qué hago con tus cambios sin guardar?",
      [{ label: "Cancelar", value: null }, { label: "Descartar", value: "discard", class: "danger" }, { label: "Guardar", value: "save", class: "primary" }], { icon: "alert" });
    if (c === "save") return Boolean(await saveFile());
    if (c === "discard") { F.unsaved = false; F.file.text = F.saved; return true; }
    return false;
  };
  F.load(f, F.mode);
}

async function saveFile() {
  const F = S.fm;
  if (!F) return;
  const text = F.fullText();
  const r = await run(() => api("PUT", `/api/file?path=${encodeURIComponent(F.path)}`, { text }), "Guardado en local (no se ha subido a Jira)");
  if (!r) return false;
  F.file.text = text;
  F.saved = text;
  F.file.dirty = r.dirty;
  F.file.conflict = r.conflict;
  F.unsaved = false;
  F.renderFlags();
  loadTree();
  return true;
}

async function reloadFile() {
  const F = S.fm;
  if (!F || F.m.closed || F.unsaved) return;
  const f = await api("GET", `/api/file?path=${encodeURIComponent(F.path)}`).catch(() => null);
  if (f) F.load(f, F.mode);
  else F.m.close(true);
}

// ── Espejo: editor por bloques (metadatos, título, secciones y subtareas plegables) ──
// El parseo/serialización del fichero y el editor enriquecido viven en md-editor.js (mirrorParse, createRichEditor…).

function promptLink(cur) {
  const inp = h("input", { type: "url", value: cur || "https://", style: "width:100%", autofocus: true, "aria-label": "URL" });
  return modal("Enlace", h("label", { class: "field" }, h("span", {}, "URL (déjalo vacío para quitar el enlace)"), inp),
    [{ label: "Cancelar", value: null }, { label: "Aplicar", value: "ok", class: "primary" }],
    { icon: "link", onOpen: (m, done) => inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); done("ok"); } }) })
    .then((v) => (v === "ok" ? inp.value : null));
}

let prioCache = null;
async function priorityOptions(key) {
  if (prioCache) return prioCache;
  if (!key) return [];
  const meta = await api("GET", `/api/issue/${key}/editmeta`).catch(() => null);
  prioCache = (meta?.editable?.priority?.allowed || []).map((v) => v.name);
  return prioCache;
}

function blockEditor(F, text) {
  const parts = mirrorParse(text);
  const editors = [];
  const foldKey = `fold:${F.path}`;
  const fold = store.get(foldKey, {});
  const changed = () => { if (!F.unsaved) { F.unsaved = true; F.renderFlags(); } };
  const serialize = () => {
    for (const { part, ed } of editors) if (ed.changed) mirrorSetBody(part, ed.getMarkdown(), parts.indexOf(part) === parts.length - 1);
    return mirrorText(parts);
  };
  const bodyOf = (owner) => parts.find((p) => p.kind === "body" && p.owner === owner);
  const all = [];
  const block = (id, defOpen, head, ...content) => {
    const d = h("details", { class: "blk", "data-id": id, open: (fold[id] ?? defOpen) || undefined },
      h("summary", {}, h("span", { class: "chev", "aria-hidden": "true" }, ico("chev-right", 14)), head),
      h("div", { class: "blk-body" }, ...content));
    d.addEventListener("toggle", () => { fold[id] = d.open; store.set(foldKey, fold); });
    all.push(d);
    return d;
  };
  const rich = (part, shift, placeholder) => {
    if (!part) return null;
    const md = mirrorBodyMd(part);
    if (part.raw.includes(MD_READONLY)) {
      return h("div", {}, h("p", { class: "muted", style: "font-size:12px;margin:0 0 6px" }, ico("alert", 13), " Contenido no representable en Markdown: es de solo lectura y no se sube (edítalo en Jira)."), mdEl(md.replace(/^<!--.*-->\s*/m, "")));
    }
    const ed = createRichEditor(md, { shift, onChange: changed, promptLink, placeholder });
    editors.push({ part, ed });
    return h("div", {}, ed.el, ed.rawBlocks ? h("p", { class: "muted", style: "font-size:11.5px;margin:6px 0 0" }, `${ed.rawBlocks} bloque${ed.rawBlocks > 1 ? "s" : ""} con formato que el editor no reproduce idéntico: se conserva${ed.rawBlocks > 1 ? "n" : ""} tal cual (edítalo${ed.rawBlocks > 1 ? "s" : ""} con «Markdown»).`) : null);
  };
  const field = (label, ...ctl) => h("label", { class: "blk-field" }, h("span", {}, label), ...ctl);
  const roChip = (label, v) => (v ? h("span", { class: "chip" }, h("span", { class: "muted" }, label), " ", h("b", {}, v)) : null);
  const out = h("div", { class: "blk-list" });

  // Metadatos del frontmatter
  const fm = parts.find((p) => p.kind === "fm");
  const fileKey = fm?.meta.key || parts.find((p) => p.kind === "title")?.key || "";
  if (fm) {
    const m = fm.meta;
    const set = (k, v) => { if (fm.meta[k] === v) return; mirrorSetMeta(fm, k, v); changed(); };
    const assignee = h("input", { type: "text", value: m.assignee || "", placeholder: "Sin asignar", "aria-label": "Asignado", oninput: (e) => set("assignee", e.target.value.trim()) });
    const prio = h("select", { "aria-label": "Prioridad", onchange: (e) => set("priority", e.target.value) }, h("option", { value: m.priority || "" }, m.priority || "—"));
    prio.addEventListener("focus", async () => {
      const opts = await priorityOptions(fileKey);
      if (!opts.length || prio.options.length > 1) return;
      const cur = fm.meta.priority || "";
      prio.replaceChildren(...[...new Set([cur, ...opts])].map((v) => h("option", { value: v, selected: v === cur || undefined }, v || "—")));
    }, { once: true });
    const labels = (m.labels || "").replace(/^\[|\]$/g, "");
    block("meta", true, h("span", { class: "blk-title" }, "Campos"),
      h("div", { class: "row wrap", style: "gap:6px;margin-bottom:10px" }, roChip("Clave", m.key), roChip("Tipo", m.type), roChip("Estado", m.status), roChip("Sprint", m.sprint), roChip("Padre", m.parent),
        h("span", { class: "muted", style: "font-size:11.5px" }, "solo lectura")),
      h("div", { class: "blk-grid" },
        field("Asignado", h("span", { class: "row", style: "gap:6px" }, assignee,
          h("button", { type: "button", class: "btn sm", title: "Buscar persona en Jira", onclick: async () => {
            const u = await pickUser();
            if (u === undefined) return;
            assignee.value = u ? `${u.displayName} (${u.accountId})` : "";
            set("assignee", assignee.value);
          } }, ico("user"), "Buscar"))),
        field("Prioridad", prio),
        field("Story points", h("input", { type: "number", min: "0", step: "0.5", value: m.storyPoints || "", "aria-label": "Story points", oninput: (e) => set("storyPoints", e.target.value.trim()) })),
        field("Etiquetas (separadas por comas)", h("input", { type: "text", value: labels, "aria-label": "Etiquetas", oninput: (e) => set("labels", `[${e.target.value.split(",").map((x) => x.trim()).filter(Boolean).join(", ")}]`) }))));
  }

  // Título
  const title = parts.find((p) => p.kind === "title");
  if (title) {
    block("title", true, h("span", { class: "blk-title" }, "Título"),
      h("div", { class: "row", style: "gap:8px" }, title.key ? h("span", { class: "chip mono accent" }, title.key) : null,
        h("input", { type: "text", class: "blk-summary", value: title.summary, "aria-label": "Título", oninput: (e) => {
          title.summary = e.target.value;
          title.raw = `# ${title.key ? `${title.key} · ` : ""}${e.target.value.replace(/\n/g, " ")}${title.raw.endsWith("\n") ? "\n" : ""}`;
          changed();
        } })));
  }

  // Secciones y subtareas
  for (const sec of parts.filter((p) => p.kind === "sec")) {
    if (!sec.tasks) { block(`sec:${sec.name}`, true, h("span", { class: "blk-title" }, sec.name), rich(bodyOf(sec), 2, `Sin ${sec.name.toLowerCase()}`)); continue; }
    const start = parts.indexOf(sec);
    let end = parts.findIndex((p, k) => k > start && p.kind === "sec");
    if (end < 0) end = parts.length;
    const tasks = parts.slice(start, end).filter((p) => p.kind === "task");
    const pre = bodyOf(sec);
    const list = h("div", { class: "blk-list nested" });
    tasks.forEach((t, n) => {
      const id = `task:${t.key || `nueva-${n}`}`;
      const head = h("span", { class: "blk-title" });
      const paint = () => head.replaceChildren(t.key ? h("span", { class: "chip mono" }, t.key) : h("span", { class: "chip accent" }, "Nueva"), " ", t.summary || h("i", { class: "muted" }, "sin título"),
        t.status ? h("span", { class: "chip", style: "margin-left:6px" }, t.status) : null, t.assignee ? h("span", { class: "muted", style: "margin-left:6px;font-size:12px" }, `@${t.assignee}`) : null);
      paint();
      const upd = (k, v) => { t[k] = v; t.raw = mirrorTaskHeading(t) + (t.raw.endsWith("\n") ? "\n" : ""); paint(); changed(); };
      const who = h("input", { type: "text", value: t.assignee, placeholder: "Sin asignar", "aria-label": "Asignado de la subtarea", oninput: (e) => upd("assignee", e.target.value.trim()) });
      list.append(block(id, false, head,
        h("div", { class: "blk-grid" },
          field("Resumen", h("input", { type: "text", value: t.summary, "aria-label": "Resumen de la subtarea", oninput: (e) => upd("summary", e.target.value.replace(/\n/g, " ")) })),
          field("Asignado (nombre)", h("span", { class: "row", style: "gap:6px" }, who, h("button", { type: "button", class: "btn sm", title: "Buscar persona en Jira", onclick: async () => {
            const u = await pickUser();
            if (u === undefined) return;
            who.value = u ? u.displayName : "";
            upd("assignee", who.value);
          } }, ico("user"), "Buscar"))),
          t.isNew ? h("span", { class: "row", style: "align-self:end" }, h("button", { type: "button", class: "btn sm ghost danger", onclick: () => {
            const cur = serialize();
            const p2 = mirrorParse(cur);
            mirrorRemove(p2, p2.filter((p) => p.kind === "task")[parts.filter((p) => p.kind === "task").indexOf(t)]);
            F.file.text = mirrorText(p2); changed(); F.blocks = null; F.render();
          } }, ico("trash"), "Quitar")) : field("Estado", h("span", { class: "chip" }, t.status || "—"))),
        rich(bodyOf(t), 3, "Descripción de la subtarea")));
    });
    const add = h("button", { type: "button", class: "btn sm", onclick: async () => {
      const name = h("input", { type: "text", autofocus: true, style: "width:100%", "aria-label": "Título de la subtarea" });
      const who = h("input", { type: "text", style: "width:100%", placeholder: "Opcional: nombre como en Jira", "aria-label": "Asignado" });
      const ok = await modal("Nueva subtarea", h("div", { class: "col", style: "gap:10px" }, h("label", { class: "field" }, h("span", {}, "Título"), name), h("label", { class: "field" }, h("span", {}, "Asignado"), who),
        h("p", { class: "muted", style: "font-size:12px;margin:0" }, "Se crea en Jira al subir el fichero (previsualización antes de enviar).")),
      [{ label: "Cancelar", value: false }, { label: "Añadir", value: true, class: "primary" }], { icon: "sub", onOpen: (m, done) => name.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); done(true); } }) });
      const summary = name.value.trim();
      if (!ok) return;
      if (!summary) return toast("La subtarea necesita un título", true);
      const p2 = mirrorParse(serialize());
      mirrorAddTask(p2, summary, who.value.trim());
      fold[`task:nueva-${p2.filter((p) => p.kind === "task").length - 1}`] = true;
      store.set(foldKey, fold);
      F.file.text = mirrorText(p2); changed(); F.blocks = null; F.render();
    } }, ico("plus"), "Añadir subtarea");
    const preMd = pre && mirrorBodyMd(pre);
    block(`sec:${sec.name}`, true, h("span", { class: "blk-title" }, sec.name, h("span", { class: "muted", style: "margin-left:6px;font-weight:400" }, `(${tasks.length})`)),
      preMd ? rich(pre, 2) : null, list, h("div", { class: "row", style: "margin-top:8px" }, add));
  }
  const raws = parts.filter((p) => p.kind === "raw" && p.raw.trim());
  if (raws.length) block("raw", false, h("span", { class: "blk-title" }, "Otro contenido (solo lectura)"), ...raws.map((p) => h("pre", { class: "md-raw" }, p.raw.trim())));
  out.append(...all.filter((d) => !d.parentElement));

  const setAll = (open) => { for (const d of all) { d.open = open; fold[d.dataset.id] = open; } store.set(foldKey, fold); };
  return {
    el: h("div", { class: "blk-scroll" }, out),
    tools: [
      h("button", { class: "btn sm ghost", title: "Desplegar todos los bloques", onclick: () => setAll(true) }, ico("chev-down"), "Expandir todo"),
      h("button", { class: "btn sm ghost", title: "Plegar todos los bloques", onclick: () => setAll(false) }, ico("chev-right"), "Plegar todo"),
    ],
    text: serialize,
    destroy: () => editors.forEach(({ ed }) => ed.destroy()),
  };
}

// ── Sincronización ────────────────────────────────────────────────────────────

async function pull(key) {
  if (!key) return pullProject();
  const r = await run(() => api("POST", "/api/pull", { key }));
  if (!r) return;
  toast(`Bajados: ${r.written.length} escritos, ${r.unchanged} sin cambios, ${r.skippedDirty.length} con cambios locales, ${r.conflicts.length} en conflicto`);
  if (S.view === "mirror") await loadTree();
  await reloadFile();
}

function planView(plan) {
  const short = (s) => (s.length > 400 ? s.slice(0, 397) + "…" : s);
  const box = h("div", {});
  if (!plan.ops.length) box.append(emptyState("check", "No hay cambios que subir", "Todos los ficheros coinciden con Jira."));
  for (const op of plan.ops) {
    const head = op.kind === "createIssue" ? `Crear ${op.type}${op.parent || op.parentRef ? ` hija de ${op.parent || op.parentRef}` : ""}: «${op.summary}»`
      : op.kind === "create" ? `Crear subtarea en ${op.fileKey}: «${op.summary}»` : `${op.key}`;
    const el = h("div", { class: "plan-op" + (op.conflict ? " conflict" : "") },
      h("div", { class: "row" }, h("strong", {}, head), op.conflict ? h("span", { class: "chip err" }, "conflicto: no se subirá") : null),
      h("div", { class: "muted mono", style: "font-size:11.5px;margin-top:4px" }, op.file),
      op.changes.map((c) => h("div", { class: "chg" }, h("b", {}, c.label), ": ", h("span", { class: "muted" }, short(c.from || "∅")), " → ", short(c.to || "∅"))));
    if (op.conflict) el.append(h("button", { class: "btn sm warn", onclick: () => showDiff(op.key || op.fileKey) }, ico("diff"), "Ver diff y resolver"));
    box.append(el);
  }
  if (plan.warnings.length) box.append(h("div", { class: "warnings" }, h("b", {}, "Avisos"), h("ul", {}, plan.warnings.map((w) => h("li", {}, w)))));
  return box;
}

const EPIC_TYPE_RE = /^(epic|épica|epica)$/i;
const ISSUE_KEY_RE = /^[A-Za-z][A-Za-z0-9_]*-\d+$/;

/** Borradores de tipo Épica sin padre del plan: pregunta si van dentro de otra épica. true = seguir, false = cancelar. */
async function askEpicParents(plan) {
  const epics = plan.ops.filter((o) => o.kind === "createIssue" && EPIC_TYPE_RE.test(o.type || "") && !o.parent && !o.parentRef);
  if (!epics.length) return { changed: false };
  const rows = epics.map((op, i) => {
    const input = h("input", { class: "input mono", placeholder: "Clave de la épica (p.ej. PROJ-123)", disabled: true, style: "width:220px" });
    const err = h("div", { class: "muted", style: "color:var(--err,#c00);font-size:12px" });
    const no = h("input", { type: "radio", name: `ep-${i}`, value: "no", checked: true, onchange: () => { input.disabled = true; } });
    const yes = h("input", { type: "radio", name: `ep-${i}`, value: "yes", onchange: () => { input.disabled = false; input.focus(); } });
    const el = h("div", { class: "plan-op" },
      h("strong", {}, `Épica «${op.summary}»`),
      h("div", { class: "muted mono", style: "font-size:11.5px;margin-top:4px" }, op.file),
      h("label", { class: "row", style: "margin-top:6px" }, no, "No, sin épica padre"),
      h("label", { class: "row" }, yes, "Sí, dentro de la épica:", input),
      err);
    return { op, el, input, yes, err };
  });
  const intro = h("p", { style: "margin:0 0 8px" }, "Vas a subir épicas borrador sin padre. ¿Alguna debe ir dentro de otra épica existente en Jira? (campo Padre; si Jira no admite esa jerarquía, la épica no se crea y verás su error).");
  for (;;) {
    const ok = await modal("Épica padre", h("div", {}, intro, ...rows.map((r) => r.el)),
      [{ label: "Cancelar", value: false }, { label: "Continuar", value: true, class: "primary" }], { icon: "upload", size: "wide" });
    if (!ok) return null;
    let failed = false;
    let changed = false;
    for (const r of rows) {
      r.err.textContent = "";
      if (!r.yes.checked || r.done) continue;
      const key = r.input.value.trim().toUpperCase();
      if (!ISSUE_KEY_RE.test(key)) { r.err.textContent = "Clave no válida (formato PROYECTO-123)"; failed = true; continue; }
      try {
        const res = await api("POST", "/api/draft/parent", { path: r.op.file, parent: key });
        r.done = true;
        changed = true;
        if (res.warning) toast(res.warning);
      } catch (e) {
        r.err.textContent = e.message || String(e);
        failed = true;
      }
    }
    if (!failed) return { changed };
    if (changed) return { changed, retry: true };
  }
}

async function push(paths) {
  if (S.fm?.unsaved && !(await saveFile())) return;
  const preview = () => run(() => api("POST", "/api/push/preview", paths ? { paths } : { project: S.project }));
  let plan = await preview();
  if (!plan) return;
  for (;;) {
    const ask = await askEpicParents(plan);
    if (ask === null) return;
    if (!ask.changed) break;
    plan = await preview();
    if (!plan) return;
    if (!ask.retry) break;
  }
  if (S.view === "mirror") loadTree();
  const applicable = plan.ops.filter((o) => !o.conflict).length;
  const buttons = [{ label: "Cancelar", value: false }];
  if (applicable) buttons.push({ label: `Subir ${applicable} cambio(s) a Jira`, value: true, class: "primary" });
  const ok = await modal("Previsualización de la subida", planView(plan), buttons, { icon: "upload", size: "wide" });
  if (!ok) return;
  const r = await run(() => api("POST", "/api/push/apply", { planId: plan.planId }));
  if (!r) return;
  const lines = [
    `Actualizados: ${r.applied.map((a) => a.key).join(", ") || "—"}`,
    `Creadas: ${r.created.map((c) => c.key).join(", ") || "—"}`,
    ...r.skipped.map((s) => `Omitido ${s.key}: ${s.reason}`),
    ...r.errors.map((e) => `Error ${e.key}: ${e.error}`),
  ];
  await modal("Resultado de la subida", h("ul", {}, lines.map((l) => h("li", {}, l))), [{ label: "Cerrar", value: true, class: "primary" }], { icon: r.errors.length ? "alert" : "check" });
  if (S.view === "mirror") await loadTree();
  await reloadFile();
}

async function showDiff(key) {
  const d = await run(() => api("GET", `/api/diff?key=${encodeURIComponent(key)}`));
  if (!d) return;
  const choice = await modal(`Conflicto en ${d.key}`, h("div", { class: "stack" },
    h("p", { style: "margin:0" }, "El issue cambió en Jira desde la última bajada. Elige qué hacer:"),
    diffView(d.local, d.remote)), [
    { label: "Cancelar", value: null },
    { label: "Editar a mano", value: "edit" },
    { label: "Tomar Jira (sobrescribe el fichero)", value: "remote", class: "danger" },
    { label: "Mantener local", value: "local", class: "primary" },
  ], { icon: "diff", size: "wide" });
  if (!choice) return;
  if (choice === "edit") {
    await openFile(d.path, { edit: true });
    toast("Edita el fichero, guarda y elige «Mantener local» en el diff para poder subirlo");
    return;
  }
  if (choice === "remote" && !(await confirmBox("Tomar Jira", "Se perderán los cambios locales de este fichero. ¿Continuar?", "Sobrescribir", true))) return;
  await run(() => api("POST", "/api/resolve", { key: d.key, choice }), choice === "local" ? "Se mantiene la versión local: ya puedes subirla" : "Fichero actualizado desde Jira");
  if (S.view === "mirror") await loadTree();
  if (S.fm && !S.fm.m.closed) { S.fm.unsaved = false; await reloadFile(); } else await openFile(d.path);
}

// ── Backlog (tabla moderna con agrupación) ────────────────────────────────────

async function loadBacklog() {
  const body = $("#backlog-body");
  if (!S.project) {
    body.replaceChildren(h("tr", {}, h("td", { colspan: 9 }, emptyState("folder", "Elige un proyecto", "Selecciona un proyecto de Jira arriba.", h("button", { class: "btn primary", onclick: pickProject }, "Elegir proyecto")))));
    return;
  }
  body.replaceChildren(...Array.from({ length: 8 }, () => h("tr", {}, h("td", { colspan: 9 }, h("div", { class: "skeleton", style: "height:16px" })))));
  const fd = new FormData($("#filters"));
  const params = new URLSearchParams({ project: S.project });
  for (const [k, v] of fd) if (v) params.set(k, v);
  const r = await run(() => api("GET", `/api/backlog?${params}`));
  if (!r) { body.replaceChildren(h("tr", {}, h("td", { colspan: 9 }, emptyState("alert", "No se pudo cargar el backlog", "Revisa la sesión o los filtros.")))); return; }
  S.backlog = r.issues;
  S.lastJql = r.jql;
  // Personas: usuarios asignables del proyecto (Jira, con caché) + las presentes en los resultados
  for (const f of ["reporter", "assignee"]) fillPeopleFor($(`#filters [name=${f}]`), peopleOf(r.issues, f));
  renderBacklog();
}

function groupOf(i) {
  if (S.group === "sprint") return i.sprint || "Backlog (sin sprint)";
  if (S.group === "epic") return i.isEpic ? `${i.key} · ${i.summary}` : i.parent?.isEpic ? `${i.parent.key} · ${i.parent.summary}` : "Sin épica";
  if (S.group === "status") return i.status || "—";
  return "";
}

function renderBacklog() {
  const body = $("#backlog-body");
  const issues = S.backlog;
  $("#backlog-count").textContent = issues.length ? `${issues.length} issue(s)` : "";
  if (!issues.length) { body.replaceChildren(h("tr", {}, h("td", { colspan: 9 }, emptyState("search", "Sin resultados", "Ningún issue coincide con los filtros.")))); return; }
  const row = (i) => {
    const tr = h("tr", { class: "it" + (S.im?.key === i.key ? " sel" : ""), tabindex: "0", draggable: "true", "data-key": i.key, onclick: () => openIssue(i.key),
      onkeydown: (e) => { if (e.key === "Enter") { e.preventDefault(); openIssue(i.key); } },
      ondragstart: (e) => e.dataTransfer.setData("text/x-jira-key", i.key) },
      h("td", { onclick: (e) => e.stopPropagation() }, selBox(i.key)),
      h("td", {}, h("span", { class: "drag", title: "Arrastra para reordenar" }, "⋮⋮")),
      h("td", { class: "k" }, h("span", { class: "cell" }, typeBadge(i), i.key, aiBadge(i.key))),
      h("td", { class: "t" }, i.summary),
      h("td", {}, statusChip(i.status, i.statusCategory)),
      h("td", { class: "hide-sm" }, h("span", { class: "cell" }, avatar(i.assignee?.name), h("span", { class: "dim" }, i.assignee?.name || "—"))),
      h("td", { class: "hide-sm" }, prioBadge(i.priority)),
      h("td", {}, spBadge(i.storyPoints)),
      h("td", { class: "hide-sm k" }, i.parent?.key || ""));
    tr.addEventListener("dragover", (e) => { e.preventDefault(); tr.classList.add("over"); });
    tr.addEventListener("dragleave", () => tr.classList.remove("over"));
    tr.addEventListener("drop", async (e) => {
      e.preventDefault();
      tr.classList.remove("over");
      const key = e.dataTransfer.getData("text/x-jira-key");
      if (!key || key === i.key) return;
      if (!(await confirmBox("Reordenar backlog", `Colocar ${key} justo antes de ${i.key} (rank en Jira)`, "Reordenar"))) return;
      if (await run(() => api("POST", "/api/rank", { keys: [key], before: i.key }), `${key} reordenada`)) loadBacklog();
    });
    return tr;
  };
  updateSelection();
  if (!S.group) { body.replaceChildren(...issues.map(row)); return; }
  const groups = new Map();
  for (const i of issues) { const g = groupOf(i); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(i); }
  S.collapsed = S.collapsed || new Set();
  const out = [];
  for (const [g, list] of groups) {
    const closed = S.collapsed.has(g);
    const sp = list.reduce((a, i) => a + (Number(i.storyPoints) || 0), 0);
    out.push(h("tr", { class: "grp", onclick: () => { closed ? S.collapsed.delete(g) : S.collapsed.add(g); renderBacklog(); } },
      h("td", { colspan: 9 }, h("span", { class: "cell" }, h("span", { class: `tw${closed ? "" : " open"}`, style: "display:inline-flex" }, ico(closed ? "chev-right" : "chev-down", 13)), g,
        h("span", { class: "chip" }, `${list.length}`), sp ? h("span", { class: "chip" }, `${sp} SP`) : null))));
    if (!closed) out.push(...list.map(row));
  }
  body.replaceChildren(...out);
}

// ── Cambios documentales con IA (2.6.0): prompt, selección múltiple, propuestas e insignias ──────────────

/** Pide al dashboard (fuera del iframe) que navegue a Ejecuciones del cambio. Solo hashes #/runs|changes|specs. */
function viewRun(hash) {
  if (window.parent && window.parent !== window) window.parent.postMessage({ type: "atalaya:navigate", hash }, "*");
  else toast("Abre esta pantalla desde la app Atalaya para ver el cambio", true);
}
const runBtn = (change, label = "Ver cambio") => h("button", { class: "btn sm", onclick: () => viewRun(`#/runs/chg:${change}`) }, ico("eye"), label);

// ── IA: helpers puros (sin DOM; los prueba test/web-ai-helpers.test.mjs) ─────
// <ai-helpers>
const KEY_RE = /^[A-Za-z][A-Za-z0-9_]*-\d+$/;
/** Claves únicas, en orden, descartando vacías. */
function uniqKeys(keys) { return [...new Set((keys || []).filter((k) => typeof k === "string" && KEY_RE.test(k)))]; }
/** Clave de Jira de un .md: front-matter `key:`, cabecera `# KEY · …` o primera `### KEY`. */
function mdKey(text) {
  const t = String(text || "");
  const fm = /^---\n([\s\S]*?)\n---/.exec(t);
  const k = fm && /^key:\s*["']?([A-Za-z][A-Za-z0-9_]*-\d+)["']?\s*$/m.exec(fm[1]);
  if (k) return k[1];
  const hx = /^#{1,3}\s+([A-Za-z][A-Za-z0-9_]*-\d+)\b/m.exec(fm ? t.slice(fm[0].length) : t);
  return hx ? hx[1] : null;
}
/** Todas las claves de un subárbol del espejo (el propio nodo incluido). */
function subtreeKeys(node) {
  const out = [];
  const walk = (n) => { if (n.key && n.name !== "_sin-epica") out.push(n.key); (n.children || []).forEach(walk); };
  walk(node);
  return uniqKeys(out);
}
/** Selección de una épica: sola (solo su clave) o con todas sus hijas. */
function expandEpic(node, withChildren) { return withChildren ? subtreeKeys(node) : uniqKeys([node.key]); }
/** Poda el árbol dejando ficheros cuya clave cumple `pred` y las carpetas que conserven algo. */
function pruneTree(nodes, pred) {
  const out = [];
  for (const n of nodes || []) {
    if (n.type === "dir") { const c = pruneTree(n.children, pred); if (c.length) out.push({ ...n, children: c }); }
    else if (n.key && pred(n.key)) out.push(n);
  }
  return out;
}
/** Valor de persona normalizado de un issue/nodo: {id,name} o null. Admite {name,accountId} o campos planos del árbol. */
function personOf(item, field) {
  const v = item && item[field];
  if (v && typeof v === "object") return v.name || v.accountId ? { id: v.accountId || v.name, name: v.name || v.accountId } : null;
  if (typeof v === "string" && v) return { id: item[`${field}Id`] || v, name: v };
  return null;
}
/** Personas presentes (únicas, ordenadas por nombre) en una lista de issues o nodos (recorre children). */
function peopleOf(items, field) {
  const m = new Map();
  const walk = (list) => { for (const i of list || []) { const p = personOf(i, field); if (p) m.set(p.id, p.name); walk(i.children); } };
  walk(items);
  return [...m].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "es"));
}
/** Filtro de persona: "" = todos; "none" = sin valor; otro = id/nombre. */
function matchPerson(item, field, value) {
  if (!value) return true;
  const p = personOf(item, field);
  if (value === "none") return !p;
  return Boolean(p) && (p.id === value || p.name === value);
}
/** Une listas de personas por id (la primera manda en el nombre), ordenadas por nombre. */
function mergePeople(...lists) {
  const m = new Map();
  for (const l of lists) for (const p of l || []) if (p && p.id && !m.has(p.id)) m.set(p.id, p.name || p.id);
  return [...m].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "es"));
}
/** Pertenencia a tablero de un nodo: sin tablero elegido → sí; sin dato (`boards` ausente) → no. */
function matchBoard(node, board) {
  if (!board) return true;
  return Array.isArray(node.boards) && node.boards.map(String).includes(String(board));
}
/** Tipo de issue normalizado (sin acentos ni mayúsculas). */
function normType(s) { return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase(); }
/** Tipos de issue de unas claves según el árbol del Espejo ({clave: tipo}). */
function typesByKey(nodes, keys) {
  const want = new Set(keys || []);
  const out = {};
  const walk = (list) => { for (const n of list || []) { if (n.key && want.has(n.key) && n.issueType && !out[n.key]) out[n.key] = n.issueType; walk(n.children); } };
  walk(nodes);
  return out;
}
/** Tipo de origen de una regla (Epic|Story|Task) desde el nombre de tipo de Jira en inglés o español; "" si no aplica. */
function sourceKind(t) {
  const n = normType(t);
  if (n === "epic" || n === "epica") return "Epic";
  if (["story", "historia", "hu", "user story", "historia de usuario"].includes(n)) return "Story";
  if (n === "task" || n === "tarea") return "Task";
  return "";
}
/** Tipo de la selección: "epic" | "story" | "task" | "mixed" (tipos distintos) | "unknown" (vacía o sin reglas posibles). */
function selectionKind(types) {
  const list = (types || []).map((t) => sourceKind(t) || `?${normType(t)}`);
  const set = new Set(list);
  if (!set.size) return "unknown";
  if (set.size > 1) return "mixed";
  const k = list[0];
  return k.startsWith("?") ? "unknown" : k.toLowerCase();
}
/** Reglas válidas cuyo tipo de origen es el de la selección ("epic"|"story"|"task"). */
function rulesForKind(rules, kind) {
  const from = { epic: "Epic", story: "Story", task: "Task" }[kind];
  return from ? (rules || []).filter((r) => r.valid !== false && r.from === from) : [];
}
/** Reglas agrupadas por tipo de origen, en orden Épica/Historia/Tarea y las inválidas al final: [{from, rules}]. */
function groupRules(rules) {
  const groups = ["Epic", "Story", "Task", ""].map((from) => ({ from, rules: [] }));
  for (const r of rules || []) (groups.find((g) => r.valid !== false && g.from === r.from) || groups[3]).rules.push(r);
  for (const g of groups) g.rules.sort((a, b) => String(a.name || a.id).localeCompare(String(b.name || b.id), "es"));
  return groups.filter((g) => g.rules.length);
}
/** «Campo: valor» por línea ↔ {campo: valor} (campos fijos de una regla). */
function parseFieldLines(text) {
  const out = {};
  for (const line of String(text || "").split("\n")) {
    const i = line.indexOf(":");
    if (i <= 0) continue;
    const k = line.slice(0, i).trim();
    if (k) out[k] = line.slice(i + 1).trim();
  }
  return out;
}
function fieldLines(fields) { return Object.entries(fields || {}).map(([k, v]) => `${k}: ${v}`).join("\n"); }
/** Id libre para duplicar una regla: <id>-copia, <id>-copia-2… */
function copyId(id, ids) {
  const base = `${String(id || "regla").replace(/-copia(-\d+)?$/, "")}-copia`;
  const taken = new Set(ids || []);
  for (let n = 1; ; n++) { const c = n > 1 ? `${base}-${n}` : base; if (!taken.has(c)) return c; }
}
/** Valor del alternador de tablero «PROY:id» → {project, board} (o null). */
function parseViewBoard(v) {
  const m = /^([A-Za-z][A-Za-z0-9_]*):(\d+)$/.exec(String(v || ""));
  return m ? { project: m[1].toUpperCase(), board: m[2] } : null;
}
/** Valor de «Ver tablero» que corresponde a un «Tablero a bajar»: "" (todo el proyecto), "P:id" si ya está bajado, o null si no. */
function mirrorViewFor(project, board, viewOptions) {
  if (!board) return "";
  const v = `${project}:${board}`;
  return (viewOptions || []).includes(v) ? v : null;
}
/** Filtro de árbol por predicado de fichero (los nodos con clave cuentan; una carpeta queda si ella o algo dentro cumple). */
function filterTree(nodes, pred) {
  const out = [];
  for (const n of nodes || []) {
    if (n.type === "dir") {
      const c = filterTree(n.children, pred);
      if (c.length) out.push({ ...n, children: c });
    } else if (pred(n)) out.push(n);
  }
  return out;
}

/** Claves origen de los borradores del árbol → título (si la issue está en el espejo). */
function draftOriginsOf(tree) {
  const titles = new Map(), origins = new Set();
  const walk = (l) => { for (const n of l || []) { if (n.key && n.title && !titles.has(n.key)) titles.set(n.key, n.title); if (n.draft) for (const o of n.origins || []) origins.add(o); walk(n.children); } };
  walk(tree);
  return [...origins].sort((a, b) => a.localeCompare(b, "es", { numeric: true })).map((k) => ({ key: k, title: titles.get(k) || "" }));
}
/** Filtro «Origen»: sin valor todo pasa; con valor solo los borradores con ese origen. */
function matchOrigin(n, fo) { return !fo || Boolean(n.draft && (n.origins || []).includes(fo)); }
/** Búsqueda de texto también por las claves origen de un borrador. */
function originText(n, q) { return Boolean(q && n.draft && (n.origins || []).some((o) => o.toLowerCase().includes(q))); }
/** Id libre derivado de un nombre (como slugRuleId del servidor): «Épicas web» → epicas-web, epicas-web-2… */
function ruleIdFromName(name, ids) {
  const base = String(name || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "") || "regla";
  const taken = new Set(ids || []);
  for (let n = 1; ; n++) { const c = n > 1 ? `${base}-${n}` : base; if (!taken.has(c)) return c; }
}
/** Texto de estado/versión de una regla: «v3 · Publicada», «v1 · Borrador», «v3 · Borrador local (publicada v3)». */
function ruleStateLabel(r) {
  const v = `v${(r && r.version) || 1}`;
  if (!r || r.status !== "draft") return `${v} · Publicada`;
  return r.publishedVersion ? `${v} · Borrador local (publicada v${r.publishedVersion})` : `${v} · Borrador`;
}
/** Aviso si el Atalaya del equipo tiene una versión más nueva de la regla ("" si no). */
function ruleTeamWarning(r) {
  if (!r || !r.teamVersion) return "";
  const local = r.publishedVersion || (r.status === "draft" ? 0 : r.version || 1);
  return r.teamVersion > local ? `El equipo tiene la versión v${r.teamVersion} de esta regla (tú tienes ${local ? `v${local}` : "solo un borrador"}): sincroniza Atalaya para usar la última.` : "";
}
// </ai-helpers>

async function loadProposals() {
  try { S.proposals = await api("GET", "/api/proposals"); } catch { S.proposals = {}; }
}
/** Insignia «IA» si la issue tiene una propuesta pendiente. */
const aiBadge = (key) => (S.proposals[key] ? h("span", { class: "chip ai", title: `Propuesta de la IA pendiente (${S.proposals[key]})` }, ico("ai", 10), "IA") : null);

function selBox(key) {
  return h("input", { type: "checkbox", class: "sel-box", "aria-label": `Seleccionar ${key}`, checked: S.sel.has(key) || undefined,
    onclick: (e) => e.stopPropagation(),
    onchange: (e) => { e.target.checked ? S.sel.add(key) : S.sel.delete(key); updateSelection(); } });
}
const visibleKeys = () => (S.view === "board" ? $$("#columns .card").map((c) => c.dataset.key) : $$("#backlog-body tr.it").map((t) => t.dataset.key));
function updateSelection() {
  const n = S.sel.size;
  for (const el of $$(".sel-count")) el.textContent = n ? `${n} seleccionada${n > 1 ? "s" : ""}` : "";
  for (const b of $$(".ai-bulk")) { b.classList.toggle("hidden", !n); b.lastChild.textContent = ` Cambio con IA (${n})`; }
  const all = $("#sel-all");
  if (all) { const vis = S.backlog.map((i) => i.key); all.checked = vis.length > 0 && vis.every((k) => S.sel.has(k)); all.indeterminate = !all.checked && vis.some((k) => S.sel.has(k)); }
}
function toggleAllVisible(on) {
  for (const k of S.view === "board" ? visibleKeys() : S.backlog.map((i) => i.key)) on ? S.sel.add(k) : S.sel.delete(k);
  if (S.view === "board") renderBoard(); else renderBacklog();
}

/** Atalaya no puede abrir Claude: enseña la petición para pegarla allí. */
function mostrarPeticion(r) {
  if (!r || !r.prompt) return r;
  const ta = h("textarea", { class: "ai-prompt", rows: 9, readonly: true, "aria-label": "Petición para Claude" });
  ta.value = r.prompt;
  const copiar = h("button", { class: "btn sm primary", onclick: async () => {
    try { await navigator.clipboard.writeText(r.prompt); } catch { ta.select(); document.execCommand("copy"); }
    toast("Petición copiada: pégala en Claude Desktop");
  } }, "Copiar petición");
  modal(`Pega esta petición en Claude (cambio ${r.change})`, h("div", { class: "stack" }, ta), [copiar]);
  return r;
}

/** Lanza un cambio documental sobre `keys`. Devuelve {change, sessionID, runsHash} o undefined. */
async function askAi(keys, prompt) {
  if (!prompt.trim()) { toast("Escribe qué quieres que haga la IA", true); return undefined; }
  return mostrarPeticion(await run(() => api("POST", "/api/ai-change", { keys, prompt }), (r) => `Cambio ${r.change} creado`));
}

/** Dos columnas: contenido a la izquierda y panel «Pedir cambio a la IA» fijo a la derecha. */
function aiSplit(main, aside) {
  if (!aside) return h("div", { class: "ai-split solo" }, h("div", { class: "ai-main" }, ...main));
  return h("div", { class: "ai-split" }, h("div", { class: "ai-main" }, ...main), h("aside", { class: "ai-side", "aria-label": "Pedir cambio a la IA" }, aside));
}

function aiPromptBox(I, d) {
  const ta = h("textarea", { class: "ai-prompt", rows: 8, placeholder: "Pide un cambio a la IA sobre esta issue…", "aria-label": "Petición a la IA" });
  const status = h("div", { class: "stack" });
  const send = async () => {
    btn.disabled = true;
    const r = await askAi([d.key], ta.value);
    btn.disabled = false;
    if (!r) return;
    ta.value = "";
    status.replaceChildren(h("div", { class: "row" }, h("span", { class: "chip accent" }, h("span", { class: "dot run" }), "Pendiente de Claude"), runBtn(r.change)));
    loadProposals();
  };
  ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } });
  const btn = h("button", { class: "btn sm primary", onclick: send, title: "Ctrl/⌘+Enter" }, ico("ai"), "Pedir cambio");
  return h("div", { class: "sec ai-box", style: "margin-top:6px" }, h("h3", {}, ico("ai", 12), "Pedir cambio a la IA"), ta, h("div", { class: "row", style: "justify-content:flex-end" }, btn), status);
}

/** Aprueba/rechaza una propuesta; ante conflicto (409) pide confirmación y reintenta con force. */
async function decideProposal(change, key, action) {
  const url = `/api/issue/${encodeURIComponent(key)}/proposal/${action}`;
  try {
    const r = await api("POST", url, { change });
    toast(action === "approve" ? `${key}: propuesta aprobada (en el espejo)` : `${key}: propuesta rechazada`);
    afterDecision(r);
    return r;
  } catch (e) {
    if (e.code !== "CONFLICT") { toast(e.message, true); return undefined; }
    if (!(await confirmBox("Conflicto", `El .md de ${key} cambió en el espejo después de generar la propuesta. ¿Sobrescribirlo con la propuesta de la IA?`, "Sobrescribir", true))) return undefined;
    const r = await run(() => api("POST", url, { change, force: true }), `${key}: propuesta aprobada`);
    if (r) afterDecision(r);
    return r;
  }
}
function afterDecision(r) {
  if (r?.state === "delivered") toast(r.noChanges ? "Cambio cerrado sin cambios" : `Cambio entregado (los cambios del Espejo llegan a Jira cuando los subes con «Subir cambios»)${r.warning ? ` · ${r.warning}` : ""}`);
  loadProposals().then(() => { if (S.view === "backlog") renderBacklog(); else if (S.view === "board") renderBoard(); else renderTree(); });
}

/** Banner «Propuesta de la IA» con diff y acciones; se rellena de forma asíncrona. */
function proposalBanner(I, key, beforeDecide) {
  const box = h("div", { class: "proposal hidden" });
  api("GET", `/api/issue/${encodeURIComponent(key)}/proposal`).then((r) => {
    if (I.key !== key || I.m.closed) return;
    const p = r.proposal;
    const struct = (p.structure || []).filter((x) => x.op === "create");
    box.classList.remove("hidden");
    box.replaceChildren(
      h("div", { class: "row" }, h("b", {}, ico("ai", 13), " Propuesta de la IA"), h("span", { class: "chip mono" }, r.change), h("span", { class: "grow" }),
        runBtn(r.change),
        h("button", { class: "btn sm", onclick: async () => { if (beforeDecide && !(await beforeDecide("reject"))) return; if (await decideProposal(r.change, key, "reject")) I.refresh(); } }, ico("x"), "Rechazar"),
        h("button", { class: "btn sm primary", onclick: async () => { if (beforeDecide && !(await beforeDecide("approve"))) return; if (await decideProposal(r.change, key, "approve")) I.refresh(); } }, ico("check"), "Aprobar")),
      p.summary ? h("p", { style: "margin:6px 0" }, p.summary) : null,
      struct.length ? h("div", { class: "list" }, struct.map((x) => h("div", { class: "li" }, h("span", { class: "chip ok" }, "+ nueva"), x.type ? h("span", { class: "dim" }, x.type) : null, h("span", { class: "grow" }, x.summary || "")))) : null,
      diffView(r.current || "", p.proposed || "", ["actual", "propuesta"]));
  }).catch(() => undefined);
  return box;
}

/** Modal del cambio masivo: prompt + claves (quitables) → un solo cambio documental. */
async function bulkAi(list, onLaunched) {
  const keys = uniqKeys(list);
  if (!keys.length) return;
  const chips = h("div", { class: "row", style: "flex-wrap:wrap" });
  const drawChips = () => chips.replaceChildren(...keys.map((k) => h("span", { class: "chip mono" }, k, h("button", { class: "x", "aria-label": `Quitar ${k}`, onclick: () => { keys.splice(keys.indexOf(k), 1); drawChips(); } }, ico("x", 10)))));
  drawChips();
  const ta = h("textarea", { class: "ai-prompt", rows: 10, placeholder: "Qué quieres que haga la IA con estas issues…", "aria-label": "Petición a la IA", autofocus: true });
  const m = openModal({ title: "Cambio con IA", icon: "ai", body: [h("div", { class: "stack" }, h("p", { class: "muted", style: "margin:0" }, "Se crea un único cambio documental y una ejecución. Podrás aprobar o rechazar cada propuesta."), chips, ta)] });
  const go = async () => {
    if (!keys.length) return toast("No queda ninguna issue", true);
    const r = await askAi(keys, ta.value);
    if (!r) return;
    if (onLaunched) onLaunched(r);
    m.close(true);
    showAiChange(r.change);
  };
  ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); go(); } });
  m.setFoot(h("button", { class: "btn", onclick: () => m.close() }, "Cancelar"), h("button", { class: "btn primary", onclick: go }, ico("ai"), "Ejecutar"));
}

const KIND_LABEL = { Epic: "Épica", Story: "Historia", Task: "Tarea" };
const GEN_LABEL = { ia: "IA (agente de Jira)", "analisis-tecnico": "Análisis técnico (agentes de los proyectos)" };

/** «Generar con Atalaya»: reglas del tipo de la selección, tablero destino (combo) y, en análisis técnico, los proyectos. */
async function generateWithAtalaya(list, onLaunched) {
  const keys = uniqKeys(list);
  if (!keys.length) return;
  const [rr, np] = await Promise.all([run(() => api("GET", "/api/rules")), api("GET", "/api/atalaya/projects").catch(() => ({ mode: "code", projects: [] }))]);
  if (!rr) return;
  const byKey = typesByKey(S.tree, keys);
  const kind = selectionKind(keys.map((k) => byKey[k] || ""));
  const rules = rulesForKind(rr.rules, kind);
  const functional = np.mode === "functional";
  const chips = h("div", { class: "row", style: "flex-wrap:wrap" }, keys.map((k) => h("span", { class: "chip mono" }, k, byKey[k] ? h("span", { class: "dim" }, ` ${byKey[k]}`) : null)));
  const ruleSel = h("select", { "aria-label": "Regla", id: "gen-rule" }, rules.map((r) => h("option", { value: r.id }, `${r.name} · v${r.version || 1}${r.status === "draft" ? " (borrador local)" : ""} (${r.output}, ${r.generator === "analisis-tecnico" ? "análisis técnico" : "IA"})`)));
  const ruleWarn = h("div", { id: "gen-rule-warn" });
  const board = h("select", { "aria-label": "Tablero destino", id: "gen-board" });
  const projBox = h("div", { class: "stack" });
  const info = h("p", { class: "muted", style: "margin:0" });
  const notice = h("div");
  const go = h("button", { class: "btn primary", id: "gen-go" }, ico("ai"), "Generar borradores");
  const m = openModal({ title: "Generar con Atalaya", icon: "ai", body: [h("div", { class: "stack" }, chips, notice,
    h("label", { class: "stack" }, h("b", {}, "Regla"), ruleSel), ruleWarn, h("label", { class: "stack" }, h("b", {}, "Tablero destino"), board), info, projBox)] });
  m.setFoot(h("button", { class: "btn", onclick: () => m.close() }, "Cancelar"), go);
  const toConfig = () => { m.close(true); switchView("config"); };
  const lock = (msg, withLink) => {
    for (const el of [ruleSel, board, go]) el.disabled = true;
    notice.replaceChildren(h("div", { class: "chip err", role: "alert", style: "height:auto;padding:6px 10px;white-space:normal" }, ico("alert", 12), msg),
      withLink ? h("button", { class: "btn sm ghost", id: "gen-to-config", onclick: toConfig }, ico("settings"), "Ir a Configuración") : null);
  };
  if (kind === "mixed") return lock("No puedes seleccionar tipos de issue diferentes");
  if (!rules.length) {
    const found = [...new Set(Object.values(byKey))];
    const msg = kind !== "unknown" ? `No hay reglas de generación para el tipo ${KIND_LABEL[{ epic: "Epic", story: "Story", task: "Task" }[kind]]}.`
      : found.length ? `No hay reglas de generación para el tipo ${found.join(" / ")}: las reglas solo admiten Épica, Historia o Tarea como origen.`
      : "No se reconoce el tipo de las issues seleccionadas: las reglas solo admiten Épica, Historia o Tarea como origen.";
    return lock(`${msg} Crea o revisa las reglas en Configuración.`, true);
  }
  const cur = () => rules.find((r) => r.id === ruleSel.value) || rules[0];
  let seq = 0;
  const fillBoards = async (rule) => {
    const mine = ++seq;
    const opt = (id, name) => h("option", { value: id }, name);
    const fallback = rule.board ? [opt(rule.board, `Tablero ${rule.board} (de la regla)`)] : [opt("", "(sin tablero: el del cambio)")];
    board.replaceChildren(...fallback);
    if (!rule.project) return;
    try {
      const list = await fetchBoards(rule.project);
      if (mine !== seq || !list.length) return;
      const opts = list.map((b) => opt(String(b.id), `${b.name} (${b.id})`));
      if (rule.board && !list.some((b) => String(b.id) === String(rule.board))) opts.unshift(...fallback);
      if (!rule.board) opts.unshift(opt("", "(sin tablero)"));
      board.replaceChildren(...opts);
      board.value = String(rule.board || "");
    } catch { /* sin sesión de Jira: se queda el tablero de la regla */ }
  };
  const draw = () => {
    const rule = cur();
    fillBoards(rule);
    const warn = ruleTeamWarning(rule);
    ruleWarn.replaceChildren(
      h("span", { class: "chip", style: "height:auto" }, ruleStateLabel(rule)),
      warn ? h("div", { class: "chip warn", role: "alert", style: "height:auto;padding:6px 10px;white-space:normal;margin-top:4px" }, ico("alert", 12), warn) : null);
    info.textContent = `${rule.description ? `${rule.description}. ` : ""}${rule.cardinality} · genera ${rule.output} (${rule.relation === "hija" ? "hija del origen" : `enlace ${rule.linkType}`})${rule.project ? ` en ${rule.project}` : ""}. Se escriben borradores en el Espejo; nada se crea en Jira hasta que los subas tú.`;
    const tech = rule.generator === "analisis-tecnico";
    go.disabled = tech && functional;
    projBox.replaceChildren(...(!tech ? [] : functional
      ? [h("div", { class: "chip err" }, ico("alert", 12), "Los cambios de código solo se permiten en modo código (Configuración → Modo).")]
      : [h("b", {}, "Proyectos que analizarán los agentes (solo lectura)"), h("div", { class: "row", style: "flex-wrap:wrap" },
          (np.projects || []).map((p) => h("label", { class: "chip" }, h("input", { type: "checkbox", value: p.id, class: "gen-proj" }), ` ${p.id}`)))]));
  };
  ruleSel.addEventListener("change", draw);
  draw();
  go.addEventListener("click", async () => {
    const rule = cur();
    const projects = [...m.el.querySelectorAll(".gen-proj:checked")].map((x) => x.value);
    if (rule.generator === "analisis-tecnico" && !projects.length) return toast("Elige al menos un proyecto", true);
    go.disabled = true;
    const r = await run(() => api("POST", "/api/ai-change", { keys, intent: "generate", rule: rule.id, ...(board.value ? { board: board.value } : {}), ...(projects.length ? { projects } : {}) }), (x) => `Generación ${x.change} creada`);
    go.disabled = false;
    if (!r) return;
    if (onLaunched) onLaunched(r);
    m.close(true);
    showAiChange(r.change);
    mostrarPeticion(r);
  });
}

// ── Configuración: reglas de generación (compartidas: config/jira/rules · personales: .atalaya/jira/rules) ──

const CARD_LABEL = { "una-por-hija": "Una por cada hija del origen", "una-por-origen": "Una por cada issue de origen", "varias-por-origen": "Varias por cada issue de origen" };

async function loadRules(selectId) {
  const r = await run(() => api("GET", "/api/rules"));
  if (!r) return;
  S.rules = r.rules;
  renderRulesList(selectId ?? S.ruleSel);
}

function renderRulesList(selectId) {
  const box = $("#rules-list");
  const groups = groupRules(S.rules);
  if (!groups.length) {
    box.replaceChildren(emptyState("settings", "Sin reglas", "Crea la primera con «Nueva regla». La lamparita explica cómo funcionan."));
    $("#rule-editor").replaceChildren();
    return;
  }
  box.replaceChildren(...groups.flatMap((g) => [
    h("div", { class: "grp" }, g.from ? `Origen: ${KIND_LABEL[g.from]}` : "Con errores"),
    h("div", { class: "list" }, g.rules.map((r) => h("div", { class: `li click${r.id === selectId ? " on" : ""}`, tabindex: "0", "data-rule": r.id, onclick: () => openRule(r.id),
      onkeydown: (e) => { if (e.key === "Enter") openRule(r.id); } },
      h("span", { class: "grow" }, r.name || r.id, h("br"), h("span", { class: "mono dim", style: "font-size:11px" }, r.id)),
      r.status === "draft" ? h("span", { class: "chip", title: r.publishedVersion ? "Borrador local: en tu Atalaya se usa este borrador; el equipo sigue con la publicada" : "Borrador: solo en tu Atalaya; el equipo no lo ve hasta que lo publiques" }, `v${r.version || 1} · borrador`)
        : h("span", { class: "chip ok", title: "Publicada: se comparte con el equipo al sincronizar Atalaya" }, `v${r.version || 1} · publicada`),
      ruleTeamWarning(r) ? h("span", { class: "chip warn", title: ruleTeamWarning(r) }, `equipo v${r.teamVersion}`) : null,
      r.valid === false ? h("span", { class: "chip err", title: r.error }, "inválida") : h("span", { class: "chip" }, r.output)))),
  ]));
  if (selectId && S.rules.some((r) => r.id === selectId)) { if (S.ruleSel !== selectId) openRule(selectId); }
  else if (!S.ruleDraft) $("#rule-editor").replaceChildren(h("p", { class: "muted" }, "Elige una regla para editarla o crea una nueva."));
}

async function openRule(id) {
  const meta = (S.rules || []).find((r) => r.id === id);
  if (meta && meta.valid === false) {
    S.ruleSel = id;
    renderRulesList(id);
    $("#rule-editor").replaceChildren(h("div", { class: "stack" }, h("h3", { style: "margin:0" }, id),
      h("p", { class: "rule-err" }, meta.error), h("p", { class: "muted" }, "Corrige la regla o bórrala."),
      h("div", { class: "row" }, h("button", { class: "btn danger", onclick: () => removeRule(id) }, ico("trash"), "Borrar"))));
    return;
  }
  const r = await run(() => api("GET", `/api/rules?id=${encodeURIComponent(id)}`));
  if (!r) return;
  S.ruleSel = id;
  renderRulesList(id);
  ruleEditor(r, id);
}

const EMPTY_RULE = { status: "draft", version: 1, id: "", name: "", description: "", from: "Story", cardinality: "una-por-origen", output: "", relation: "enlazada", linkType: "Relates", generator: "ia", project: "", board: "", titlePrefix: "", labels: ["atalaya-generated"], fields: {}, instructions: "", template: "" };

function newRule() {
  S.ruleSel = null;
  renderRulesList(null);
  ruleEditor({ ...EMPTY_RULE }, null);
}

/** «Clonar»: pide el nombre nuevo; el clon nace Borrador con versión 1 e id derivado del nombre (único). */
async function cloneRuleDialog(r) {
  const ids = (S.rules || []).map((x) => x.id);
  const nameIn = h("input", { type: "text", id: "clone-name", value: `${r.name} (copia)`, autofocus: true, "aria-label": "Nombre de la regla nueva" });
  const idHint = h("span", { class: "muted mono", style: "font-size:11px", id: "clone-id" });
  const paint = () => { idHint.textContent = `Id: ${ruleIdFromName(nameIn.value, ids)} · nace como Borrador v1`; };
  nameIn.addEventListener("input", paint); paint();
  const ok = await modal(`Clonar «${r.name}»`, h("div", { class: "stack" }, h("label", { class: "stack", for: "clone-name" }, h("b", {}, "Nombre de la regla nueva"), nameIn), idHint),
    [{ label: "Cancelar", value: false }, { label: "Clonar", value: true, class: "primary" }], { icon: "copy",
      onOpen: (_m, finish) => nameIn.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); finish(true); } }) });
  if (!ok) return;
  const name = nameIn.value.trim();
  if (!name) return toast("Indica el nombre de la regla nueva", true);
  const x = await run(() => api("POST", "/api/rules/clone", { id: r.id, name }), (y) => `Regla ${y.rule.id} creada como borrador`);
  if (!x) return;
  S.ruleDraft = false; S.ruleSel = null;
  await loadRules(x.rule.id);
}

async function publishRuleUi(r) {
  const next = r.publishedVersion ? r.publishedVersion + 1 : r.version || 1;
  if (!(await confirmBox("Publicar regla", `¿Publicar «${r.name}» como v${next}? ${r.publishedVersion ? `Sustituye a la publicada v${r.publishedVersion} y se borra tu borrador local.` : "Pasa a estar disponible para el equipo."} Se compartirá en la siguiente sincronización de Atalaya.`, "Publicar"))) return;
  const x = await run(() => api("POST", "/api/rules/publish", { id: r.id }), (y) => `Regla ${y.rule.id} publicada (v${y.rule.version})`);
  if (!x) return;
  S.ruleDraft = false; S.ruleSel = null;
  await loadRules(x.rule.id);
}

async function discardRuleDraft(r) {
  if (!(await confirmBox("Descartar borrador", `¿Descartar tu borrador de «${r.name}»? Volverás a usar la publicada v${r.publishedVersion}.`, "Descartar", true))) return;
  const x = await run(() => api("POST", "/api/rules/discard", { id: r.id }), "Borrador descartado");
  if (!x) return;
  S.ruleDraft = false; S.ruleSel = null;
  await loadRules(r.id);
}

/** Editor de una regla: formulario + Instrucciones/Plantilla; originalId null = alta. Guardar escribe siempre un borrador local. */
function ruleEditor(r, originalId) {
  S.ruleDraft = true;
  const f = (name, label, el, hint) => h("div", { class: "ffield" }, h("label", { for: `rule-${name}` }, label), Object.assign(el, { id: `rule-${name}`, name }), hint ? h("span", { class: "muted", style: "font-size:11px" }, hint) : null);
  const inp = (v, extra = {}) => h("input", { type: "text", value: v ?? "", ...extra });
  const sel = (v, opts) => { const s2 = h("select", {}, Object.entries(opts).map(([k, l]) => h("option", { value: k }, l))); s2.value = v; return s2; };
  const err = h("p", { class: "rule-err", role: "alert" });
  const isDraft = !originalId || r.status === "draft";
  const lockedId = !!originalId && (r.status !== "draft" || !!r.publishedVersion);
  const warn = ruleTeamWarning(r);
  const stateNote = h("div", { class: "ffield", id: "rule-state" },
    h("span", { class: `chip${isDraft ? "" : " ok"}`, style: "height:auto;width:max-content" }, originalId ? ruleStateLabel(r) : "v1 · Borrador"),
    h("span", { class: "muted", style: "font-size:11px" }, !originalId ? "Las reglas nuevas nacen como Borrador: solo están en tu Atalaya hasta que las publiques."
      : r.status !== "draft" ? "Publicada: el equipo la usa. Si la guardas con cambios se crea un borrador local (mismo id) que solo usas tú hasta que lo publiques."
      : r.publishedVersion ? "Borrador local: en tu Atalaya se usa este borrador; el equipo sigue con la publicada. «Publicar» la sustituye y sube la versión."
      : "Borrador: solo en tu Atalaya; nadie del equipo lo ve hasta que lo publiques."),
    warn ? h("span", { class: "chip warn", role: "alert", style: "height:auto;white-space:normal" }, ico("alert", 12), warn) : null);
  const form = h("form", { class: "stack", id: "rule-form", onsubmit: (e) => { e.preventDefault(); save(); } },
    h("div", { class: "row", style: "flex-wrap:wrap" }, h("h3", { style: "margin:0" }, originalId ? r.name : "Nueva regla"), h("span", { class: "grow" }),
      originalId && r.status === "draft" ? h("button", { type: "button", class: "btn sm primary", id: "rule-publish", onclick: () => publishRuleUi(r) }, ico("upload"), "Publicar") : null,
      originalId && r.status === "draft" && r.publishedVersion ? h("button", { type: "button", class: "btn sm", id: "rule-discard", onclick: () => discardRuleDraft(r) }, ico("x"), "Descartar borrador") : null,
      originalId ? h("button", { type: "button", class: "btn sm", id: "rule-clone", onclick: () => cloneRuleDialog(r) }, ico("copy"), "Clonar") : null,
      originalId ? h("button", { type: "button", class: "btn sm danger", onclick: () => removeRule(originalId) }, ico("trash"), "Borrar") : null),
    stateNote,
    h("div", { class: "grid2" },
      f("id", "Id", inp(r.id, { required: true, pattern: "[a-z0-9-]+", placeholder: "minusculas-y-guiones", ...(lockedId ? { readonly: true } : {}) }), lockedId ? "Una regla publicada no se renombra: usa «Clonar»" : "Nombre del fichero (a-z, 0-9, -)"),
      f("name", "Nombre", inp(r.name, { required: true })),
      f("from", "Tipo de origen", sel(r.from, KIND_LABEL), "Qué hay que seleccionar en el Espejo"),
      f("cardinality", "Cardinalidad", sel(r.cardinality, CARD_LABEL)),
      f("output", "Tipo generado", inp(r.output, { required: true, placeholder: "Epic, Story…" }), "Tipo de issue de Jira (nunca subtareas)"),
      f("relation", "Relación con el origen", sel(r.relation, { enlazada: "Enlazada", hija: "Hija" })),
      f("linkType", "Tipo de enlace", inp(r.linkType, { placeholder: "Relates" })),
      f("generator", "Generador", sel(r.generator, GEN_LABEL)),
      f("project", "Proyecto destino", inp(r.project, { placeholder: "CLAVE" }), "Clave del proyecto Jira (vacío: el del padre)"),
      f("board", "Tablero destino", inp(r.board, { inputmode: "numeric", placeholder: "id" }), "Por defecto; se puede cambiar al generar"),
      f("titlePrefix", "Prefijo del título", inp(r.titlePrefix)),
      f("labels", "Etiquetas", inp((r.labels || []).join(", ")), "Separadas por comas")),
    f("description", "Descripción", inp(r.description)),
    f("fields", "Campos fijos", h("textarea", { placeholder: "Nombre del campo Jira: valor" }, fieldLines(r.fields)), "Uno por línea: «Nombre del campo Jira: valor»"),
    f("instructions", "Instrucciones para el agente", h("textarea", { class: "tall" }, r.instructions || ""), "Cómo debe trabajar el agente: fuentes, reglas, preguntas, revisión final (Markdown)"),
    f("template", "Plantilla", h("textarea", { class: "tall" }, r.template || ""), "Estructura del contenido de cada issue generada (Markdown con sus secciones ##)"),
    err,
    h("div", { class: "row" }, h("span", { class: "grow" }), h("button", { type: "submit", class: "btn primary", id: "rule-save" }, ico("save"), "Guardar")));
  const save = async () => {
    const v = (n) => form.elements[n].value;
    const body = { id: v("id").trim(), ...(originalId ? { originalId } : {}), name: v("name"), description: v("description"), from: v("from"), cardinality: v("cardinality"), output: v("output"), relation: v("relation"), linkType: v("linkType"),
      generator: v("generator"), project: v("project"), board: v("board"), titlePrefix: v("titlePrefix"), labels: v("labels").split(",").map((x) => x.trim()).filter(Boolean),
      fields: parseFieldLines(v("fields")), instructions: v("instructions"), template: v("template") };
    err.textContent = "";
    try {
      const x = await api("PUT", "/api/rules", body);
      toast(`Regla ${x.rule.id} guardada como borrador local (v${x.rule.version || 1})${x.rule.publishedVersion ? ": el equipo sigue con la publicada hasta que la publiques" : ""}`);
      S.ruleDraft = false;
      S.ruleSel = null;
      await loadRules(x.rule.id);
    } catch (e) {
      err.textContent = `No se ha guardado: ${e.message}`;
    }
  };
  $("#rule-editor").replaceChildren(form);
}

async function removeRule(id) {
  const meta = (S.rules || []).find((r) => r.id === id) || {};
  const what = meta.status !== "draft" ? "Está publicada: dejará de estar disponible para todo el equipo."
    : meta.publishedVersion ? "Se borran tu borrador local y la publicada del equipo (para quitar solo el borrador usa «Descartar borrador»)."
    : "Es un borrador: solo se borra de tu Atalaya.";
  if (!(await confirmBox("Borrar regla", `¿Borrar la regla «${id}»? ${what}`, "Borrar", true))) return;
  if (!(await run(() => api("DELETE", `/api/rules?id=${encodeURIComponent(id)}`), `Regla ${id} borrada`))) return;
  S.ruleSel = null;
  S.ruleDraft = false;
  $("#rule-editor").replaceChildren();
  loadRules(null);
}

/** Lamparita: ayuda genérica sobre las reglas de generación. */
function rulesHelp() {
  const dl = (rows) => h("dl", {}, rows.flatMap(([t, d]) => [h("dt", {}, t), h("dd", {}, d)]));
  const example = `---
id: epicas-desde-historias
name: Épicas desde historias de usuario
version: 1
description: Una épica de desarrollo por cada historia seleccionada
from: Story
cardinality: una-por-origen
output: Epic
relation: enlazada
linkType: Relates
generator: ia
project: PROY
board: 123
titlePrefix: "[Desarrollo]"
labels: [atalaya-generated]
fields:
  Componente: Web
---
## Instrucciones

Lee la historia de origen y sus adjuntos. Marca cada dato como
CONFIRMADO o PENDIENTE. Si algo es ambiguo, pregunta antes de escribir
y deja la duda en «Preguntas abiertas».

## Plantilla

## Descripción
## Alcance
## Criterios de aceptación
## Preguntas abiertas`;
  openModal({ title: "Reglas de generación", icon: "bulb", size: "wide", label: "Ayuda de reglas", body: [h("div", { class: "help", id: "rules-help" },
    h("h3", {}, "¿Qué es una regla?"),
    h("p", {}, "Una regla describe qué issues nuevas genera «Generar con Atalaya» a partir de las issues que seleccionas en el Espejo: de qué tipo debe ser la selección, cuántas issues se crean, de qué tipo, cómo se relacionan con el origen y cómo debe redactarlas el agente."),
    h("h3", {}, "¿Para qué sirve?"),
    h("p", {}, "Para que la generación sea repetible y homogénea en todo el equipo: mismos campos fijos, etiquetas, prefijo y estructura en cada issue. Atalaya solo escribe borradores en el Espejo; nada llega a Jira hasta que tú lo subes con «Subir cambios» (vista previa + confirmación)."),
    h("h3", {}, "Partes de una regla"),
    dl([
      ["Id y nombre", "Identificador del fichero (minúsculas y guiones) y texto que verás en el combo de reglas. Una regla publicada no se renombra: clónala."],
      ["Versión y estado", "Número entero (v1, v2…) que sube solo al publicar. Borrador: solo en tu Atalaya. Publicada: la usa todo el equipo. Se ven en la lista y en «Generar con Atalaya», y cada borrador generado guarda la versión de la regla usada."],
      ["Descripción", "Para qué es la regla, en una frase."],
      ["Tipo de origen", "Épica, Historia o Tarea (uno solo). La regla solo aparece cuando seleccionas issues de ese tipo; no se pueden mezclar tipos."],
      ["Cardinalidad", "una-por-hija (una por cada hija del origen), una-por-origen (una por cada issue seleccionada) o varias-por-origen (las que decida el agente)."],
      ["Tipo generado", "Tipo de issue de Jira que se crea. Nunca subtareas."],
      ["Relación y enlace", "Hija del origen o enlazada con el tipo de enlace indicado (p. ej. Relates)."],
      ["Generador", "IA: redacta el agente de Jira. Análisis técnico: redactan los agentes de los proyectos que elijas, leyendo el código en solo lectura (solo en modo código)."],
      ["Proyecto y tablero", "Destino por defecto. El tablero se puede cambiar al generar."],
      ["Prefijo, etiquetas y campos fijos", "Se aplican a cada borrador. Los campos usan el nombre del campo en Jira; si no existe o el valor no está permitido, la vista previa avisa."],
      ["Instrucciones", "Cómo debe trabajar el agente: qué fuentes leer, reglas de redacción, cuándo preguntar y la revisión final."],
      ["Plantilla", "Estructura (secciones ##) del contenido de cada issue generada."],
    ]),
    h("h3", {}, "Cómo se configura"),
    h("ol", {},
      h("li", {}, "Pulsa «Nueva regla» (o «Clonar» sobre una existente e indica el nombre nuevo)."),
      h("li", {}, "Rellena el tipo de origen, el tipo generado, la cardinalidad y el generador."),
      h("li", {}, "Indica proyecto, tablero, prefijo, etiquetas y campos fijos."),
      h("li", {}, "Escribe las instrucciones y la plantilla, y pulsa «Guardar»: si falta algo o un valor no es válido, se indica el motivo y no se guarda."),
      h("li", {}, "Selecciona en el Espejo issues del tipo de origen y pulsa «Generar con Atalaya» para probarla (los borradores se usan en tu Atalaya)."),
      h("li", {}, "Cuando funcione como quieres, pulsa «Publicar»: se comparte con el equipo en la siguiente sincronización y sube su versión.")),
    h("h3", {}, "Borradores, publicación y versiones"),
    h("ul", {},
      h("li", {}, "Toda regla nueva o clonada nace como Borrador v1: solo está en tu Atalaya (.atalaya/jira/rules) y nadie del equipo la ve."),
      h("li", {}, "Si guardas cambios en una regla publicada, se crea un borrador local con el mismo id. En tu Atalaya se usa el borrador; el equipo sigue usando la publicada sin cambios."),
      h("li", {}, "«Publicar» sustituye a la publicada (config/jira/rules), sube la versión y borra tu borrador. «Descartar borrador» vuelve a la publicada."),
      h("li", {}, "Si el Atalaya del equipo tiene una versión más nueva de una regla que la tuya, se avisa aquí y en «Generar con Atalaya»: sincroniza Atalaya para traerla.")),
    h("h3", {}, "Ejemplo"),
    h("pre", {}, example))] });
}

/** Modal de un cambio documental: estado por issue, Aprobar/Rechazar todas y Ver cambio. */
async function showAiChange(id) {
  const m = openModal({ title: id, icon: "ai", size: "wide", label: `Cambio ${id}` });
  const LABEL = { pending: "pendiente", approved: "aprobada", rejected: "rechazada" };
  const load = async () => {
    const r = await run(() => api("GET", `/api/ai-change/${encodeURIComponent(id)}`));
    if (!r || m.closed) return;
    m.setTitle(`${id} · ${r.title || "Cambio con IA"}`);
    if (r.intent === "generate") {
      // Generación: lista de borradores escritos en el Espejo y Cerrar / Cancelar (sin aprobar/rechazar)
      const STATE = { in_progress: "Generando borradores…", review: "Borradores listos: revísalos en el Espejo", delivered: "Cerrado", cancelled: "Cancelado" };
      m.setBody(h("div", { class: "stack" },
        h("div", { class: "row" }, h("span", { class: "chip accent" }, STATE[r.state] || r.state), h("span", { class: "dim" }, `regla ${r.rule}${r.board ? ` · tablero ${r.board}` : ""}`), h("span", { class: "grow" }), runBtn(id)),
        r.drafts.length ? h("div", { class: "list" }, r.drafts.map((d) => {
          const rel = String(d.file || "").replace(/^\.atalaya\/jira\//, "");
          return h("div", { class: "li click", tabindex: "0", onclick: () => { m.close(); openFile(rel); } }, h("span", { class: "chip" }, d.type), h("span", { class: "grow" }, d.summary), d.parent ? h("span", { class: "mono dim" }, d.parent) : null);
        })) : h("p", { class: "muted" }, "Todavía no hay borradores."),
        h("p", { class: "muted", style: "margin:0" }, "Los borradores se suben a Jira solo con «Subir cambios» del Espejo (vista previa + confirmación).")));
      const act = (action, label) => async () => {
        if (action === "cancel" && !(await confirmBox("Cancelar generación", "Los borradores ya escritos se quedan en el Espejo (bórralos allí si no los quieres). ¿Cancelar?", "Cancelar generación", true))) return;
        const x = await run(() => api("POST", `/api/ai-change/${encodeURIComponent(id)}/${action}`, {}), label);
        if (x) { if (S.view === "mirror") loadTree(); load(); }
      };
      const open = !["delivered", "cancelled"].includes(r.state);
      m.setFoot(h("button", { class: "btn", disabled: !open || undefined, onclick: act("cancel", "Generación cancelada") }, ico("x"), "Cancelar"),
        h("button", { class: "btn primary", disabled: r.state !== "review" || undefined, onclick: act("close", "Generación cerrada") }, ico("check"), "Cerrar"));
      return;
    }
    const pend = r.proposals.filter((p) => p.status === "pending").length;
    const waiting = r.issues.filter((k) => !r.proposals.some((p) => p.key === k));
    m.setBody(h("div", { class: "stack" },
      h("div", { class: "row" }, h("span", { class: "chip accent" }, r.state === "in_progress" ? "Pendiente de Claude" : r.state === "review" ? "Pendiente de tu decisión" : r.state), h("span", { class: "grow" }), runBtn(id)),
      h("div", { class: "list" },
        r.proposals.map((p) => h("div", { class: "li click", tabindex: "0", onclick: () => openIssue(p.key) }, h("span", { class: "mono" }, p.key), h("span", { class: "grow dim" }, p.summary || ""), h("span", { class: `chip ${p.status === "approved" ? "ok" : p.status === "rejected" ? "err" : "accent"}` }, LABEL[p.status] || p.status))),
        waiting.map((k) => h("div", { class: "li" }, h("span", { class: "mono" }, k), h("span", { class: "grow muted" }, "sin propuesta todavía"))))));
    const all = (action) => async () => {
      const x = await run(() => api("POST", `/api/ai-change/${encodeURIComponent(id)}/${action}`, {}));
      if (!x) return;
      if (x.conflicts?.length) toast(`Con conflicto (ábrelas una a una): ${x.conflicts.join(", ")}`, true);
      afterDecision(x);
      load();
    };
    m.setFoot(h("button", { class: "btn", disabled: !pend || undefined, onclick: all("reject-all") }, ico("x"), "Rechazar todas"), h("button", { class: "btn primary", disabled: !pend || undefined, onclick: all("approve-all") }, ico("check"), "Aprobar todas"));
  };
  load();
}

// ── Modal unificado de issue ──────────────────────────────────────────────────

async function openIssue(key) {
  if (S.im && !S.im.m.closed) {
    if (modals[modals.length - 1] === S.im.m) { S.im.go(key); return; }
    await S.im.m.close(true);
  }
  const I = { key, history: [] };
  S.im = I;
  I.m = openModal({ title: key, icon: "jira", size: "full", label: `Issue ${key}`, onClose: () => { S.im = null; clearHash(); markSelected(); } });
  I.go = (k, push = true) => { if (push && I.key && I.key !== k) I.history.push(I.key); I.key = k; I.load(); };
  I.refresh = () => { I.load(); if (S.view === "backlog") loadBacklog(); else if (S.view === "board") loadSprint(); };
  I.load = async () => {
    const k = I.key;
    setHash(`issue/${k}`);
    markSelected();
    I.m.setTitle(k);
    I.m.setBody(h("div", { class: "issue" }, h("div", { class: "issue-main" }, ...skeleton(8)), h("div", { class: "issue-side" }, ...skeleton(6))));
    const d = await run(() => api("GET", `/api/issue/${encodeURIComponent(k)}`));
    if (I.key !== k || I.m.closed) return;
    if (!d) { I.m.setBody(emptyState("alert", `No se pudo cargar ${k}`, "Comprueba la clave o la sesión de Jira.")); return; }
    I.d = d;
    renderIssue(I, d);
  };
  I.load();
}

function markSelected() {
  for (const el of $$("tr.it, .card")) el.classList.toggle("sel", el.dataset.key === S.im?.key);
}

function renderIssue(I, d) {
  const key = d.key;
  I.m.setTitle(`${key} · ${d.summary}`);
  I.m.extra.replaceChildren(
    I.history.length ? h("button", { class: "btn sm ghost", onclick: () => I.go(I.history.pop(), false) }, ico("back"), "Atrás") : null,
    h("a", { class: "btn sm ghost", href: d.url, target: "_blank", rel: "noopener noreferrer" }, ico("ext"), "Abrir en Jira"));

  // Transiciones
  const transitions = h("select", { "aria-label": "Cambiar estado", style: "width:100%" }, h("option", { value: "" }, "Cambiar estado…"));
  api("GET", `/api/issue/${key}/transitions`).then((r) => transitions.append(...r.transitions.map((t) => h("option", { value: t.id }, `${t.name} → ${t.to.name}`)))).catch(() => undefined);
  transitions.addEventListener("change", async () => {
    const opt = transitions.selectedOptions[0];
    if (!transitions.value) return;
    if (await confirmBox("Cambiar estado", `${key}: ${opt.textContent}`)) {
      if (await run(() => api("POST", `/api/issue/${key}/transition`, { transition: transitions.value }), (r) => `${key}: ${r.status}`)) I.refresh();
    } else transitions.value = "";
  });

  // Cuerpo principal
  const comment = h("textarea", { placeholder: "Escribe un comentario (Markdown)…", rows: 3, style: "width:100%" });
  const main = h("div", { class: "issue-main" },
    h("div", { class: "row" }, typeBadge(d), h("span", { class: "chip mono" }, key), h("span", { class: "dim" }, d.type), statusChip(d.status, d.statusCategory),
      d.parent ? h("a", { href: "#", class: "chip", onclick: (e) => { e.preventDefault(); I.go(d.parent.key); } }, ico("epic", 11), d.parent.key) : null),
    h("h1", {}, d.summary),
    proposalBanner(I, key),
    h("div", { class: "sec" }, h("h3", {}, "Descripción"), d.description ? mdEl(d.description) : h("p", { class: "muted" }, "Sin descripción."),
      d.descriptionLossy?.length ? h("p", { class: "chip warn" }, "Contiene elementos no representables en Markdown") : null),
    d.acceptance ? h("div", { class: "sec" }, h("h3", {}, "Criterios de aceptación"), mdEl(d.acceptance)) : null,
    d.subtasks.length ? h("div", { class: "sec" }, h("h3", {}, ico("sub", 12), `Subtareas (${d.subtasks.length})`),
      h("div", { class: "list" }, d.subtasks.map((s) => h("div", { class: "li click", tabindex: "0", onclick: () => I.go(s.key), onkeydown: (e) => e.key === "Enter" && I.go(s.key) },
        typeBadge({ isSubtask: true }), h("span", { class: "mono dim" }, s.key), h("span", { class: "grow" }, s.summary), h("span", { class: "chip" }, s.status || "—"))))) : null,
    Array.isArray(d.children) ? h("div", { class: "sec" }, h("h3", {}, ico("sub", 12), `Elementos hijos (${d.children.length})`),
      d.childrenTruncated ? h("p", { class: "chip warn" }, "Lista incompleta: límite de 1000 hijos alcanzado") : null,
      d.children.length ? h("div", { class: "list" }, d.children.map((c) => h("div", { class: "li click", tabindex: "0", onclick: () => I.go(c.key), onkeydown: (e) => e.key === "Enter" && I.go(c.key) },
        typeBadge(c), h("span", { class: "mono dim" }, c.key), h("span", { class: "grow" }, c.summary), statusChip(c.status, c.statusCategory))))
        : h("p", { class: "muted" }, "Sin elementos hijos.")) : null,
    h("div", { class: "sec" }, h("h3", {}, ico("link", 12), `Enlaces (${(d.links || []).length})`, h("span", { class: "grow" }),
      h("button", { class: "btn sm ghost", onclick: () => addLink(key).then((ok) => ok && I.refresh()) }, ico("plus"), "Enlazar")),
      (d.links || []).length ? h("div", { class: "list" }, d.links.map((l) => h("div", { class: "li" },
        h("span", { class: "dim", style: "font-size:12px" }, l.relation),
        h("a", { href: "#", class: "mono", onclick: (e) => { e.preventDefault(); I.go(l.key); } }, l.key),
        h("span", { class: "grow" }, l.summary), h("span", { class: "chip" }, l.status || "—"),
        h("button", { class: "btn icon sm ghost", title: "Borrar enlace", "aria-label": "Borrar enlace", onclick: async () => {
          if (!(await confirmBox("Borrar enlace", `${key} ${l.relation} ${l.key}`, "Borrar", true))) return;
          if (await run(() => api("DELETE", `/api/link/${l.id}`), "Enlace borrado")) I.refresh();
        } }, ico("trash"))))) : h("p", { class: "muted", style: "margin:0" }, "Sin enlaces.")),
    attachmentsSection(I, d),
    h("div", { class: "sec" }, h("h3", {}, ico("chat", 12), `Comentarios (${d.comments.length})`),
      ...d.comments.map((c) => h("div", { class: "comment" }, avatar(c.author),
        h("div", { class: "body" }, h("div", { class: "who" }, h("b", {}, c.author), h("span", { class: "muted" }, ` · ${fmtDate(c.created)}`)), mdEl(c.body)))),
      h("div", { class: "stack", style: "margin-top:10px" }, comment,
        h("div", { class: "row", style: "justify-content:flex-end" }, h("button", { class: "btn primary sm", onclick: async () => {
          if (!comment.value.trim()) return toast("Escribe el comentario", true);
          if (!(await confirmBox("Publicar comentario", mdEl(comment.value), "Publicar"))) return;
          if (await run(() => api("POST", `/api/issue/${key}/comment`, { body: comment.value }), "Comentario publicado")) I.refresh();
        } }, ico("chat"), "Comentar")))));

  // Lateral: propiedades editables inline y acciones
  const side = h("div", { class: "issue-side" });
  const editable = (content) => h("span", { class: "val inline-edit", title: "Editar campos", tabindex: "0", onclick: () => editInline(I, d, side), onkeydown: (e) => e.key === "Enter" && editInline(I, d, side) }, content);
  const props = h("div", { class: "props" },
    h("span", {}, "Estado"), h("span", { class: "val" }, transitions),
    h("span", {}, "Asignado"), h("span", { class: "val inline-edit", tabindex: "0", title: "Asignar", onclick: () => assign(I, d) }, avatar(d.assignee?.name), d.assignee?.name || "Sin asignar"),
    h("span", {}, "Informador"), h("span", { class: "val" }, d.reporter ? [avatar(d.reporter.name), d.reporter.name] : "—"),
    h("span", {}, "Prioridad"), editable([prioBadge(d.priority), d.priority || "—"]),
    h("span", {}, "Story points"), editable(d.storyPoints || "—"),
    h("span", {}, "Sprint"), h("span", { class: "val inline-edit", tabindex: "0", title: "Mover de sprint", onclick: () => moveSprint([key]).then((ok) => ok && I.refresh()) }, ico("sprint", 12), d.sprint || "Sin sprint"),
    h("span", {}, "Etiquetas"), editable((d.labels || []).length ? d.labels.map((l) => h("span", { class: "chip" }, l)) : "—"),
    h("span", {}, "Componentes"), editable((d.components || []).length ? d.components.map((l) => h("span", { class: "chip" }, l)) : "—"),
    h("span", {}, "Fix versions"), editable((d.fixVersions || []).length ? d.fixVersions.map((l) => h("span", { class: "chip" }, l)) : "—"),
    h("span", {}, "Actualizado"), h("span", { class: "val dim" }, d.updated ? fmtDate(d.updated) : "—"));
  side.append(
    h("div", { class: "sec", style: "margin:0" }, h("h3", {}, "Detalles", h("span", { class: "grow" }), h("button", { class: "btn sm ghost", onclick: () => editInline(I, d, side) }, ico("edit"), "Editar"))),
    props,
    aiPromptBox(I, d),
    h("div", { class: "sec", style: "margin-top:6px" }, h("h3", {}, "Acciones"),
      h("div", { class: "side-actions" },
        h("button", { class: "btn sm", onclick: () => assign(I, d) }, ico("user"), "Asignar…"),
        h("button", { class: "btn sm", onclick: () => moveSprint([key]).then((ok) => ok && I.refresh()) }, ico("sprint"), "Sprint / backlog…"),
        d.mirror
          ? h("button", { class: "btn sm", onclick: () => openFile(d.mirror.file) }, ico("file"), "Abrir en el espejo")
          : h("button", { class: "btn sm", onclick: async () => { await pull(d.isSubtask && d.parent ? d.parent.key : key); I.refresh(); } }, ico("download"), "Bajar al espejo"),
        h("a", { class: "btn sm", href: d.url, target: "_blank", rel: "noopener noreferrer" }, ico("ext"), "Abrir en Jira"))),
    h("div", { class: "sec", style: "margin-top:6px" }, h("h3", {}, ico("atalaya", 12), "Cambios de Atalaya"),
      (d.atalayaChanges || []).length
        ? h("div", { class: "list" }, d.atalayaChanges.map((c) => h("div", { class: "li" }, h("span", { class: "grow" }, h("b", { class: "mono", style: "font-size:11.5px" }, c.id), h("div", { class: "dim", style: "font-size:12px" }, c.title)),
          h("span", { class: "chip" }, c.state),
          h("button", { class: "btn icon sm ghost", title: "Añadir enlace o comentario en Jira", "aria-label": "Vincular en Jira", onclick: () => linkBack(key, c.id).then((ok) => ok && I.refresh()) }, ico("link")))))
        : (d.docChanges || []).length ? null : h("p", { class: "muted", style: "margin:0 0 6px" }, "Ningún cambio vinculado."),
      (d.docChanges || []).length
        ? h("div", { class: "list" }, d.docChanges.map((c) => h("div", { class: "li" }, h("span", { class: "grow click", onclick: () => showAiChange(c.id) }, h("b", { class: "mono", style: "font-size:11.5px" }, c.id), h("div", { class: "dim", style: "font-size:12px" }, c.title)),
          h("span", { class: "chip ai" }, "IA"), h("span", { class: "chip" }, c.proposal ? `${c.state} · ${c.proposal}` : c.state),
          h("button", { class: "btn icon sm ghost", title: "Ver cambio", "aria-label": "Ver cambio", onclick: () => viewRun(c.runsHash) }, ico("eye")))))
        : null,
      h("button", { class: "btn sm primary", style: "margin-top:6px", onclick: () => createAtalayaChange(d).then((ok) => ok && I.refresh()) }, ico("plus"), "Crear cambio en Atalaya")));
  I.m.setBody(h("div", { class: "issue" }, main, side));
}

function attachmentsSection(I, d) {
  const key = d.key;
  const file = h("input", { type: "file", class: "sr", id: `att-${key}` });
  const upload = async () => {
    const f = file.files?.[0];
    if (!f) return;
    if (f.size > 20 * 1024 * 1024) return toast("Máximo 20 MB desde la pantalla", true);
    if (!(await confirmBox("Subir adjunto", `${f.name} (${Math.round(f.size / 1024)} KB) → ${key}`, "Subir a Jira"))) { file.value = ""; return; }
    const b64 = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1] || ""); r.onerror = rej; r.readAsDataURL(f); });
    if (await run(() => api("POST", `/api/issue/${key}/attachment`, { filename: f.name, mimeType: f.type || "application/octet-stream", contentBase64: b64 }), "Adjunto subido")) I.refresh();
  };
  file.addEventListener("change", upload);
  return h("div", { class: "sec" }, h("h3", {}, ico("clip", 12), `Adjuntos (${(d.attachments || []).length})`, h("span", { class: "grow" }),
    file, h("button", { class: "btn sm ghost", onclick: () => file.click() }, ico("upload"), "Adjuntar")),
    (d.attachments || []).length ? h("div", { class: "list" }, d.attachments.map((a) => h("div", { class: "li" }, ico("clip"), h("span", { class: "grow" }, a.filename), h("span", { class: "muted", style: "font-size:12px" }, `${Math.max(1, Math.round(a.size / 1024))} KB`))))
      : h("p", { class: "muted", style: "margin:0" }, "Sin adjuntos."));
}

async function assign(I, d) {
  const u = await pickUser();
  if (u === undefined) return;
  if (!(await confirmBox("Asignar", `${d.key} → ${u ? u.displayName : "sin asignar"}`))) return;
  if (await run(() => api("POST", `/api/issue/${d.key}/assign`, { accountId: u ? u.accountId : null }), "Asignado")) I.refresh();
}

async function pickUser() {
  const input = h("input", { type: "search", placeholder: "Nombre o email (Enter para buscar)", autofocus: true, style: "flex:1" });
  const list = h("div", { class: "picker-list" });
  let chosen;
  const search = async () => {
    list.replaceChildren(...skeleton(3));
    const r = await run(() => api("GET", `/api/users?q=${encodeURIComponent(input.value)}`));
    list.replaceChildren(...(r?.users || []).map((u) => h("label", { class: "opt" }, h("input", { type: "radio", name: "u", onchange: () => (chosen = u) }), avatar(u.displayName), u.displayName)),
      r?.users?.length ? null : h("p", { class: "muted", style: "padding:8px" }, "Sin resultados."));
  };
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); search(); } });
  const r = await modal("Asignar a…", h("div", {}, h("div", { class: "row" }, input, h("button", { class: "btn", onclick: search }, ico("search"), "Buscar")), list),
    [{ label: "Cancelar", value: "cancel" }, { label: "Desasignar", value: "none" }, { label: "Asignar", value: "ok", class: "primary" }], { icon: "user" });
  if (r === "cancel" || r === undefined) return undefined;
  if (r === "none") return null;
  return chosen;
}

/** Edición inline de campos en el lateral del modal (editmeta → formulario → confirmación → Jira). */
async function editInline(I, d, side) {
  if ($(".editbox", side)) return;
  const meta = await run(() => api("GET", `/api/issue/${d.key}/editmeta`));
  if (!meta) return;
  const e = meta.editable;
  const form = h("form", { class: "editbox" });
  const multi = (name, label, allowed, current) => allowed
    ? h("label", {}, label, h("select", { name, multiple: true, size: Math.min(6, allowed.length || 1) }, allowed.map((v) => h("option", { value: v.name, selected: current.includes(v.name) }, v.name))))
    : h("label", {}, `${label} (separadas por comas)`, h("input", { type: "text", name, value: current.join(", ") }));
  if (e.priority) form.append(h("label", {}, "Prioridad", h("select", { name: "priority" }, (e.priority.allowed || []).map((v) => h("option", { value: v.name, selected: v.name === d.priority }, v.name)))));
  if (e.storyPoints) form.append(h("label", {}, "Story points", h("input", { name: "storyPoints", type: "number", min: "0", step: "0.5", value: d.storyPoints ?? "" })));
  if (e.labels) form.append(h("label", {}, "Etiquetas (separadas por comas)", h("input", { type: "text", name: "labels", value: (d.labels || []).join(", ") })));
  if (e.components) form.append(multi("components", "Componentes", e.components.allowed, d.components || []));
  if (e.fixVersions) form.append(multi("fixVersions", "Fix versions", e.fixVersions.allowed, d.fixVersions || []));
  if (!form.children.length) return toast("Ningún campo soportado es editable en esta issue", true);
  form.append(h("div", { class: "row", style: "justify-content:flex-end" },
    h("button", { type: "button", class: "btn sm ghost", onclick: () => form.remove() }, "Cancelar"),
    h("button", { type: "submit", class: "btn sm primary" }, ico("save"), "Guardar en Jira")));
  form.addEventListener("keydown", (ev) => { if (ev.key === "Escape") { ev.stopPropagation(); form.remove(); } });
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const body = {};
    const list = (s) => String(s || "").split(",").map((x) => x.trim()).filter(Boolean);
    const val = (n) => form.elements.namedItem(n);
    const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
    if (e.priority && val("priority").value !== d.priority) body.priority = val("priority").value;
    if (e.labels && !same(list(val("labels").value), d.labels || [])) body.labels = list(val("labels").value);
    if (e.storyPoints) { const v = val("storyPoints").value; const n = v === "" ? null : Number(v); if (n !== (d.storyPoints ?? null) && String(n) !== String(d.storyPoints)) body.storyPoints = n; }
    for (const k of ["components", "fixVersions"]) {
      if (!e[k]) continue;
      const el = val(k);
      const v = el.tagName === "SELECT" ? [...el.selectedOptions].map((o) => o.value) : list(el.value);
      if (!same(v, d[k] || [])) body[k] = v;
    }
    if (!Object.keys(body).length) { toast("Sin cambios"); form.remove(); return; }
    const lines = Object.entries(body).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") || "∅" : v ?? "∅"}`);
    if (!(await confirmBox("Confirmar edición en Jira", h("ul", {}, lines.map((l) => h("li", {}, l))), "Guardar en Jira"))) return;
    if (await run(() => api("PUT", `/api/issue/${d.key}/fields`, body), "Campos actualizados")) I.refresh();
  });
  side.children[0].after(form);
  setTimeout(() => form.querySelector("select, input")?.focus(), 0);
}

async function moveSprint(keys) {
  const board = S.config?.boards?.[S.project];
  if (!board) { toast("Elige antes un board en la pestaña Tablero", true); return false; }
  const r = await run(() => api("GET", `/api/board/${board}/sprints`));
  if (!r) return false;
  if (r.boardType === "kanban") { toast("El board es kanban: no tiene sprints", true); return false; }
  const sel = h("select", { style: "width:100%" }, h("option", { value: "backlog" }, "Backlog (sin sprint)"), r.sprints.map((s) => h("option", { value: s.id }, `${s.name} [${s.state === "active" ? "activo" : "futuro"}]`)));
  if (!(await modal(`Mover ${keys.join(", ")}`, h("label", { class: "field" }, h("span", {}, "Destino"), sel), [{ label: "Cancelar", value: false }, { label: "Mover", value: true, class: "primary" }], { icon: "sprint" }))) return false;
  const label = sel.selectedOptions[0].textContent;
  if (!(await confirmBox("Confirmar", `${keys.join(", ")} → ${label}`, "Mover en Jira"))) return false;
  return Boolean(await run(() => api("POST", "/api/sprint/move", { keys, sprintId: sel.value === "backlog" ? null : Number(sel.value) }), `Movido a ${label}`));
}

async function addLink(key) {
  const r = await run(() => api("GET", "/api/linktypes"));
  if (!r) return false;
  const sel = h("select", { style: "width:100%" }, r.types.flatMap((t) => [
    h("option", { value: `outward|${t.name}` }, `${key} ${t.outward} …`),
    t.inward !== t.outward ? h("option", { value: `inward|${t.name}` }, `${key} ${t.inward} …`) : null]).filter(Boolean));
  const target = h("input", { type: "text", placeholder: "CLAVE-123", style: "width:100%" });
  if (!(await modal(`Enlazar ${key}`, h("div", { class: "stack" }, h("label", { class: "field" }, h("span", {}, "Relación"), sel), h("label", { class: "field" }, h("span", {}, "Issue destino"), target)),
    [{ label: "Cancelar", value: false }, { label: "Previsualizar", value: true, class: "primary" }], { icon: "link" }))) return false;
  const [direction, type] = sel.value.split("|");
  const t = target.value.trim().toUpperCase();
  if (!t) { toast("Falta la issue destino", true); return false; }
  if (!(await confirmBox("Crear enlace en Jira", `${sel.selectedOptions[0].textContent.replace("…", t)}`, "Enlazar"))) return false;
  return Boolean(await run(() => api("POST", `/api/issue/${key}/link`, { type, target: t, direction }), "Enlace creado"));
}

function dashboardChangeUrl(id) {
  try { return `${new URL(document.referrer).origin}/#/changes/${encodeURIComponent(id)}`; } catch { return ""; }
}

async function createAtalayaChange(d) {
  const title = h("input", { type: "text", value: `${d.key} ${d.summary}`.slice(0, 200), style: "width:100%" });
  const notes = h("textarea", { rows: 4, placeholder: "Indicaciones para request.md (opcional)", style: "width:100%" });
  const att = h("input", { type: "checkbox", checked: true });
  const ok = await modal("Crear cambio en Atalaya", h("div", { class: "stack" },
    h("p", { class: "dim", style: "margin:0" }, `Se creará un cambio en Atalaya con la petición que cita ${d.key} y una copia de la issue. No se modifica Jira.`),
    h("label", { class: "field" }, h("span", {}, "Título"), title), h("label", { class: "field" }, h("span", {}, "Indicaciones"), notes), h("label", { class: "row" }, att, " Descargar adjuntos")),
  [{ label: "Cancelar", value: false }, { label: "Crear cambio", value: true, class: "primary" }], { icon: "atalaya", size: "wide" });
  if (!ok) return false;
  const r = await run(() => api("POST", `/api/issue/${d.key}/atalaya-change`, { title: title.value, notes: notes.value, attachments: att.checked }), (x) => `Cambio ${x.id} creado`);
  if (!r) return false;
  await linkBack(d.key, r.id);
  return true;
}

async function linkBack(key, id) {
  const url = h("input", { type: "text", value: dashboardChangeUrl(id), style: "width:100%", placeholder: "http://localhost:…/#/changes/…" });
  const choice = await modal(`Vincular ${id} en Jira`, h("div", { class: "stack" },
    h("p", { style: "margin:0" }, `¿Quieres dejar constancia en ${key}? (opcional; modifica Jira)`), h("label", { class: "field" }, h("span", {}, "URL del cambio"), url)), [
    { label: "No, gracias", value: null },
    { label: "Comentario", value: "comment" },
    { label: "Enlace web", value: "remote", class: "primary" },
  ], { icon: "link" });
  if (!choice) return false;
  if (choice === "remote") {
    if (!/^https?:\/\//.test(url.value)) { toast("URL no válida", true); return false; }
    if (!(await confirmBox("Añadir enlace en Jira", `${key} → «Atalaya · ${id}» ${url.value}`, "Añadir"))) return false;
    return Boolean(await run(() => api("POST", `/api/issue/${key}/remotelink`, { url: url.value, title: `Atalaya · ${id}`, globalId: `atalaya:${id}` }), "Enlace añadido"));
  }
  const body = `Cambio de Atalaya **${id}** creado para esta issue${url.value ? `: ${url.value}` : ""}.`;
  if (!(await confirmBox("Publicar comentario", mdEl(body), "Publicar"))) return false;
  return Boolean(await run(() => api("POST", `/api/issue/${key}/comment`, { body }), "Comentario publicado"));
}

// ── Filtros guardados ─────────────────────────────────────────────────────────

async function loadFilters() {
  const r = await api("GET", "/api/filters").catch(() => null);
  if (!r) return;
  S.filters = r;
  $("#saved-filter").replaceChildren(h("option", { value: "" }, "Filtros guardados…"),
    r.favourites.length ? h("optgroup", { label: "Favoritos de Jira" }, r.favourites.map((f) => h("option", { value: `j:${f.id}` }, f.name))) : null,
    r.local.length ? h("optgroup", { label: "Locales" }, r.local.map((f, i) => h("option", { value: `l:${i}` }, f.name))) : null,
    r.local.length ? h("option", { value: "del" }, "🗑 Borrar un filtro local…") : null);
}

async function applySavedFilter() {
  const v = $("#saved-filter").value;
  if (!v) return;
  if (v === "del") {
    $("#saved-filter").value = "";
    const sel = h("select", { style: "width:100%" }, S.filters.local.map((f, i) => h("option", { value: i }, f.name)));
    if (!(await modal("Borrar filtro local", sel, [{ label: "Cancelar", value: false }, { label: "Borrar", value: true, class: "primary danger" }], { icon: "trash" }))) return;
    const local = S.filters.local.filter((_, i) => i !== Number(sel.value));
    await run(() => api("PUT", "/api/filters", { local }), "Filtro borrado");
    return loadFilters();
  }
  const f = v.startsWith("j:") ? S.filters.favourites.find((x) => `j:${x.id}` === v) : S.filters.local[Number(v.slice(2))];
  if (!f) return;
  const form = $("#filters");
  form.elements.namedItem("jql").value = f.jql;
  form.elements.namedItem("mode").checked = true;
  loadBacklog();
}

async function saveCurrentFilter() {
  const jql = $("#filters").elements.namedItem("jql").value.trim() || S.lastJql;
  if (!jql) return toast("Filtra primero el backlog", true);
  const name = h("input", { type: "text", placeholder: "Nombre del filtro", style: "width:100%", autofocus: true });
  if (!(await modal("Guardar filtro local", h("div", { class: "stack" }, name, h("code", { style: "overflow-wrap:anywhere" }, jql)), [{ label: "Cancelar", value: false }, { label: "Guardar", value: true, class: "primary" }], { icon: "save" }))) return;
  if (!name.value.trim()) return toast("Falta el nombre", true);
  const local = [...(S.filters?.local || []).filter((f) => f.name !== name.value.trim()), { name: name.value.trim(), jql }];
  await run(() => api("PUT", "/api/filters", { local }), "Filtro guardado (local)");
  loadFilters();
}

// ── Novedades ────────────────────────────────────────────────────────────────

async function pollNotifications() {
  const r = await api("GET", "/api/notifications").catch(() => null);
  if (!r) return;
  S.notif = r;
  $("#notif-count").textContent = r.issues.length ? String(r.issues.length) : "";
}

async function showNotifications() {
  await pollNotifications();
  const r = S.notif;
  if (!r) return;
  const body = h("div", { class: "stack" },
    h("p", { class: "dim", style: "margin:0" }, `Issues tuyas, vigiladas o vinculadas a cambios de Atalaya actualizadas desde ${fmtDate(r.since)}.`),
    r.issues.length ? h("div", { class: "list" }, r.issues.map((i) => h("div", { class: "li click", tabindex: "0", onclick: () => { modals[modals.length - 1]?.close(true); openIssue(i.key); } },
      h("span", { class: "mono dim" }, i.key), h("span", { class: "grow" }, i.summary, i.changes.length ? h("div", { class: "muted", style: "font-size:11.5px" }, i.changes.join(", ")) : null),
      h("span", { class: "chip" }, i.status), h("span", { class: "muted", style: "font-size:11.5px" }, fmtDate(i.updated)))))
      : emptyState("bell", "Sin novedades", null));
  const seen = await modal("Novedades", body, [{ label: "Cerrar", value: false }, { label: "Marcar como visto", value: true, class: "primary" }], { icon: "bell", size: "wide" });
  if (seen) { await run(() => api("POST", "/api/notifications/seen")); pollNotifications(); }
}

async function createIssue() {
  const form = h("form", { class: "stack" },
    h("div", { class: "row", style: "flex-wrap:nowrap" },
      h("label", { class: "field", style: "flex:1" }, h("span", {}, "Proyecto"), h("input", { type: "text", name: "project", value: S.project })),
      h("label", { class: "field", style: "flex:1" }, h("span", {}, "Tipo"), h("select", { name: "type" }, ["Historia", "Story", "Epic", "Tarea", "Task", "Bug", "Subtarea"].map((t) => h("option", {}, t))))),
    h("label", { class: "field" }, h("span", {}, "Título"), h("input", { type: "text", name: "summary", required: true, autofocus: true })),
    h("label", { class: "field" }, h("span", {}, "Padre (épica o historia, opcional)"), h("input", { type: "text", name: "parent", placeholder: "CORE-100" })),
    h("label", { class: "field" }, h("span", {}, "Descripción (Markdown)"), h("textarea", { name: "description", rows: 8 })));
  if (!(await modal("Crear issue en Jira", form, [{ label: "Cancelar", value: false }, { label: "Crear en Jira", value: true, class: "primary" }], { icon: "plus", size: "wide" }))) return;
  const body = Object.fromEntries(new FormData(form));
  if (!String(body.summary || "").trim()) return toast("Falta el título", true);
  const r = await run(() => api("POST", "/api/issue", body), (x) => `Creado ${x.key}`);
  if (r) { if (S.view === "backlog") loadBacklog(); openIssue(r.key); }
}

// ── Tablero ───────────────────────────────────────────────────────────────────

async function loadBoards() {
  const sel = $("#board");
  const cols = $("#columns");
  if (!S.project) {
    sel.replaceChildren();
    $("#sprint-name").textContent = "";
    cols.replaceChildren(emptyState("folder", "Elige un proyecto", "Selecciona un proyecto de Jira arriba.", h("button", { class: "btn primary", onclick: pickProject }, "Elegir proyecto")));
    return;
  }
  const project = S.project;
  sel.replaceChildren(h("option", {}, "Cargando…"));
  cols.replaceChildren(...[0, 1, 2].map(() => h("div", { class: "col" }, h("div", { class: "col-head" }, h("div", { class: "skeleton", style: "height:12px;width:50%" })), h("div", { class: "cards" }, ...skeleton(3, "sk-card")))));
  const r = await run(async () => ({ boards: await fetchBoards(project) }));
  if (project !== S.project) return;
  const boards = [...(r?.boards || [])];
  const remembered = S.config?.boards?.[project];
  const chosen = boards.find((b) => b.id === remembered) || boards[0];
  sel.replaceChildren(...boards.map((b) => h("option", { value: b.id, selected: b.id === chosen?.id }, `${b.name} (${b.id})`)));
  if (!boards.length) {
    $("#sprint-name").textContent = "";
    cols.replaceChildren(emptyState("board", "Sin boards", `No hay boards para ${project} (o no tienes acceso).`));
    return;
  }
  if (chosen && chosen.id !== remembered) run(() => saveConfig({ board: chosen.id }));
  await loadSprint();
}

async function loadSprint() {
  const id = Number($("#board").value);
  if (!id) return;
  const r = await run(() => api("GET", `/api/board/${id}/sprint`));
  if (!r) return;
  S.board = r;
  const all = r.columns.flatMap((c) => c.issues);
  fillPeopleFor($("#board-reporter"), peopleOf(all, "reporter"));
  fillPeopleFor($("#board-assignee"), peopleOf(all, "assignee"));
  $("#sprint-name").replaceChildren(ico(r.boardType === "kanban" ? "board" : "sprint", 12), r.boardType === "kanban"
    ? `Kanban${r.board?.name ? ` · ${r.board.name}` : ""}`
    : r.sprint ? `${r.sprint.name}${r.sprint.endDate ? ` · fin ${String(r.sprint.endDate).slice(0, 10)}` : ""}` : "Sin sprint activo");
  renderBoard();
}

function renderBoard() {
  const r = S.board;
  if (!r) return;
  updateSelection();
  if (!r.columns.length) { $("#columns").replaceChildren(emptyState("board", "Tablero vacío", r.message || "El tablero no tiene issues.")); return; }
  const q = $("#board-filter").value.trim().toLowerCase();
  const fr = $("#board-reporter").value, fa = $("#board-assignee").value;
  const match = (i) => matchPerson(i, "reporter", fr) && matchPerson(i, "assignee", fa) &&
    (!q || i.key.toLowerCase().includes(q) || i.summary.toLowerCase().includes(q) || (i.assignee?.name || "").toLowerCase().includes(q));
  $("#columns").replaceChildren(...r.columns.map((col) => {
    const list = col.issues.filter(match);
    const sp = list.reduce((a, i) => a + (Number(i.storyPoints) || 0), 0);
    const cards = h("div", { class: "cards" }, list.length ? list.map((i) => {
      const card = h("div", { class: "card" + (S.im?.key === i.key ? " sel" : ""), tabindex: "0", draggable: "true", "data-key": i.key, role: "button", "aria-label": `${i.key} ${i.summary}`,
        ondragstart: (e) => { e.dataTransfer.setData("text/plain", i.key); card.classList.add("dragging"); },
        ondragend: () => card.classList.remove("dragging"),
        onclick: () => openIssue(i.key), onkeydown: (e) => { if (e.key === "Enter") { e.preventDefault(); openIssue(i.key); } } },
        h("div", { class: "row", style: "gap:6px;align-items:flex-start" }, h("span", { onclick: (e) => e.stopPropagation() }, selBox(i.key)), h("div", { class: "ttl grow" }, i.summary), aiBadge(i.key)),
        i.parent?.isEpic ? h("span", { class: "chip", style: "align-self:flex-start;color:#a78bfa;max-width:100%;overflow:hidden;text-overflow:ellipsis" }, ico("epic", 10), i.parent.summary || i.parent.key) : null,
        h("div", { class: "ft" }, typeBadge(i), h("span", { class: "k" }, i.key), prioBadge(i.priority), h("span", { class: "grow" }), spBadge(i.storyPoints), avatar(i.assignee?.name)));
      return card;
    }) : h("div", { class: "muted", style: "font-size:12px;text-align:center;padding:16px 0" }, "Sin tarjetas"));
    const el = h("div", { class: "col" },
      h("div", { class: "col-head" }, h("span", { class: `bar ${col.category || ""}` }), h("span", { class: "grow" }, col.status), h("span", { class: "chip" }, list.length), sp ? h("span", { class: "chip" }, `${sp} SP`) : null), cards);
    el.addEventListener("dragover", (e) => { e.preventDefault(); el.classList.add("over"); });
    el.addEventListener("dragleave", (e) => { if (!el.contains(e.relatedTarget)) el.classList.remove("over"); });
    el.addEventListener("drop", async (e) => {
      e.preventDefault();
      el.classList.remove("over");
      const key = e.dataTransfer.getData("text/plain");
      if (key) await moveCard(key, col.status, col.statusIds);
    });
    return el;
  }));
}

async function moveCard(key, status, statusIds) {
  const r = await run(() => api("GET", `/api/issue/${key}/transitions`));
  if (!r) return;
  const t = r.transitions.find((x) => (statusIds && x.to.id && statusIds.includes(String(x.to.id))) || x.to.name.toLowerCase() === status.toLowerCase());
  if (!t) return toast(`${key}: no hay transición disponible a «${status}»`, true);
  if (!(await confirmBox("Mover tarjeta", `${key}: «${t.name}» → ${status}`))) return;
  await run(() => api("POST", `/api/issue/${key}/transition`, { transition: t.id }), (x) => `${key}: ${x.status}`);
  loadSprint();
}

// ── Navegación, deep links y atajos ──────────────────────────────────────────

function setHash(h2) { const v = `#${h2}`; if (location.hash !== v) history.replaceState(null, "", v); }
function clearHash() {
  const v = S.fm && !S.fm.m.closed ? `#file/${encodeURIComponent(S.fm.path)}` : S.im && !S.im.m.closed ? `#issue/${S.im.key}` : `#${S.view}`;
  history.replaceState(null, "", v);
}

async function route() {
  const hash = decodeURIComponent(location.hash.slice(1));
  let m;
  if ((m = /^issue\/([A-Za-z][A-Za-z0-9_]*-\d+)$/.exec(hash))) { if (S.im?.key !== m[1]) openIssue(m[1].toUpperCase()); }
  else if ((m = /^file\/(.+\.md)$/.exec(hash))) { if (S.fm?.path !== m[1]) openFile(m[1]); }
  else if (/^(mirror|backlog|board|config)$/.test(hash) && hash !== S.view) switchView(hash);
}

function switchView(view) {
  S.view = view;
  for (const b of $$("#tabs button")) { const on = b.dataset.view === view; b.classList.toggle("on", on); b.setAttribute("aria-selected", String(on)); }
  for (const v of ["mirror", "backlog", "board", "config"]) $(`#view-${v}`).classList.toggle("hidden", v !== view);
  $("#board-wrap").classList.toggle("hidden", view !== "board");
  if (!modals.length) history.replaceState(null, "", `#${view}`);
  store.set("view", view);
  refreshView();
}

async function refreshView() {
  await loadProposals();
  if (S.view === "config") await loadRules();
  else if (S.view === "mirror") await loadTree();
  else if (S.view === "backlog") await loadBacklog();
  else await loadBoards();
}

function navItems() {
  const sel = S.view === "mirror" ? "#tree .node" : S.view === "backlog" ? "#backlog-body tr.it" : "#columns .card";
  return $$(sel).filter((el) => el.offsetParent !== null);
}

function onKey(e) {
  const t = e.target;
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable;
  if (e.key === "Escape") {
    if (modals.length) { e.preventDefault(); modals[modals.length - 1].close(); return; }
    if (typing) t.blur();
    return;
  }
  if (modals.length || typing || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === "/") {
    e.preventDefault();
    const s = S.view === "mirror" ? $("#tree-filter") : S.view === "backlog" ? $("#filters [name=text]") : $("#board-filter");
    s?.focus(); s?.select?.();
  } else if (e.key === "j" || e.key === "k") {
    const items = navItems();
    if (!items.length) return;
    e.preventDefault();
    const idx = items.indexOf(document.activeElement);
    const next = idx < 0 ? 0 : Math.max(0, Math.min(items.length - 1, idx + (e.key === "j" ? 1 : -1)));
    items[next].focus();
    items[next].scrollIntoView({ block: "nearest" });
  } else if (/^[1-4]$/.test(e.key)) switchView(["mirror", "backlog", "board", "config"][Number(e.key) - 1]);
}

function bind() {
  for (const b of $$("#tabs button")) b.addEventListener("click", () => switchView(b.dataset.view));
  $("#project-btn").addEventListener("click", pickProject);
  $("#btn-fav").addEventListener("click", () => S.project && toggleFavorite(S.project));
  $("#btn-login").addEventListener("click", async () => {
    const r = await run(() => api("POST", "/api/login"));
    if (r) toast(r.message);
    const poll = setInterval(async () => { if (await checkSession()) { clearInterval(poll); S.projects = null; S.boardsCache = {}; fetchProjects().then(renderProjectButton).catch(() => undefined); refreshView(); } }, 4000);
    setTimeout(() => clearInterval(poll), 5 * 60 * 1000);
  });
  let treeT;
  $("#tree-filter").addEventListener("input", () => { clearTimeout(treeT); treeT = setTimeout(renderTree, 150); });
  for (const id of ["#tree-reporter", "#tree-assignee", "#tree-status", "#tree-origin"]) $(id).addEventListener("change", renderTree);
  $("#mirror-board").addEventListener("change", (e) => onMirrorBoard(e.target.value));
  for (const id of ["#board-reporter", "#board-assignee"]) $(id).addEventListener("change", renderBoard);
  for (const f of ["assignee", "reporter"]) $(`#filters [name=${f}]`).addEventListener("change", () => loadBacklog());
  $("#btn-expand").addEventListener("click", toggleAll);
  $("#btn-pull").addEventListener("click", () => pull());
  $("#btn-push-all").addEventListener("click", () => push());
  $("#filters").addEventListener("submit", (e) => { e.preventDefault(); loadBacklog(); });
  for (const b of $$("#group-by button")) {
    b.classList.toggle("on", b.dataset.g === S.group);
    b.addEventListener("click", () => { S.group = b.dataset.g; store.set("group", S.group); for (const x of $$("#group-by button")) x.classList.toggle("on", x === b); renderBacklog(); });
  }
  $("#btn-create").addEventListener("click", createIssue);
  for (const b of $$(".ai-bulk")) b.addEventListener("click", () => bulkAi([...S.sel], () => {
    S.sel.clear();
    updateSelection();
    if (S.view === "backlog") renderBacklog(); else if (S.view === "board") renderBoard();
  }));
  $("#btn-mirror-ai").addEventListener("click", () => bulkAi([...S.mirrorSel], () => { S.mirrorSel.clear(); updateMirrorSel(); renderTree(); }));
  $("#btn-mirror-gen").addEventListener("click", () => generateWithAtalaya([...S.mirrorSel], () => { S.mirrorSel.clear(); updateMirrorSel(); renderTree(); }));
  $("#mirror-view").addEventListener("change", (e) => onViewBoard(e.target.value));
  $("#btn-rules-help").addEventListener("click", rulesHelp);
  $("#btn-rule-new").addEventListener("click", () => newRule());
  $("#tree-ai-only").addEventListener("change", (e) => { S.aiOnly = e.target.checked; renderTree(); });
  $("#sel-all")?.addEventListener("change", (e) => toggleAllVisible(e.target.checked));
  $("#board").addEventListener("change", async () => { await run(() => saveConfig({ board: Number($("#board").value) })); loadSprint(); });
  $("#board-filter").addEventListener("input", renderBoard);
  $("#btn-board-reload").addEventListener("click", loadSprint);
  $("#saved-filter").addEventListener("change", applySavedFilter);
  $("#btn-save-filter").addEventListener("click", saveCurrentFilter);
  $("#btn-notif").addEventListener("click", showNotifications);
  document.addEventListener("keydown", onKey);
  addEventListener("hashchange", route);
}

(async function init() {
  initTheme();
  hydrateIcons();
  bind();
  await run(loadConfig);
  const valid = await checkSession();
  if (valid) fetchProjects().then(renderProjectButton).catch(() => undefined);
  if (valid) { loadFilters(); pollNotifications(); setInterval(pollNotifications, 5 * 60 * 1000); }
  const hash = location.hash.slice(1);
  const initial = /^(mirror|backlog|board|config)$/.test(hash) ? hash : store.get("view", "mirror");
  if (initial !== "mirror") switchView(initial); else { $("#board-wrap").classList.add("hidden"); await refreshView(); }
  if (/^(issue|file)\//.test(hash)) route();
  if (!S.project && valid) pickProject();
})();
