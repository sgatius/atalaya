// Informes de estado de un grupo o proyecto: generar, revisar, editar y exportar.
import { useState } from "react";
import { Copy, FileDown, FileText, Loader2, Printer, Trash2 } from "lucide-react";
import { api } from "../api";
import Markdown, { aHtml } from "../Markdown";
import { Confirmar, Modal, useAviso, useCarga } from "../ui";

const escapar = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** Documento independiente (estilos en línea) para Word, imprimir o pegar en un correo. */
const documento = (titulo: string, texto: string) =>
  `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${escapar(titulo)}</title><style>body{font-family:Calibri,Segoe UI,Arial,sans-serif;color:#111;max-width:820px;margin:24px auto;line-height:1.45;font-size:11pt}h1{font-size:18pt}h2{font-size:13pt;margin-top:18px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #bbb;padding:4px 8px;text-align:left;font-size:10pt}a{color:#1a5fb4}</style></head><body>${aHtml(texto)}</body></html>`;

// Sin márgenes de página el navegador no puede poner su fecha, título y «about:blank». El margen lo da una tabla cuya
// cabecera y pie vacíos se repiten en cada hoja.
const paraImprimir = (titulo: string, texto: string) => documento(titulo, texto)
  .replace("</style>", "@page{margin:0}body{margin:0;max-width:none}.hoja{width:100%;border:0}.hoja>thead>tr>td,.hoja>tfoot>tr>td{height:16mm;border:0;padding:0}.hoja>tbody>tr>td{border:0;padding:0 16mm;font-size:11pt}h2,h3{break-after:avoid}tr,li{break-inside:avoid}</style>")
  .replace("<body>", '<body><table class="hoja"><thead><tr><td></td></tr></thead><tbody><tr><td>')
  .replace("</body>", "</td></tr></tbody><tfoot><tr><td></td></tr></tfoot></table></body>");

function Informe({ id, nombre, titulo, onClose, onCambio }: { id: string; nombre: string; titulo: string; onClose: () => void; onCambio: () => void }) {
  const avisar = useAviso();
  const url = `/api/nodo/${encodeURIComponent(id)}/informes/${encodeURIComponent(nombre)}`;
  const { datos, recargar } = useCarga(() => api<{ texto: string }>(url), [nombre]);
  const [editado, setEditado] = useState<string | null>(null);
  const [borrar, setBorrar] = useState(false);
  const texto = editado ?? datos?.texto ?? "";
  const archivo = `${titulo.replace(/[\\/:*?"<>|]+/g, "-")} - ${nombre.replace(/\.md$/, "")}`;

  const guardar = async () => {
    try { await api(url, { method: "PUT", body: { texto: editado } }); await recargar(); setEditado(null); avisar("Informe guardado", "ok"); } catch (e) { avisar((e as Error).message, "err"); }
  };
  const copiar = async () => {
    try {
      await navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([aHtml(texto)], { type: "text/html" }), "text/plain": new Blob([texto], { type: "text/plain" }) })]);
      avisar("Copiado con formato: pégalo en el correo", "ok");
    } catch { try { await navigator.clipboard.writeText(texto); avisar("Copiado como texto", "ok"); } catch { avisar("El navegador no deja copiar", "err"); } }
  };
  const word = () => {
    const enlace = document.createElement("a");
    enlace.href = URL.createObjectURL(new Blob(["\ufeff", documento(archivo, texto)], { type: "application/msword" }));
    enlace.download = `${archivo}.doc`;
    enlace.click();
    URL.revokeObjectURL(enlace.href);
  };
  const imprimir = () => {
    const v = window.open("", "_blank");
    if (!v) return avisar("El navegador ha bloqueado la ventana de impresión", "err");
    v.document.write(paraImprimir(archivo, texto));
    v.document.close();
    v.focus();
    v.print();
  };
  return (
    <Modal titulo={`Informe de ${titulo}`} onClose={onClose} ancho>
      {!datos ? <Loader2 className="spin" /> : (
        <div className="stack">
          <div className="row between">
            <div className="row">
              <button className={`btn sm${editado === null ? " primary" : ""}`} onClick={() => (editado === null ? undefined : guardar())}>{editado === null ? "Vista" : "Guardar"}</button>
              <button className={`btn sm${editado !== null ? " primary" : ""}`} onClick={() => setEditado(texto)}>Editar</button>
              {editado !== null && <button className="btn sm ghost" onClick={() => setEditado(null)}>Descartar cambios</button>}
            </div>
            <div className="row">
              <button className="btn sm" onClick={copiar}><Copy size={14} /> Copiar</button>
              <button className="btn sm" onClick={word}><FileDown size={14} /> Word</button>
              <button className="btn sm" onClick={imprimir}><Printer size={14} /> PDF / imprimir</button>
              <button className="btn sm danger" title="Borrar el informe" onClick={() => setBorrar(true)}><Trash2 size={14} /></button>
            </div>
          </div>
          {editado === null ? <div className="informe"><Markdown texto={texto} /></div> : <textarea className="mono informe-editor" rows={24} value={editado} onChange={(e) => setEditado(e.target.value)} />}
          {borrar && (
            <Confirmar titulo="Borrar el informe" boton="Borrar" peligro onNo={() => setBorrar(false)}
              onSi={async () => { try { await api(url, { method: "DELETE" }); onCambio(); onClose(); } catch (e) { avisar((e as Error).message, "err"); } }}>
              <p>Se borra {nombre}. No se puede deshacer.</p>
            </Confirmar>
          )}
        </div>
      )}
    </Modal>
  );
}

export default function Informes({ id, nombre }: { id: string; nombre: string }) {
  const avisar = useAviso();
  const base = `/api/nodo/${encodeURIComponent(id)}/informes`;
  const { datos, error: falloCarga, recargar } = useCarga(() => api<{ informes: string[]; periodos: number[] }>(base), [id]);
  const [dias, setDias] = useState(7);
  const [abierto, setAbierto] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  if (!datos) return falloCarga ? <section className="card error">{falloCarga}</section> : null;
  const generar = async () => {
    setOcupado(true);
    try { const r = await api<{ nombre: string }>(base, { method: "POST", body: { dias } }); await recargar(); setAbierto(r.nombre); } catch (e) { avisar((e as Error).message, "err"); } finally { setOcupado(false); }
  };
  return (
    <section className="card stack">
      <div className="row between">
        <h2 style={{ margin: 0 }}>Informes</h2>
        <div className="row">
          <select style={{ width: "auto" }} value={dias} onChange={(e) => setDias(Number(e.target.value))} aria-label="Periodo">{datos.periodos.map((d) => <option key={d} value={d}>Últimos {d} días</option>)}</select>
          <button className="btn sm primary" disabled={ocupado} onClick={generar}>{ocupado ? <Loader2 size={14} className="spin" /> : <FileText size={14} />} Generar informe</button>
        </div>
      </div>
      {datos.informes.length ? datos.informes.slice(0, 8).map((n) => <button key={n} className="sesion row" style={{ font: "inherit", color: "inherit", cursor: "pointer", textAlign: "left" }} onClick={() => setAbierto(n)}><FileText size={14} /> {n.replace(/\.md$/, "")}</button>)
        : <p className="muted">Todavía no hay informes. Genera uno, escribe tu valoración y expórtalo; o pide a Claude «redacta el informe de {nombre} y guárdalo».</p>}
      {datos.informes.length > 8 && <p className="muted">Y {datos.informes.length - 8} anteriores en la carpeta informes del nodo.</p>}
      {abierto && <Informe id={id} nombre={abierto} titulo={nombre} onClose={() => setAbierto(null)} onCambio={recargar} />}
    </section>
  );
}
