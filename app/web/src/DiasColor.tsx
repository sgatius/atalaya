// Cuántos días sin cambios hacen que bloqueadas y paradas salgan en color. Vale para toda la cartera y también para Claude.
import { useState } from "react";
import { api } from "./api";
import { hayDatosNuevos } from "./refresco";
import { Modal, useAviso } from "./ui";

export type Dias = { bloqueada: number; parada: number };
export const DIAS_DE_SERIE: Dias = { bloqueada: 7, parada: 28 };
const RANGO = { bloqueada: [1, 90], parada: [14, 180] } as const;

export default function DiasColor({ dias, onClose }: { dias: Dias; onClose: () => void }) {
  const avisar = useAviso();
  const [f, setF] = useState({ bloqueada: String(dias.bloqueada), parada: String(dias.parada) });
  const [ocupado, setOcupado] = useState(false);
  const bien = (k: keyof Dias) => /^\d+$/.test(f[k].trim()) && Number(f[k]) >= RANGO[k][0] && Number(f[k]) <= RANGO[k][1];
  const guardar = async () => {
    setOcupado(true);
    try {
      await api("/api/ajustes", { method: "PUT", body: { diasColorBloqueada: Number(f.bloqueada), diasColorParada: Number(f.parada) } });
      avisar("Guardado", "ok");
      hayDatosNuevos();
      onClose();
    } catch (e) { avisar((e as Error).message, "err"); setOcupado(false); }
  };
  const campo = (k: keyof Dias, titulo: string, ayuda: string) => (
    <label className="campo">{titulo}<span className="ayuda">{ayuda}</span>
      <input type="number" min={RANGO[k][0]} max={RANGO[k][1]} value={f[k]} aria-invalid={!bien(k)} onChange={(e) => setF({ ...f, [k]: e.target.value })} style={{ maxWidth: 140 }} />
      {!bien(k) && <span className="error">Entre {RANGO[k][0]} y {RANGO[k][1]} días</span>}
    </label>
  );
  return (
    <Modal titulo="Cuándo avisar con color" onClose={onClose}>
      <form className="stack" style={{ gap: 14 }} onSubmit={(e) => { e.preventDefault(); if (bien("bloqueada") && bien("parada")) guardar(); }}>
        <p className="text-2">Se cuentan los días desde el último cambio de cada issue. Vale para toda tu cartera.</p>
        {campo("bloqueada", "Bloqueadas en rojo: días sin cambios", "Si alguna bloqueada lleva estos días o más")}
        {campo("parada", "Paradas en ámbar: días sin cambios", "Si alguna parada lleva estos días o más. Cuenta como parada desde los 14")}
        <div className="row between">
          <button type="button" className="btn ghost" onClick={() => setF({ bloqueada: String(DIAS_DE_SERIE.bloqueada), parada: String(DIAS_DE_SERIE.parada) })}>Valores de serie (7 y 28)</button>
          <div className="row"><button type="button" className="btn" onClick={onClose}>Cancelar</button><button className="btn primary" disabled={ocupado || !bien("bloqueada") || !bien("parada")}>Guardar</button></div>
        </div>
      </form>
    </Modal>
  );
}
