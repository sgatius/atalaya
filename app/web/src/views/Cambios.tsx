import { useState } from "react";
import { Copy } from "lucide-react";
import { api, copiar, fecha } from "../api";
import { ir, useAviso, useCarga } from "../ui";

type Resumen = { id: string; title: string; state: string; issues?: string[]; created: string };
type Propuesta = { key: string; status: string; summary: string; proposed: string; current: string };
type Detalle = { change: string; title: string; state: string; kind?: string; intent?: string; request: string; prompt: string | null; proposals: Propuesta[]; drafts: { file?: string; summary?: string }[] };

const ESTADO: Record<string, string> = { draft: "borrador", in_progress: "pendiente de Claude", review: "para revisar", delivered: "cerrado", cancelled: "cancelado" };
const DECISION: Record<string, string> = { pending: "pendiente", approved: "aprobada", rejected: "rechazada" };

function Ficha({ id, onCambio }: { id: string; onCambio: () => void }) {
  const avisar = useAviso();
  const { datos: c, error, recargar } = useCarga(() => api<Detalle>(`/api/doc-changes/${encodeURIComponent(id)}`), [id]);
  if (error) return <div className="card error">{error}</div>;
  if (!c) return <div className="card muted">Cargando…</div>;
  const hacer = async (ruta: string, ok: string, body: unknown = {}) => {
    try { await api(`/api/doc-changes/${encodeURIComponent(id)}/${ruta}`, { method: "POST", body }); avisar(ok, "ok"); }
    catch (e) { avisar((e as Error).message, "err"); }
    await recargar(); onCambio();
  };
  const abierto = c.state === "in_progress" || c.state === "review";
  const pendientes = c.proposals.some((p) => p.status === "pending");
  return (
    <div className="stack">
      <section className="card">
        <div className="row between"><h2 style={{ margin: 0 }}>{c.title}</h2><span className="badge">{ESTADO[c.state] ?? c.state}</span></div>
        <p className="muted mono">{c.change}</p>
        <div className="row">
          {c.prompt && abierto && <button className="btn primary" onClick={async () => avisar((await copiar(c.prompt!)) ? "Petición copiada: pégala en Claude Desktop" : c.prompt!)}><Copy size={14} /> Pedir a Claude</button>}
          {c.state === "review" && <button className="btn" onClick={() => hacer("close", "Cambio cerrado")}>Cerrar</button>}
          {abierto && <button className="btn danger" onClick={() => hacer("cancel", "Cambio cancelado")}>Cancelar cambio</button>}
        </div>
        <pre style={{ whiteSpace: "pre-wrap" }}>{c.request}</pre>
      </section>
      {c.proposals.length > 0 && (
        <section className="card stack">
          <div className="row between"><h2 style={{ margin: 0 }}>Propuestas ({c.proposals.length})</h2>
            {pendientes && abierto && <div className="row"><button className="btn sm primary" onClick={() => hacer("approve-all", "Propuestas aprobadas")}>Aprobar todas</button><button className="btn sm" onClick={() => hacer("reject-all", "Propuestas rechazadas")}>Rechazar todas</button></div>}
          </div>
          <p className="muted">Aprobar actualiza el fichero local de la issue. A Jira se sube después, desde la pantalla de Jira (Espejo), con su vista previa.</p>
          {c.proposals.map((p) => (
            <details key={p.key}>
              <summary><b>{p.key}</b> · {DECISION[p.status] ?? p.status} · {p.summary}</summary>
              <div className="grid dos">
                <div><h3>Ahora</h3><pre style={{ whiteSpace: "pre-wrap" }}>{p.current || "(vacío)"}</pre></div>
                <div><h3>Propuesta</h3><pre style={{ whiteSpace: "pre-wrap" }}>{p.proposed}</pre></div>
              </div>
              {p.status === "pending" && abierto && <div className="row"><button className="btn sm primary" onClick={() => hacer(`proposals/${p.key}/approve`, `${p.key} aprobada`)}>Aprobar</button><button className="btn sm" onClick={() => hacer(`proposals/${p.key}/reject`, `${p.key} rechazada`)}>Rechazar</button></div>}
            </details>
          ))}
        </section>
      )}
      {c.drafts.length > 0 && <section className="card"><h2>Borradores ({c.drafts.length})</h2>{c.drafts.map((d, i) => <div key={i}>{d.summary ?? d.file} <span className="muted mono">{d.file}</span></div>)}<p className="muted">Revísalos y súbelos desde la pantalla de Jira (Espejo).</p></section>}
    </div>
  );
}

export default function Cambios({ seleccion }: { seleccion?: string }) {
  const { datos, recargar } = useCarga(() => api<{ cambios: Resumen[] }>("/api/cambios"));
  const [v, setV] = useState(0);
  const lista = datos?.cambios ?? [];
  return (
    <>
      <div className="page-head"><div><h1>Cambios</h1><p className="muted">Peticiones sobre issues («Cambio con IA» y «Crear cambio» de la pantalla de Jira): Claude propone y tú decides.</p></div>
        <button className="btn" onClick={() => { recargar(); setV(v + 1); }}>Actualizar</button></div>
      {!lista.length ? <div className="card empty">No hay cambios. Créalos desde la pantalla de Jira (Plugins → Jira → Abrir).</div> : (
        <div className="cartera">
          <section className="card stack" style={{ gap: 6 }}>
            {lista.map((c) => <button key={c.id} className="sesion" style={{ textAlign: "left", font: "inherit", color: "inherit", cursor: "pointer" }} onClick={() => ir(`cambios/${c.id}`)}>{c.title || c.id}<div className="muted" style={{ fontSize: 12 }}>{ESTADO[c.state] ?? c.state} · {fecha(c.created)}</div></button>)}
          </section>
          {seleccion ? <Ficha key={`${seleccion}-${v}`} id={seleccion} onCambio={recargar} /> : <div className="card empty">Elige un cambio.</div>}
        </div>
      )}
    </>
  );
}
