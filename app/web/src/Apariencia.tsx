import { Check, Monitor, Moon, Sun } from "lucide-react";
import { elegirModo, elegirPaleta, PALETAS, useApariencia, type Modo } from "./tema";
import { Modal } from "./ui";

const MODOS = [
  { id: "light", texto: "Claro", icono: Sun },
  { id: "dark", texto: "Oscuro", icono: Moon },
  { id: "sistema", texto: "Como el equipo", icono: Monitor },
] as const;

export default function Apariencia({ onClose }: { onClose: () => void }) {
  const a = useApariencia();
  const grupo = (modo: Modo, titulo: string) => (
    <section key={modo} aria-label={titulo}>
      <h3 style={{ marginTop: 18 }}>{titulo}{a.modo === modo && <span className="muted" style={{ fontWeight: 400 }}> · en uso ahora</span>}</h3>
      <div className="muestras">
        {PALETAS[modo].map((p) => {
          const elegida = a.temas[modo] === p.id;
          return (
            <button key={p.id} className={`muestra${elegida ? " on" : ""}`} aria-pressed={elegida} onClick={() => elegirPaleta(modo, p.id)}>
              <span className="mini" data-mode={modo} data-tema={p.id} aria-hidden="true">
                <span className="mini-menu"><i className="on" /><i /><i /></span>
                <span className="mini-hoja"><b>Aa</b><i /><i className="corta" /><span><em className="acento" /><em className="ok" /><em className="warn" /><em className="err" /></span></span>
              </span>
              <span className="pie"><span><b>{p.nombre}</b><small>{p.detalle}</small></span>{elegida && <Check size={15} />}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
  return (
    <Modal titulo="Apariencia" onClose={onClose} ancho>
      <div className="segmentos" role="group" aria-label="Modo">
        {MODOS.map((m) => <button key={m.id} aria-pressed={a.preferencia === m.id} onClick={() => elegirModo(m.id)}><m.icono size={14} /> {m.texto}</button>)}
      </div>
      <p className="muted" style={{ marginTop: 10 }}>{a.preferencia === "sistema" ? "Cambia solo entre claro y oscuro con tu equipo, cada uno con los colores que elijas." : "Cada modo recuerda sus colores."} Se guarda en este navegador.</p>
      {grupo("light", "Colores del modo claro")}
      {grupo("dark", "Colores del modo oscuro")}
    </Modal>
  );
}
