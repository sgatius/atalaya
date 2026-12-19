// atalaya-notes — pantalla web del cuaderno. Sin dependencias: contenteditable + execCommand.
"use strict";

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const AUTOSAVE_MS = 2000;

async function api(method, url, body, raw) {
  const opts = { method, headers: {} };
  if (raw) { opts.body = raw; opts.headers["Content-Type"] = "application/octet-stream"; }
  else if (body !== undefined) { opts.body = JSON.stringify(body); opts.headers["Content-Type"] = "application/json"; }
  const r = await fetch(url, opts);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
  return data;
}
const q = (p) => `path=${encodeURIComponent(p)}`;

let toastTimer;
function toast(msg, err = false) {
  const t = $("#toast");
  t.textContent = msg; t.className = err ? "err" : ""; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), err ? 5000 : 2500);
}
const fail = (e) => toast(e.message || String(e), true);

// ---------------------------------------------------------------- estado
const state = {
  info: null,
  tree: [],
  current: null,      // ruta de la nota abierta
  folder: "",         // carpeta seleccionada (destino de «nueva nota/carpeta»)
  dirty: false,
  saving: false,
  lastSaved: null,
  expanded: new Set(JSON.parse(localStorage.getItem("atalaya-notes:expanded") || "[]")),
};
const editor = $("#editor");
const saveExpanded = () => localStorage.setItem("atalaya-notes:expanded", JSON.stringify([...state.expanded]));
const baseName = (p) => p.split("/").pop();
const dirName = (p) => p.split("/").slice(0, -1).join("/");

// ---------------------------------------------------------------- árbol
async function loadTree() {
  state.tree = (await api("GET", "/api/tree")).tree;
  renderTree();
}

function renderTree() {
  const box = $("#tree");
  box.innerHTML = "";
  const root = document.createElement("div");
  root.className = "root-drop" + (state.folder === "" ? " sel" : "");
  root.textContent = "📒 Raíz del cuaderno";
  root.onclick = () => { state.folder = ""; renderTree(); };
  dropTarget(root, "");
  box.appendChild(root);
  box.appendChild(renderNodes(state.tree));
}

function renderNodes(nodes) {
  const wrap = document.createElement("div");
  for (const n of nodes) {
    const el = document.createElement("div");
    el.className = "node";
    el.draggable = true;
    el.ondragstart = (e) => {
      e.stopPropagation();
      dragging = n.path;
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", n.path);
      el.classList.add("dragging");
    };
    el.ondragend = () => { dragging = null; el.classList.remove("dragging"); };
    const open = state.expanded.has(n.path);
    if (n.type === "folder") {
      if (state.folder === n.path) el.classList.add("sel");
      el.innerHTML = `<span>${open ? "📂" : "📁"}</span><span class="name"></span><span class="acts"><button title="Nueva nota dentro">＋📝</button><button title="Nueva subcarpeta dentro">＋📁</button><button title="Renombrar / mover">✎</button><button title="A la papelera">🗑</button></span>`;
      el.querySelector(".name").textContent = n.name;
      el.onclick = () => {
        state.folder = n.path;
        open ? state.expanded.delete(n.path) : state.expanded.add(n.path);
        saveExpanded(); renderTree();
      };
      const [bNew, bSub, bRen, bDel] = el.querySelectorAll(".acts button");
      bNew.onclick = (e) => { e.stopPropagation(); state.folder = n.path; newNote(); };
      bSub.onclick = (e) => { e.stopPropagation(); state.folder = n.path; newFolder(); };
      bRen.onclick = (e) => { e.stopPropagation(); renameEntry(n.path, true); };
      bDel.onclick = (e) => { e.stopPropagation(); trashEntry(n.path, true); };
      dropTarget(el, n.path);
      wrap.appendChild(el);
      if (open) {
        const kids = renderNodes(n.children || []);
        kids.className = "kids";
        wrap.appendChild(kids);
      }
    } else {
      if (state.current === n.path) el.classList.add("active");
      el.innerHTML = `<span>📝</span><span class="name"></span><span class="acts"><button title="Renombrar / mover">✎</button><button title="A la papelera">🗑</button></span>`;
      el.querySelector(".name").textContent = n.name;
      el.title = `Modificada ${new Date(n.mtime).toLocaleString()}`;
      el.onclick = () => openNote(n.path);
      const [bRen, bDel] = el.querySelectorAll(".acts button");
      bRen.onclick = (e) => { e.stopPropagation(); renameEntry(n.path, false); };
      bDel.onclick = (e) => { e.stopPropagation(); trashEntry(n.path, false); };
      wrap.appendChild(el);
    }
  }
  return wrap;
}

/** Arrastrar una nota/carpeta sobre una carpeta (o sobre «Raíz») la mueve allí. */
let dragging = null;
const canDrop = (from, folder) => from && from !== folder && !folder.startsWith(from + "/") && dirName(from) !== folder;
function dropTarget(el, folder) {
  el.ondragover = (e) => {
    if (!dragging || !canDrop(dragging, folder)) return;
    e.preventDefault(); e.stopPropagation();
    e.dataTransfer.dropEffect = "move";
    el.classList.add("drop");
  };
  el.ondragleave = () => el.classList.remove("drop");
  el.ondrop = async (e) => {
    e.preventDefault(); e.stopPropagation(); el.classList.remove("drop");
    const from = dragging || e.dataTransfer.getData("text/plain");
    dragging = null;
    if (!canDrop(from, folder)) return;
    if (folder) state.expanded.add(folder);
    saveExpanded();
    await moveEntry(from, folder ? `${folder}/${baseName(from)}` : baseName(from));
  };
}

async function moveEntry(from, to) {
  try {
    if (state.current && (state.current === from || state.current.startsWith(from + "/"))) await flush();
    const r = await api("POST", "/api/rename", { from, to });
    if (state.current === from) setCurrent(r.path);
    else if (state.current && state.current.startsWith(from + "/")) setCurrent(r.path + state.current.slice(from.length));
    await loadTree();
  } catch (e) { fail(e); }
}

async function renameEntry(p, isFolder) {
  const to = await askText({ title: isFolder ? "Renombrar carpeta" : "Renombrar nota", label: "Nuevo nombre o ruta (usa «/» para moverla):", value: p, okText: "Renombrar" });
  if (to && to.trim() && to.trim() !== p) await moveEntry(p, to.trim());
}

async function trashEntry(p, isFolder) {
  if (!(await askConfirm({ title: "Enviar a la papelera", message: `¿Enviar ${isFolder ? "la carpeta «" + p + "» y todo su contenido" : "la nota «" + p + "»"} a la papelera?\nPodrás restaurarla durante ${state.info?.trashDays ?? 7} días.`, okText: "Enviar a la papelera", danger: true }))) return;
  try {
    if (state.current && (state.current === p || state.current.startsWith(p + "/"))) { await flush(); closeNote(); }
    await api("DELETE", `/api/entry?${q(p)}`);
    toast("Enviado a la papelera");
    await loadTree();
  } catch (e) { fail(e); }
}

async function newFolder() {
  const name = await askText({ title: "Nueva carpeta", label: `Nombre de la carpeta nueva${state.folder ? ` (dentro de «${state.folder}»)` : ""}:`, okText: "Crear" });
  if (!name || !name.trim()) return;
  const p = state.folder ? `${state.folder}/${name.trim()}` : name.trim();
  try {
    await api("POST", `/api/folder?${q(p)}`);
    if (state.folder) state.expanded.add(state.folder);
    state.folder = p; state.expanded.add(p); saveExpanded();
    await loadTree();
  } catch (e) { fail(e); }
}

// ---------------------------------------------------------------- nota
function setCurrent(p) {
  state.current = p;
  localStorage.setItem("atalaya-notes:last", p || "");
  $("#title").value = p ? baseName(p) : "";
  $("#crumbs").textContent = p && dirName(p) ? dirName(p).split("/").join(" › ") + " ›" : "";
}

async function openNote(p) {
  try {
    await flush();
    const n = await api("GET", `/api/note?${q(p)}`);
    setCurrent(n.path);
    editor.innerHTML = n.html;
    state.dirty = false; state.lastSaved = new Date(n.mtime);
    // Expande sus carpetas para verla en el árbol
    const parts = n.path.split("/");
    for (let i = 1; i < parts.length; i++) state.expanded.add(parts.slice(0, i).join("/"));
    saveExpanded();
    state.folder = dirName(n.path);
    $("#empty").hidden = true; $("#note").hidden = false;
    renderSaveState(); renderTree();
  } catch (e) { fail(e); }
}

function closeNote() {
  setCurrent(null);
  editor.innerHTML = "";
  state.dirty = false;
  $("#note").hidden = true; $("#empty").hidden = false;
}

/** Nueva nota: se crea ya con nombre de borrador para que el autoguardado tenga dónde escribir. */
async function newNote() {
  try {
    await flush();
    const r = await api("POST", "/api/note", { folder: state.folder });
    if (state.folder) state.expanded.add(state.folder);
    await loadTree();
    await openNote(r.path);
    $("#title").select(); $("#title").focus();
  } catch (e) { fail(e); }
}

async function save() {
  if (!state.current || !state.dirty || state.saving) return;
  state.saving = true; state.dirty = false; renderSaveState();
  try {
    await api("PUT", `/api/note?${q(state.current)}`, { html: editor.innerHTML });
    state.lastSaved = new Date();
  } catch (e) { state.dirty = true; fail(e); }
  finally { state.saving = false; renderSaveState(); }
}

/** Guarda ya lo pendiente (antes de cambiar de nota, renombrar, etc.). */
async function flush() {
  while (state.saving) await new Promise((r) => setTimeout(r, 50));
  await save();
}

function renderSaveState() {
  const el = $("#save-state");
  if (state.saving) el.textContent = "Guardando…";
  else if (state.dirty) el.textContent = "Cambios sin guardar";
  else el.textContent = state.lastSaved ? `Guardado ${state.lastSaved.toLocaleTimeString()}` : "";
}

function markDirty() { state.dirty = true; renderSaveState(); }
setInterval(save, AUTOSAVE_MS);
window.addEventListener("pagehide", () => {
  if (state.current && state.dirty) {
    fetch(`/api/note?${q(state.current)}`, { method: "PUT", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ html: editor.innerHTML }) });
  }
});

async function renameFromTitle() {
  const name = $("#title").value.trim().replace(/\//g, "-");
  if (!state.current || !name || name === baseName(state.current)) { $("#title").value = state.current ? baseName(state.current) : ""; return; }
  const dir = dirName(state.current);
  await moveEntry(state.current, dir ? `${dir}/${name}` : name);
  setCurrent(state.current);
}

// ---------------------------------------------------------------- edición
let savedRange = null;
document.addEventListener("selectionchange", () => {
  const s = getSelection();
  if (s.rangeCount && editor.contains(s.anchorNode)) savedRange = s.getRangeAt(0).cloneRange();
});
function restoreRange() {
  editor.focus();
  if (savedRange) { const s = getSelection(); s.removeAllRanges(); s.addRange(savedRange); }
}
function exec(cmd, val = null) {
  restoreRange();
  document.execCommand("styleWithCSS", false, cmd === "hiliteColor" || cmd === "foreColor");
  document.execCommand(cmd, false, val);
  markDirty();
}
function insertHtml(html) { restoreRange(); document.execCommand("insertHTML", false, html); markDirty(); }
function selectedText() { const s = getSelection(); return s.rangeCount && editor.contains(s.anchorNode) ? s.toString() : ""; }

$("#toolbar").addEventListener("mousedown", (e) => { if (e.target.closest("button")) e.preventDefault(); });
$("#toolbar").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-cmd]");
  if (!b) return;
  const cmd = b.dataset.cmd;
  const actions = {
    link: async () => {
      const hadText = !!selectedText(), range = snapshotRange();
      const url = await askText({ title: "Insertar enlace", label: "URL del enlace:", value: "https://", okText: "Insertar" });
      reapplyRange(range);
      if (url && /^(https?:|mailto:|#)/i.test(url.trim())) {
        if (hadText) exec("createLink", url.trim());
        else insertHtml(`<a href="${esc(url.trim())}" target="_blank" rel="noopener">${esc(url.trim())}</a>`);
      }
    },
    code: () => { const t = selectedText(); insertHtml(`<code>${esc(t || "código")}</code>&nbsp;`); },
    checklist: () => insertHtml(`<ul class="checklist"><li>${esc(selectedText()) || "Tarea"}</li></ul><p><br></p>`),
    hr: () => insertHtml("<hr><p><br></p>"),
    table: async () => {
      const range = snapshotRange();
      const spec = await askText({ title: "Insertar tabla", label: "Tamaño de la tabla (filas x columnas):", value: "3x3", okText: "Insertar" });
      reapplyRange(range);
      const m = /^(\d+)\s*[x×]\s*(\d+)$/i.exec(spec || "");
      if (!m) return;
      const rows = Math.min(+m[1], 50), cols = Math.min(+m[2], 12);
      const tr = (tag) => `<tr>${`<${tag}><br></${tag}>`.repeat(cols)}</tr>`;
      insertHtml(`<table><thead>${tr("th")}</thead><tbody>${tr("td").repeat(Math.max(rows - 1, 1))}</tbody></table><p><br></p>`);
    },
    box: () => showBoxPicker(b),
    emoji: () => showEmojiPicker(b),
    image: () => mediaDialog("image"),
    video: () => mediaDialog("video"),
    excalidraw: () => excalidrawDialog(),
  };
  if (actions[cmd]) actions[cmd]();
  else exec(cmd);
});

$("#sel-block").addEventListener("change", (e) => { exec("formatBlock", e.target.value); e.target.value = "p"; });
$("#sel-size").addEventListener("change", (e) => { if (e.target.value) exec("fontSize", e.target.value); e.target.value = ""; });
$("#in-color").addEventListener("input", (e) => exec("foreColor", e.target.value));
$("#in-hl").addEventListener("input", (e) => exec("hiliteColor", e.target.value));

// Márgenes laterales (preferencia del usuario, recordada en este navegador)
function applyMargin(v) {
  editor.classList.remove("m-medium", "m-small");
  if (v === "medium" || v === "small") editor.classList.add("m-" + v);
  $("#sel-margin").value = v;
  localStorage.setItem("atalaya-notes:margin", v);
}
$("#sel-margin").addEventListener("change", (e) => applyMargin(e.target.value));
applyMargin(localStorage.getItem("atalaya-notes:margin") || "large");

editor.addEventListener("input", markDirty);
editor.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); state.dirty = true; save(); }
});
// Casillas de la lista de tareas
editor.addEventListener("click", (e) => {
  const li = e.target.closest("ul.checklist > li");
  if (li && e.offsetX < 24) { li.classList.toggle("done"); markDirty(); }
});

// Botones de estado del toolbar (negrita, etc.)
document.addEventListener("selectionchange", () => {
  for (const b of document.querySelectorAll("#toolbar button[data-cmd]")) {
    const c = b.dataset.cmd;
    if (["bold", "italic", "underline", "strikeThrough", "insertUnorderedList", "insertOrderedList"].includes(c)) {
      try { b.classList.toggle("on", document.queryCommandState(c)); } catch { /* sin estado */ }
    }
  }
});

// ---------------------------------------------------------------- flotantes
const pop = $("#pop");
function showPop(anchor, html) {
  pop.innerHTML = html; pop.hidden = false;
  const r = anchor.getBoundingClientRect();
  pop.style.left = Math.min(r.left, innerWidth - pop.offsetWidth - 8) + "px";
  pop.style.top = r.bottom + 4 + "px";
}
document.addEventListener("mousedown", (e) => { if (!pop.hidden && !pop.contains(e.target) && !e.target.closest("#toolbar")) pop.hidden = true; });

const BOXES = [["info", "ℹ️ Información"], ["ok", "✅ Correcto"], ["warn", "⚠️ Aviso"], ["danger", "⛔ Importante"], ["note", "💡 Idea"], ["plain", "▢ Recuadro simple"]];
function showBoxPicker(anchor) {
  showPop(anchor, `<div class="box-pick">${BOXES.map(([k, l]) => `<button class="box-${k}" data-box="${k}">${l}</button>`).join("")}</div>`);
  // reutiliza los colores de las cajas del editor
  for (const b of pop.querySelectorAll("button")) { const probe = document.createElement("div"); probe.className = `box box-${b.dataset.box}`; editor.appendChild(probe); const cs = getComputedStyle(probe); b.style.background = cs.backgroundColor; b.style.borderColor = cs.borderLeftColor; b.style.color = cs.color; probe.remove(); }
  pop.onmousedown = (e) => e.preventDefault();
  pop.onclick = (e) => {
    const k = e.target.closest("[data-box]")?.dataset.box;
    if (!k) return;
    pop.hidden = true;
    const t = selectedText();
    insertHtml(`<div class="box box-${k}"><p>${t ? esc(t) : "Escribe aquí…"}</p></div><p><br></p>`);
  };
}

const EMOJIS = {
  "Caras": "😀 😃 😄 😁 😆 😅 😂 🤣 🙂 😉 😊 😇 🥰 😍 🤩 😘 😋 😜 🤔 🤨 😐 😑 😶 🙄 😏 😬 😌 😴 😷 🤯 🥳 😎 🤓 😕 😟 😮 😲 😳 🥺 😢 😭 😱 😤 😡 🤬",
  "Gestos": "👍 👎 👌 ✌️ 🤞 🤟 👏 🙌 🙏 💪 👀 🧠 👋 ✋ 👉 👈 👆 👇 ☝️ 🤝",
  "Símbolos": "✅ ☑️ ✔️ ❌ ❎ ⚠️ ⛔ 🚫 ❗ ❓ 💡 🔥 ⭐ 🌟 ✨ 💯 ❤️ 🧡 💛 💚 💙 💜 🖤 🔴 🟠 🟡 🟢 🔵 🟣 ⚫ ⚪ 🔺 🔻 ➡️ ⬅️ ⬆️ ⬇️ 🔁 🔄",
  "Trabajo": "📌 📍 📎 🖇️ 📝 ✏️ 🖊️ 📒 📓 📔 📚 📖 🗂️ 📁 📂 🗃️ 📅 📆 🗓️ ⏰ ⏳ 🕒 📊 📈 📉 📋 🧾 💼 🏷️ 🔖 🔍 🔎 🔒 🔓 🔑 🛠️ 🔧 🔨 ⚙️ 🧪 🐛 🚀 🎯 🏁 💬 💭 📣 📢 📧 📞 💻 🖥️ ⌨️ 🖱️ 🗄️ ☁️",
  "Otros": "☕ 🍕 🍺 🎉 🎁 🏆 🥇 🎵 🎨 📷 🎬 🌍 🌞 🌙 ⛅ 🌧️ ❄️ 🌱 🌳 🌸 🐶 🐱 🦊 🐼 🦄",
};
function showEmojiPicker(anchor) {
  showPop(anchor, `<div class="emoji-grid">${Object.entries(EMOJIS).map(([cat, list]) => `<div class="emoji-cat">${cat}</div>${list.split(" ").map((e) => `<button>${e}</button>`).join("")}`).join("")}</div>`);
  pop.onmousedown = (e) => e.preventDefault();
  pop.onclick = (e) => { const b = e.target.closest("button"); if (b) insertHtml(b.textContent); };
}

// ---------------------------------------------------------------- modal
function openModal(title, html, wide = false) {
  $("#modal-title").textContent = title;
  $("#modal-body").innerHTML = html;
  $("#modal").className = wide ? "wide" : "";
  $("#modal-back").hidden = false;
  return $("#modal-body");
}
let onModalClose = null;
async function closeModal() {
  const fn = onModalClose; onModalClose = null;
  if (fn) await fn();
  $("#modal-back").hidden = true;
  $("#modal-body").innerHTML = "";
}
$("#modal-close").onclick = closeModal;
$("#modal-back").addEventListener("mousedown", (e) => { if (e.target.id === "modal-back" && !$("#modal").classList.contains("wide")) closeModal(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#modal-back").hidden && !document.querySelector(".ask-back")) closeModal(); });

// Diálogos propios (sustituyen a prompt/confirm del navegador). Se apilan sobre el modal principal.
function snapshotRange() {
  const s = getSelection();
  if (s.rangeCount && editor.contains(s.anchorNode)) savedRange = s.getRangeAt(0).cloneRange();
  return savedRange ? savedRange.cloneRange() : null;
}
function reapplyRange(range) {
  if (!range) return;
  savedRange = range; editor.focus();
  const s = getSelection(); s.removeAllRanges(); s.addRange(range);
}
function askDialog({ title, message = "", label = "", value, input = false, okText = "Aceptar", cancelText = "Cancelar", danger = false }) {
  return new Promise((resolve) => {
    const prev = document.activeElement;
    const back = document.createElement("div");
    back.className = "ask-back";
    back.innerHTML = `<div class="ask" role="dialog" aria-modal="true" aria-labelledby="ask-title">
      <header><b id="ask-title"></b><span class="grow"></span><button class="icon" data-x title="Cancelar">✕</button></header>
      <div class="ask-body">${message ? `<p class="ask-msg"></p>` : ""}${input ? `<label class="ask-label"><span></span><input type="text"></label>` : ""}</div>
      <footer><button class="btn" data-x></button><button class="btn ${danger ? "danger-solid" : "primary"}" data-ok></button></footer></div>`;
    back.querySelector("#ask-title").textContent = title;
    if (message) back.querySelector(".ask-msg").textContent = message;
    const inp = back.querySelector("input");
    if (inp) { back.querySelector(".ask-label span").textContent = label; inp.value = value ?? ""; }
    back.querySelector("footer [data-x]").textContent = cancelText;
    back.querySelector("[data-ok]").textContent = okText;
    const done = (v) => { document.removeEventListener("keydown", onKey, true); back.remove(); if (prev && prev.focus && prev !== editor) prev.focus(); resolve(v); };
    const ok = () => done(input ? inp.value : true);
    const cancel = () => done(input ? null : false);
    const onKey = (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cancel(); }
      else if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); e.stopPropagation(); ok(); }
    };
    document.addEventListener("keydown", onKey, true);
    back.addEventListener("mousedown", (e) => { if (e.target === back) cancel(); });
    back.querySelectorAll("[data-x]").forEach((b) => (b.onclick = cancel));
    back.querySelector("[data-ok]").onclick = ok;
    document.body.appendChild(back);
    if (inp) { inp.focus(); inp.select(); } else back.querySelector(danger ? "footer [data-x]" : "[data-ok]").focus();
  });
}
const askText = (o) => askDialog({ ...o, input: true });
const askConfirm = (o) => askDialog(o);

// ---------------------------------------------------------------- imágenes y vídeos
async function uploadFile(file) {
  const ext = (file.name.split(".").pop() || file.type.split("/").pop() || "bin").toLowerCase();
  toast(`Subiendo ${file.name || "fichero"}…`);
  return (await api("POST", `/api/asset?ext=${encodeURIComponent(ext)}`, undefined, file)).url;
}
const mediaHtml = (kind, url) => kind === "image"
  ? `<img src="${esc(url)}" alt="" style="width:75%">`
  : `<video src="${esc(url)}" controls preload="metadata" style="width:75%"></video>`;

function mediaDialog(kind) {
  const label = kind === "image" ? "imagen" : "vídeo";
  const body = openModal(`Insertar ${label}`, `
    <button class="btn primary" id="m-file">📂 Elegir fichero…</button>
    <div class="dim">o pega la URL de ${kind === "image" ? "una imagen" : "un vídeo (mp4/webm)"}:</div>
    <div class="field"><input id="m-url" placeholder="https://…"><button class="btn" id="m-ok">Insertar</button></div>`);
  body.querySelector("#m-file").onclick = () => { closeModal(); $(kind === "image" ? "#file-image" : "#file-video").click(); };
  body.querySelector("#m-ok").onclick = () => {
    const url = body.querySelector("#m-url").value.trim();
    if (!/^https?:\/\//i.test(url)) return toast("URL no válida", true);
    closeModal(); insertHtml(mediaHtml(kind, url) + "<p><br></p>");
  };
}
for (const [id, kind] of [["#file-image", "image"], ["#file-video", "video"]]) {
  $(id).addEventListener("change", async (e) => {
    const f = e.target.files[0]; e.target.value = "";
    if (!f) return;
    try { insertHtml(mediaHtml(kind, await uploadFile(f)) + "<p><br></p>"); } catch (err) { fail(err); }
  });
}
async function insertFiles(files) {
  for (const f of files) {
    const kind = f.type.startsWith("image/") ? "image" : f.type.startsWith("video/") ? "video" : null;
    if (!kind) { toast(`Tipo no soportado: ${f.name}`, true); continue; }
    try { insertHtml(mediaHtml(kind, await uploadFile(f)) + "<p><br></p>"); } catch (err) { fail(err); }
  }
}
editor.addEventListener("paste", (e) => {
  const files = [...(e.clipboardData?.files || [])];
  if (files.length) { e.preventDefault(); insertFiles(files); }
});
editor.addEventListener("drop", (e) => {
  const files = [...(e.dataTransfer?.files || [])];
  if (!files.length) return;
  e.preventDefault();
  const pos = document.caretRangeFromPoint?.(e.clientX, e.clientY);
  if (pos) savedRange = pos;
  insertFiles(files);
});

// Barra de tamaño/edición al pulsar una imagen, vídeo o diagrama
const mediaBar = $("#media-bar");
let selMedia = null;
function selectMedia(el) {
  if (selMedia) selMedia.classList.remove("sel");
  selMedia = el;
  if (!el) { mediaBar.hidden = true; return; }
  el.classList.add("sel");
  mediaBar.querySelector('[data-act="edit"]').hidden = !el.dataset.excalidraw;
  mediaBar.hidden = false;
  const r = el.getBoundingClientRect();
  mediaBar.style.left = Math.max(8, r.left) + "px";
  mediaBar.style.top = Math.max(8, r.top - 36) + "px";
}
editor.addEventListener("click", (e) => {
  const m = e.target.closest("img, video");
  selectMedia(m && editor.contains(m) ? m : null);
});
editor.addEventListener("dblclick", (e) => {
  const img = e.target.closest("img[data-excalidraw]");
  if (img) editDiagram(img.dataset.excalidraw);
});
editor.addEventListener("scroll", () => selectMedia(null));
mediaBar.addEventListener("mousedown", (e) => e.preventDefault());
mediaBar.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b || !selMedia) return;
  if (b.dataset.w) { selMedia.style.width = b.dataset.w + "%"; markDirty(); selectMedia(selMedia); }
  else if (b.dataset.act === "remove") { (selMedia.closest("figure") || selMedia).remove(); selectMedia(null); markDirty(); }
  else if (b.dataset.act === "edit") editDiagram(selMedia.dataset.excalidraw);
});

// ---------------------------------------------------------------- Excalidraw
const svgUrl = (p) => `/api/excalidraw/svg?${q(p)}&t=${Date.now()}`;
const diagramHtml = (p) =>
  `<figure class="excalidraw" contenteditable="false"><img data-excalidraw="${esc(p)}" src="${svgUrl(p)}" alt="Diagrama ${esc(p)}" style="width:100%"><figcaption>✏️ ${esc(p)} · doble clic para editar</figcaption></figure><p><br></p>`;

async function excalidrawDialog() {
  let data;
  try { data = await api("GET", "/api/excalidraw/list"); } catch (e) { return fail(e); }
  const suggested = state.current ? `notas/${state.current}-${Date.now().toString(36).slice(-4)}` : "notas/diagrama";
  const body = openModal("Diagrama Excalidraw", `
    ${data.installed ? "" : `<div class="dim">⚠️ El plugin Excalidraw no está instalado: puedes insertar diagramas ya existentes, pero para dibujar o editar instálalo en Plugins → Market → Excalidraw.</div>`}
    <div class="field"><input id="x-new" value="${esc(suggested)}" ${data.installed ? "" : "disabled"}><button class="btn primary" id="x-create" ${data.installed ? "" : "disabled"}>＋ Nuevo diagrama</button></div>
    <div class="field"><input id="x-filter" placeholder="Filtrar diagramas existentes…"></div>
    <div class="list" id="x-list"></div>
    <div class="dim">Carpeta de diagramas: ${esc(data.root)}</div>`);
  const render = () => {
    const f = body.querySelector("#x-filter").value.toLowerCase();
    const items = data.diagrams.filter((d) => d.path.toLowerCase().includes(f));
    body.querySelector("#x-list").innerHTML = items.length
      ? items.map((d) => `<div class="row"><span>✏️</span><span class="grow">${esc(d.path)}</span><button class="btn" data-p="${esc(d.path)}">Insertar</button></div>`).join("")
      : `<div class="dim">Sin diagramas.</div>`;
  };
  render();
  body.querySelector("#x-filter").oninput = render;
  body.querySelector("#x-list").onclick = (e) => {
    const p = e.target.closest("[data-p]")?.dataset.p;
    if (p) { closeModal(); insertHtml(diagramHtml(p)); }
  };
  body.querySelector("#x-create").onclick = async () => {
    try {
      const r = await api("POST", "/api/excalidraw/create", { path: body.querySelector("#x-new").value.trim() });
      await closeModal();
      insertHtml(diagramHtml(r.path));
      await flush();
      editDiagram(r.path);
    } catch (e) { fail(e); }
  };
}

async function editDiagram(p) {
  let url;
  try { toast("Abriendo Excalidraw…"); url = (await api("POST", "/api/excalidraw/editor")).url; } catch (e) { return fail(e); }
  const body = openModal(`Editar diagrama · ${p}`, `<div class="dim">Se guarda solo. Al cerrar, la nota muestra el dibujo actualizado.</div><iframe src="${esc(url)}/?path=${encodeURIComponent(p + ".excalidraw")}" allow="clipboard-read; clipboard-write"></iframe>`, true);
  onModalClose = async () => {
    // Deja que el editor Excalidraw termine su autoguardado (≈1,5 s) antes de quitar el iframe.
    body.querySelector(".dim").textContent = "Guardando el diagrama…";
    await new Promise((r) => setTimeout(r, 2200));
    for (const img of editor.querySelectorAll("img[data-excalidraw]")) if (img.dataset.excalidraw === p) img.src = svgUrl(p);
    markDirty();
  };
}

// ---------------------------------------------------------------- historial
async function showHistory() {
  if (!state.current) return;
  await flush();
  let versions;
  try { versions = (await api("GET", `/api/history?${q(state.current)}`)).versions; } catch (e) { return fail(e); }
  const body = openModal(`Historial · ${state.current}`, versions.length
    ? `<div class="dim">Se guarda una versión como máximo cada minuto mientras escribes, y siempre antes de restaurar.</div>
       <div class="hist"><div class="list" id="h-list">${versions.map((v) => `<div class="row" data-id="${esc(v.id)}"><span class="grow">${esc(new Date(v.date).toLocaleString())}</span><span class="dim">${Math.ceil(v.size / 1024)} KB</span></div>`).join("")}</div>
       <div><div class="field" style="margin-bottom:8px"><span class="grow dim" id="h-sel">Elige una versión</span><button class="btn primary" id="h-restore" disabled>↩ Restaurar esta versión</button></div><div class="preview" id="h-preview"></div></div></div>`
    : `<div class="dim">Aún no hay versiones anteriores de esta nota.</div>`);
  if (!versions.length) return;
  let sel = null;
  body.querySelector("#h-list").onclick = async (e) => {
    const row = e.target.closest("[data-id]");
    if (!row) return;
    for (const r of body.querySelectorAll("#h-list .row")) r.classList.toggle("sel", r === row);
    sel = row.dataset.id;
    try {
      const { html } = await api("GET", `/api/version?${q(state.current)}&id=${encodeURIComponent(sel)}`);
      body.querySelector("#h-preview").innerHTML = html;
      body.querySelector("#h-sel").textContent = row.firstElementChild.textContent;
      body.querySelector("#h-restore").disabled = false;
    } catch (err) { fail(err); }
  };
  body.querySelector("#h-restore").onclick = async () => {
    if (!sel || !(await askConfirm({ title: "Restaurar versión", message: "¿Restaurar esta versión? La versión actual se conservará en el historial.", okText: "Restaurar" }))) return;
    try {
      const n = await api("POST", `/api/version/restore?${q(state.current)}&id=${encodeURIComponent(sel)}`);
      editor.innerHTML = n.html; state.dirty = false; state.lastSaved = new Date(); renderSaveState();
      await closeModal(); toast("Versión restaurada");
    } catch (e) { fail(e); }
  };
}

// ---------------------------------------------------------------- papelera
async function showTrash() {
  let data;
  try { data = await api("GET", "/api/trash"); } catch (e) { return fail(e); }
  const body = openModal("Papelera", `
    <div class="field"><span class="grow dim">Lo que lleva más de ${data.days} días se elimina automáticamente.</span>
    <button class="btn danger" id="t-empty" ${data.items.length ? "" : "disabled"}>Vaciar papelera</button></div>
    <div class="list">${data.items.length ? data.items.map((it) => `<div class="row"><span>${it.type === "folder" ? "📁" : "📝"}</span><span class="grow">${esc(it.path)}<br><span class="dim">Borrado ${esc(new Date(it.deletedAt).toLocaleString())} · se elimina ${esc(new Date(Date.parse(it.deletedAt) + data.days * 864e5).toLocaleDateString())}</span></span><button class="btn" data-r="${esc(it.id)}">↩ Restaurar</button><button class="btn danger" data-d="${esc(it.id)}" title="Eliminar definitivamente">✕</button></div>`).join("") : `<div class="dim">La papelera está vacía.</div>`}</div>`);
  body.onclick = async (e) => {
    const r = e.target.closest("[data-r]")?.dataset.r, d = e.target.closest("[data-d]")?.dataset.d;
    try {
      if (e.target.id === "t-empty") {
        if (!(await askConfirm({ title: "Vaciar papelera", message: "¿Vaciar la papelera? Se eliminará definitivamente todo su contenido.", okText: "Vaciar", danger: true }))) return;
        await api("POST", "/api/trash/empty");
      } else if (r) {
        const res = await api("POST", `/api/trash/restore?id=${encodeURIComponent(r)}`);
        toast(`Restaurado: ${res.path}`);
      } else if (d) {
        if (!(await askConfirm({ title: "Eliminar definitivamente", message: "¿Eliminar definitivamente? No se podrá recuperar.", okText: "Eliminar", danger: true }))) return;
        await api("DELETE", `/api/trash/item?id=${encodeURIComponent(d)}`);
      } else return;
      await loadTree(); await closeModal(); showTrash();
    } catch (err) { fail(err); }
  };
}

// ---------------------------------------------------------------- búsqueda
let searchTimer;
$("#search").addEventListener("input", (e) => {
  clearTimeout(searchTimer);
  const text = e.target.value.trim();
  const box = $("#search-results");
  if (!text) { box.hidden = true; return; }
  searchTimer = setTimeout(async () => {
    await flush();
    const { results } = await api("GET", `/api/search?q=${encodeURIComponent(text)}`).catch(() => ({ results: [] }));
    box.hidden = false;
    box.innerHTML = results.length ? results.map((r) => `<div class="res" data-p="${esc(r.path)}">📝 ${esc(r.path)}${r.snippet ? `<small>…${esc(r.snippet)}…</small>` : ""}</div>`).join("") : `<div class="dim" style="padding:4px 8px">Sin resultados</div>`;
  }, 250);
});
$("#search-results").addEventListener("click", (e) => { const p = e.target.closest("[data-p]")?.dataset.p; if (p) openNote(p); });

// ---------------------------------------------------------------- arranque
$("#btn-new-note").onclick = newNote;
$("#btn-empty-new").onclick = newNote;
$("#btn-new-folder").onclick = newFolder;
$("#btn-trash").onclick = showTrash;
$("#btn-history").onclick = showHistory;
$("#btn-delete").onclick = () => state.current && trashEntry(state.current, false);
$("#title").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); editor.focus(); } if (e.key === "Escape") { $("#title").value = baseName(state.current); editor.focus(); } });
$("#title").addEventListener("blur", renameFromTitle);

(async () => {
  try {
    state.info = await api("GET", "/api/info");
    $("#side-foot").textContent = `Notas en ${state.info.root}`;
    if (!state.info.excalidraw) $("#btn-excalidraw").title = "Diagrama Excalidraw (instala el plugin Excalidraw para dibujar)";
    await loadTree();
    const last = localStorage.getItem("atalaya-notes:last");
    if (last) await openNote(last).catch(() => undefined);
  } catch (e) { fail(e); }
})();
