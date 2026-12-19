// Actas de reunión de un grupo o proyecto: pegar el texto, guardar y revisar las acciones que salen.
import { useState } from "react";
import { Copy, FileText, FileUp, Loader2, Plus, Trash2 } from "lucide-react";
import { api, copiar } from "../api";
import Markdown from "../Markdown";
import { hayDatosNuevos } from "../refresco";
import { Confirmar, Modal, useAviso, useCarga } from "../ui";

type Acta = { nombre: string; fecha: string; titulo: string };

export default function Actas({ id, nombre }: { id: string; nombre: string }) {
  const avisar = useAviso();
  const base = `/api/nodo/${encodeURIComponent(id)}/actas`;
  const { datos, error: falloCarga, recargar } = useCarga(() => api<{ actas: Acta[] }>(base), [id]);
  const [nueva, setNueva] = useState<{ titulo: string; fecha: string; texto: string } | null>(null);
  const [abierta, setAbierta] = useState<(Acta & { texto: string }) | null>(null);
  const [quitar, setQuitar] = useState(false);
  const [leyendo, setLeyendo] = useState(false);
  /** Lee un fichero de transcripción (.vtt, .docx…) y lo deja limpio en el cuadro de texto. */
  const adjuntar = async (f: File | undefined) => {
    if (!f || !nueva) return;
    if (f.size > 14 * 1024 * 1024) return avisar("El fichero pesa más de 14 MB", "err");
    setLeyendo(true);
    try {
      const base64 = await new Promise<string>((ok, mal) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] ?? ""); r.onerror = () => mal(r.error); r.readAsDataURL(f); });
      const t = await api<{ texto: string; intervenciones: number; participantes: string[] }>("/api/transcripcion", { method: "POST", body: { nombre: f.name, base64 } });
      setNueva((x) => x && { ...x, titulo: x.titulo || f.name.replace(/\.[a-z0-9]+$/i, ""), texto: x.texto.trim() ? `${x.texto.trim()}\n\n${t.texto}` : t.texto });
      avisar(t.intervenciones ? `Transcripción leída: ${t.participantes.length || "sin"} participantes identificados` : "Fichero leído", "ok");
    } catch (e) { avisar((e as Error).message, "err"); } finally { setLeyendo(false); }
  };
  if (!datos) return falloCarga ? <section className="card error">{falloCarga}</section> : null;
  const pedir = (a: Acta) => `Usa Atalaya: lee el acta ${a.nombre} de ${nombre} (pm_acta) y propón en el registro las acciones con responsable y fecha, las decisiones y los riesgos que veas, sin duplicar lo que ya esté.`;
  const copiarPeticion = async (a: Acta) => avisar((await copiar(pedir(a))) ? "Petición copiada: pégala en Claude Desktop" : pedir(a));
  const guardar = async () => {
    try {
      const r = await api<Acta & { acciones: number }>(base, { method: "POST", body: nueva });
      setNueva(null);
      avisar(r.acciones ? `Acta guardada: ${r.acciones} acción(es) por aceptar en Riesgos y decisiones` : "Acta guardada. No hay líneas marcadas como acción: pídeselas a Claude", "ok");
      await recargar();
      hayDatosNuevos();
    } catch (e) { avisar((e as Error).message, "err"); }
  };
  const abrir = async (a: Acta) => { try { setAbierta({ ...a, texto: (await api<{ texto: string }>(`${base}/${a.nombre}`)).texto }); } catch (e) { avisar((e as Error).message, "err"); } };
  return (
    <section className="card stack">
      <div className="row between">
        <h2 style={{ margin: 0 }}>Actas</h2>
        <button className="btn sm primary" onClick={() => setNueva({ titulo: "", fecha: new Date().toLocaleDateString("sv-SE"), texto: "" })}><Plus size={14} /> Nueva acta</button>
      </div>
      {datos.actas.length ? datos.actas.slice(0, 6).map((a) => <button key={a.nombre} className="sesion row" style={{ font: "inherit", color: "inherit", cursor: "pointer", textAlign: "left" }} onClick={() => abrir(a)}><FileText size={14} /> <span className="muted">{a.fecha}</span> {a.titulo}</button>)
        : <p className="muted">Pega las notas de una reunión, o sube su transcripción, y saca sus acciones.</p>}
      {nueva && (
        <Modal titulo="Nueva acta" onClose={() => setNueva(null)} ancho>
          <div className="stack">
            <div className="grid dos" style={{ gridTemplateColumns: "2fr 1fr" }}>
              <label className="campo">Título<input autoFocus value={nueva.titulo} onChange={(e) => setNueva({ ...nueva, titulo: e.target.value })} placeholder="Seguimiento semanal" /></label>
              <label className="campo">Fecha<input type="date" value={nueva.fecha} onChange={(e) => setNueva({ ...nueva, fecha: e.target.value })} /></label>
            </div>
            <label className="btn sm" style={{ alignSelf: "flex-start", cursor: "pointer" }}>
              {leyendo ? <Loader2 size={14} className="spin" /> : <FileUp size={14} />} Subir transcripción (.vtt, .docx, .srt, .txt)
              <input type="file" accept=".vtt,.srt,.docx,.txt,.md" style={{ display: "none" }} onChange={(e) => { adjuntar(e.target.files?.[0]); e.target.value = ""; }} />
            </label>
            <label className="campo">Notas o transcripción de la reunión <span className="ayuda">Las líneas «Acción: …», «TODO: …» o «- [ ] …» se detectan solas, con @responsable y fecha (15/01)</span>
              <textarea rows={14} value={nueva.texto} onChange={(e) => setNueva({ ...nueva, texto: e.target.value })} placeholder={"Asistentes: …\n\nAcción: enviar el plan @Ana 15/01"} />
            </label>
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <button className="btn" onClick={() => setNueva(null)}>Cancelar</button>
              <button className="btn primary" disabled={!nueva.titulo.trim() || !nueva.texto.trim()} onClick={guardar}>Guardar y sacar acciones</button>
            </div>
          </div>
        </Modal>
      )}
      {abierta && (
        <Modal titulo={`${abierta.fecha} · ${abierta.titulo}`} onClose={() => setAbierta(null)} ancho>
          <div className="stack">
            <div className="row between">
              <button className="btn sm primary" onClick={() => copiarPeticion(abierta)}><Copy size={14} /> Copiar para Claude: sacar acciones</button>
              <button className="btn sm danger" onClick={() => setQuitar(true)}><Trash2 size={14} /> Borrar acta</button>
            </div>
            <div className="informe"><Markdown texto={abierta.texto} /></div>
          </div>
          {quitar && (
            <Confirmar titulo="Borrar el acta" boton="Borrar" peligro onNo={() => setQuitar(false)}
              onSi={async () => { try { await api(`${base}/${abierta.nombre}`, { method: "DELETE" }); setQuitar(false); setAbierta(null); recargar(); } catch (e) { avisar((e as Error).message, "err"); } }}>
              <p>Se borra el acta. Las acciones que salieron de ella se quedan en el registro.</p>
            </Confirmar>
          )}
        </Modal>
      )}
    </section>
  );
}
