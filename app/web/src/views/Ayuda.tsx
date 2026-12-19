import { aHtml } from "../Markdown";
import { useEffect, useMemo } from "react";
import { ArrowLeft, ArrowRight, Copy, GraduationCap } from "lucide-react";
import { api, copiar } from "../api";
import { LECCIONES } from "../tutorial";
import { ir, useAviso, useCarga, pulsable } from "../ui";
import { useState } from "react";

function Leccion({ id }: { id: string }) {
  const avisar = useAviso();
  const idx = Math.max(0, LECCIONES.findIndex((l) => l.id === id));
  const l = LECCIONES[idx];
  const [paso, setPaso] = useState(0);
  const ultimo = paso === l.pasos.length - 1;
  const siguiente = () => (ultimo ? (LECCIONES[idx + 1] ? ir(`ayuda/tutorial/${LECCIONES[idx + 1].id}`) : ir("inicio")) : setPaso(paso + 1));
  const anterior = () => (paso > 0 ? setPaso(paso - 1) : idx > 0 && ir(`ayuda/tutorial/${LECCIONES[idx - 1].id}`));
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "ArrowRight") siguiente(); if (e.key === "ArrowLeft") anterior(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });
  const foco = l.pasos[paso].foco;
  return (
    <section className="card">
      <div className="row between"><h2 style={{ margin: 0 }}>{idx + 1}. {l.titulo}</h2><span className="muted">Lección {idx + 1} de {LECCIONES.length}</span></div>
      <p className="muted">{l.resumen}</p>
      <div className="diagrama">
        {l.flechas?.map((f, i) => <span key={i} className="flecha-d" style={{ left: `${f.x}%`, top: `${f.y}%`, opacity: (f.desde ?? 0) <= paso ? 1 : 0 }}>{f.texto ?? "→"}</span>)}
        {l.cajas.map((c) => (
          <div key={c.id} className={`caja${(c.desde ?? 0) <= paso ? " visible" : ""}${c.id === foco ? " foco" : ""}${c.tipo ? ` ${c.tipo}` : ""}`}
            style={{ left: `${c.x}%`, top: `${c.y}%`, width: `${c.w}%`, height: `${c.h}%`, whiteSpace: "pre-line" }}>{c.texto}</div>
        ))}
      </div>
      <p style={{ fontSize: 15, minHeight: 70 }}>{l.pasos[paso].texto}</p>
      <div className="row between">
        <div className="puntos">{l.pasos.map((_, i) => <span key={i} className={i === paso ? "on" : ""} {...pulsable(() => setPaso(i))} aria-label={`Paso ${i + 1}`} style={{ cursor: "pointer" }} />)}</div>
        <div className="row">
          {l.prueba && ultimo && <button className="btn" onClick={async () => avisar((await copiar(l.prueba!)) ? "Copiado: pruébalo en Claude Desktop" : l.prueba!)}><Copy size={14} /> Pruébalo: «{l.prueba}»</button>}
          <button className="btn" onClick={anterior} disabled={paso === 0 && idx === 0}><ArrowLeft size={15} /> Anterior</button>
          <button className="btn primary" onClick={siguiente}>{ultimo ? (LECCIONES[idx + 1] ? "Siguiente lección" : "Terminar") : "Siguiente"} <ArrowRight size={15} /></button>
        </div>
      </div>
    </section>
  );
}

function Manual() {
  const { datos, error } = useCarga(() => api<{ manual: string }>("/api/ayuda/manual"));
  const html = useMemo(() => (datos ? aHtml(datos.manual) : ""), [datos]);
  if (error) return <div className="card error">{error}</div>;
  return <section className="card md" dangerouslySetInnerHTML={{ __html: html }} />;
}

export default function Ayuda({ seccion, leccion }: { seccion?: string; leccion?: string }) {
  const enManual = seccion === "manual";
  return (
    <>
      <div className="page-head">
        <div><h1>Ayuda</h1><p className="muted">Tutorial guiado y manual completo, desde la instalación hasta el día a día.</p></div>
      </div>
      <div className="tabs">
        <button className={`tab${!enManual ? " on" : ""}`} onClick={() => ir(`ayuda/tutorial/${leccion ?? LECCIONES[0].id}`)}><GraduationCap size={14} style={{ verticalAlign: -2 }} /> Tutorial</button>
        <button className={`tab${enManual ? " on" : ""}`} onClick={() => ir("ayuda/manual")}>Manual</button>
      </div>
      {enManual ? <Manual /> : (
        <div className="leccion">
          <section className="card lecciones">
            {LECCIONES.map((l, i) => (
              <div key={l.id} className={`l${(leccion ?? LECCIONES[0].id) === l.id ? " on" : ""}`} {...pulsable(() => ir(`ayuda/tutorial/${l.id}`))}>
                <div className="t">{i + 1}. {l.titulo}</div><div className="b">{l.resumen}</div>
              </div>
            ))}
          </section>
          {/* key: cada lección empieza en su primer paso; sin él, el paso de la anterior puede no existir en esta */}
          <Leccion key={leccion ?? LECCIONES[0].id} id={leccion ?? LECCIONES[0].id} />
        </div>
      )}
    </>
  );
}
