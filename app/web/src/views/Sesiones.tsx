// Vigila las sesiones con los sistemas de gestión que usa la cartera y pide iniciar sesión cuando han caducado.
import { hayDatosNuevos } from "../refresco";
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Loader2, LogIn } from "lucide-react";
import { api } from "../api";
import { Modal, useAviso } from "../ui";

type Sistema = { conexion: string; nombre: string; plugin: string | null; usadaEn: string[]; estado: "ok" | "caducada" | "sin-conexion" | "sin-plugin"; mensaje?: string };
const CADA_MS = 5 * 60 * 1000;

export default function Sesiones() {
  const avisar = useAviso();
  const [sistemas, setSistemas] = useState<Sistema[]>([]);
  const [entrando, setEntrando] = useState<string | null>(null);
  const [pospuesto, setPospuesto] = useState(false);
  const ultima = useRef(0);
  const comprobar = useCallback(async (ya = false) => {
    ultima.current = Date.now();
    try { setSistemas((await api<{ sistemas: Sistema[] }>(ya ? "/api/autenticacion?ya=1" : "/api/autenticacion")).sistemas); } catch { /* servidor antiguo o parado */ }
  }, []);
  useEffect(() => {
    comprobar();
    const t = setInterval(() => comprobar(), CADA_MS);
    const alVolver = () => { if (Date.now() - ultima.current > 60000) comprobar(); };
    window.addEventListener("focus", alVolver);
    return () => { clearInterval(t); window.removeEventListener("focus", alVolver); };
  }, [comprobar]);

  const caducadas = sistemas.filter((s) => s.estado === "caducada" && s.plugin);
  const sinRed = sistemas.filter((s) => s.estado === "sin-conexion");
  useEffect(() => { if (!caducadas.length) setPospuesto(false); }, [caducadas.length]);

  const entrar = async (s: Sistema) => {
    setEntrando(s.conexion);
    try {
      // La prueba de conexión del plugin abre el navegador para iniciar sesión y espera a que se complete
      const r = await api<{ ok: boolean; output: string }>(`/api/plugins/${s.plugin}/test`, { method: "POST" });
      if (r.ok) {
        avisar("Sesión iniciada. Actualizando tus proyectos…", "ok");
        const p = await api<{ sincronizados: number; errores: string[] }>("/api/autenticacion/al-dia", { method: "POST" });
        if (p.errores?.length) avisar(p.errores.join(" · "), "err");
        else if (p.sincronizados) avisar(`${p.sincronizados} proyecto(s) actualizados`, "ok");
        hayDatosNuevos();
      } else avisar(r.output, "err");
    } catch (e) { avisar((e as Error).message, "err"); }
    await comprobar(true);
    setEntrando(null);
  };
  const boton = (s: Sistema) => (
    <button className="btn sm primary" disabled={!!entrando} onClick={() => entrar(s)}>
      {entrando === s.conexion ? <><Loader2 size={14} className="spin" /> Completa el login en el navegador…</> : <><LogIn size={14} /> Iniciar sesión</>}
    </button>
  );
  const afecta = (s: Sistema) => `Sin ella no se actualiza: ${s.usadaEn.join(", ")}.`;

  return (
    <>
      {sinRed.map((s) => (
        <div key={s.conexion} className="aviso-ejemplo"><span><AlertTriangle size={14} style={{ verticalAlign: -2 }} /> No se puede conectar con <b>{s.nombre}</b> (¿red o VPN?). {s.mensaje}</span><button className="btn sm" onClick={() => comprobar(true)}>Reintentar</button></div>
      ))}
      {caducadas.map((s) => (
        <div key={s.conexion} className="aviso-ejemplo"><span><AlertTriangle size={14} style={{ verticalAlign: -2 }} /> La sesión de <b>{s.nombre}</b> ha caducado o no está iniciada. {afecta(s)}</span>{boton(s)}</div>
      ))}
      {caducadas.length > 0 && !pospuesto && (
        <Modal titulo="Hay que iniciar sesión" onClose={() => setPospuesto(true)}>
          <div className="stack">
            {caducadas.map((s) => <div key={s.conexion} className="row between"><span><b>{s.nombre}</b><div className="muted">{afecta(s)}</div></span>{boton(s)}</div>)}
            <div className="row" style={{ justifyContent: "flex-end" }}><button className="btn" onClick={() => setPospuesto(true)}>Ahora no</button></div>
          </div>
        </Modal>
      )}
    </>
  );
}
