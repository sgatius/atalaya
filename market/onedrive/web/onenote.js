// Vista de OneNote dentro de Microsoft 365 (solo lectura). Todo el texto se pinta con textContent: nada se interpreta como HTML.
const $ = (id) => document.getElementById(id);
const api = async (metodo, ruta, body) => {
  const r = await fetch(ruta, { method: metodo, headers: { "Content-Type": "application/json", "x-atalaya-onedrive": "1" }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "Error " + r.status);
  return j;
};
const el = (tag, texto, clase) => { const e = document.createElement(tag); if (texto !== undefined) e.textContent = texto; if (clase) e.className = clase; return e; };
let actual = null, cargado = false, antes = null;

function ver(vista) {
  const on = vista === "onenote";
  for (const b of document.querySelectorAll(".apps button")) { const esta = b.dataset.vista === vista; b.classList.toggle("on", esta); b.setAttribute("aria-pressed", String(esta)); }
  // La parte de OneDrive tiene sus propias secciones: se ocultan y se devuelven como estaban
  const otras = ["login", "browser"].map($).filter(Boolean);
  if (on) { antes ??= otras.map((s) => s.hidden); otras.forEach((s) => (s.hidden = true)); }
  else if (antes) { otras.forEach((s, i) => (s.hidden = antes[i])); antes = null; }
  $("onenote").hidden = !on;
  if (on && !cargado) cargar();
}
for (const b of document.querySelectorAll(".apps button")) b.onclick = () => ver(b.dataset.vista);
// Si OneDrive termina de comprobar su sesión mientras se mira OneNote, no debe reaparecer encima
new MutationObserver(() => { if (!$("onenote").hidden) for (const id of ["login", "browser"]) if ($(id) && !$(id).hidden) $(id).hidden = true; })
  .observe(document.body, { subtree: true, attributes: true, attributeFilter: ["hidden"] });

function rama(n) {
  if (n.tipo === "pagina") {
    const b = el("button", n.nombre || "Sin título", "on-item");
    b.style.paddingLeft = 8 + ((n.nivel || 1) - 1) * 14 + "px";
    b.onclick = () => abrir(n.id, b);
    return b;
  }
  const d = el("details");
  d.open = true;
  d.append(el("summary", (n.tipo === "cuaderno" ? "📓 " : "") + n.nombre + (n.protegida ? " (protegida)" : "")));
  for (const h of n.hijos || []) d.append(rama(h));
  return d;
}

async function cargar() {
  $("onAviso").textContent = "Leyendo OneNote…";
  try {
    const a = await api("GET", "/api/onenote/tree");
    $("onArbol").replaceChildren(...a.cuadernos.map(rama));
    $("onAviso").textContent = !a.cuadernos.length ? "No hay cuadernos abiertos que Atalaya pueda leer." : a.limitado.length ? "Limitado a: " + a.limitado.join(", ") : "";
    cargado = true;
  } catch (e) { $("onAviso").textContent = e.message; }
}
$("onRefrescar").onclick = cargar;

/** Markdown sencillo de la página: casillas, listas, tablas y párrafos. */
function pintar(texto) {
  const caja = document.createDocumentFragment();
  let tabla = null;
  for (const linea of texto.split("\n")) {
    const t = linea.trim();
    if (t.startsWith("|")) {
      if (/^\|( --- \|)+$/.test(t)) continue;
      if (!tabla) { tabla = el("table"); caja.append(tabla); }
      const tr = el("tr");
      for (const c of t.slice(1, -1).split("|")) tr.append(el("td", c.trim()));
      tabla.append(tr);
      continue;
    }
    tabla = null;
    if (!t) continue;
    const casilla = /^- \[( |x)\] (.*)$/.exec(t);
    const p = el("p", casilla ? (casilla[1] === "x" ? "☑ " : "☐ ") + casilla[2] : t.startsWith("- ") ? "• " + t.slice(2) : t);
    p.style.marginLeft = (linea.length - linea.trimStart().length) * 8 + "px";
    caja.append(p);
  }
  return caja;
}

async function abrir(id, boton) {
  for (const b of document.querySelectorAll(".on-item")) b.classList.toggle("on", b === boton);
  $("onTitulo").textContent = "Abriendo…"; $("onTexto").replaceChildren(); $("onFecha").textContent = ""; $("onResultado").textContent = ""; $("onAcciones").hidden = true;
  try {
    const p = await api("GET", "/api/onenote/page?id=" + encodeURIComponent(id));
    actual = id;
    $("onTitulo").textContent = p.titulo || "Sin título";
    $("onFecha").textContent = "Modificada el " + new Date(p.modificada).toLocaleString("es-ES", { dateStyle: "long", timeStyle: "short" });
    $("onTexto").replaceChildren(p.texto.trim() ? pintar(p.texto) : el("p", "La página está vacía.", "muted"));
    if (!p.texto.trim()) return;
    try {
      const { proyectos } = await api("GET", "/api/onenote/proyectos");
      const previo = $("onProyecto").value;
      $("onProyecto").replaceChildren(...proyectos.map((x) => { const o = el("option", x.nombre); o.value = x.id; return o; }));
      if (proyectos.some((x) => x.id === previo)) $("onProyecto").value = previo;
      $("onAcciones").hidden = !proyectos.length;
    } catch {}
  } catch (e) { $("onTitulo").textContent = "No se puede abrir"; $("onTexto").replaceChildren(el("p", e.message, "muted")); }
}

$("onActa").onclick = async () => {
  $("onActa").disabled = true; $("onResultado").textContent = "Guardando…";
  try {
    const r = await api("POST", "/api/onenote/acta", { id: actual, nodo: $("onProyecto").value });
    $("onResultado").textContent = "Guardada como acta. " + (r.acciones ? r.acciones + " acción(es) propuesta(s) en Seguimiento." : "Sin acciones detectadas: pídeselas a Claude desde el acta.");
  } catch (e) { $("onResultado").textContent = e.message; }
  finally { $("onActa").disabled = false; }
};
