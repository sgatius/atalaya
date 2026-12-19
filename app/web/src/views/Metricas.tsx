// Resumen de un grupo o proyecto: comparativa por proyecto, lo que requiere atención, ritmo semanal y avance por épica.
import { useRefresco } from "../refresco";
import { useState } from "react";
import { api, fecha } from "../api";
import { useCarga } from "../ui";
import DiasColor, { DIAS_DE_SERIE, type Dias } from "../DiasColor";
import PorPersona, { contar, type Persona } from "./PorPersona";
import Evoluciones, { Avance, Cifra, Delta, type Cambio, type Evolucion } from "./Evolucion";

type Fila = { total: number; hechas: number; avance: number | null; bloqueadas: number; enRevision: number; paradas: number; bloqueadasLargas?: number; paradasLargas?: number; cerradas28: number; nuevas28: number; puntos: number; puntosHechos: number; conPuntos: number; avancePuntos: number | null };
type Datos = {
  porPersona?: Persona[]; diasParada: number; diasColor?: Dias; evolucion: Evolucion; total: Fila; atencionTotal?: { bloqueada: number; parada: number }; sinFoto: string[];
  proyectos: (Fila & { id: string; nombre: string; sincronizado: string })[];
  atencion: { proyecto: string; clave: string; titulo: string; url: string; motivo: string; estado: string; responsable: string | null; dias: number }[];
  ritmo: { semana: string; creadas: number; cerradas: number }[];
  epicas: { proyecto: string; clave: string; titulo: string; total: number; hechas: number; avance: number | null; bloqueadas: number; puntos: number; puntosHechos: number }[];
};

const dia = (iso: string) => new Date(iso).toLocaleDateString("es-ES", { day: "numeric", month: "short", timeZone: "UTC" });
const Pct = ({ v }: { v: number | null }) => <>{v === null ? "—" : `${v} %`}</>;

function Ritmo({ semanas }: { semanas: Datos["ritmo"] }) {
  const max = Math.max(5, ...semanas.flatMap((s) => [s.creadas, s.cerradas]));
  const tope = Math.ceil(max / 5) * 5;
  const W = 720, H = 200, izq = 30, base = H - 22, alto = base - 10, paso = (W - izq) / semanas.length, ancho = Math.min(18, paso / 2 - 5);
  const barra = (x: number, v: number) => { const h = (v / tope) * alto, r = Math.min(4, h); return `M${x} ${base}V${base - h + r}q0 ${-r} ${r} ${-r}h${ancho - 2 * r}q${r} 0 ${r} ${r}V${base}Z`; };
  return (
    <>
      <div className="row leyenda"><span><i className="serie-creadas" /> Creadas</span><span><i className="serie-cerradas" /> Cerradas</span></div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" className="ritmo" role="img" aria-label="Elementos creados y cerrados por semana">
        {[0, 0.5, 1].map((f) => <g key={f}><line x1={izq} x2={W} y1={base - f * alto} y2={base - f * alto} stroke="var(--line)" /><text x={izq - 6} y={base - f * alto + 4} textAnchor="end">{Math.round(f * tope)}</text></g>)}
        {semanas.map((s, i) => {
          const x = izq + i * paso + paso / 2;
          return (
            <g key={s.semana} className="semana">
              <rect x={x - paso / 2} y={0} width={paso} height={base} fill="transparent" />
              {s.creadas > 0 && <path className="serie-creadas" d={barra(x - ancho - 1, s.creadas)} />}
              {s.cerradas > 0 && <path className="serie-cerradas" d={barra(x + 1, s.cerradas)} />}
              {(i % 2 === 1 || semanas.length < 8) && <text x={x} y={H - 6} textAnchor="middle">{dia(s.semana)}</text>}
              <title>{`Semana del ${dia(s.semana)}: ${s.creadas} creadas, ${s.cerradas} cerradas`}</title>
            </g>
          );
        })}
      </svg>
      <details><summary className="muted">Ver como tabla</summary>
        <table className="tabla"><thead><tr><th>Semana del</th><th>Creadas</th><th>Cerradas</th></tr></thead>
          <tbody>{semanas.map((s) => <tr key={s.semana}><td>{dia(s.semana)}</td><td>{s.creadas}</td><td>{s.cerradas}</td></tr>)}</tbody></table>
      </details>
    </>
  );
}

export default function Metricas({ id, proyecto }: { id: string; proyecto?: boolean }) {
  const { datos: d, error: falloCarga, recargar } = useCarga(() => api<Datos>(`/api/nodo/${encodeURIComponent(id)}/metricas`), [id]);
  useRefresco(recargar);
  const [ajustar, setAjustar] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [ver, setVer] = useState(15);
  const [persona, setPersona] = useState<string | null | undefined>(undefined);
  if (!d) return falloCarga ? <section className="card error">{falloCarga}</section> : null;
  const titulo = proyecto ? "Cómo va el proyecto" : "Cómo va el grupo";
  if (!d.proyectos.length) return <section className="card"><h2>{titulo}</h2><p className="muted">{proyecto ? <>Todavía no hay foto: sincronízalo en la pestaña <a href={`#/nodo/${id}/issues`}>Issues</a> para ver las cifras.</> : "Todavía no hay fotos de sus proyectos: sincronízalos para ver las cifras."}</p></section>;
  const color = d.diasColor ?? DIAS_DE_SERIE;
  const hayPuntos = d.total.conPuntos > 0;
  const cambioDe = (pid: string) => d.evolucion.cambios.find((c) => c.id === pid)?.cambio ?? null;
  const columnas = (f: Fila, c: Cambio) => (
    <>
      <td><Avance v={f.avance} detalle={`${f.hechas}/${f.total}`} /></td>
      {hayPuntos && <td><Avance v={f.avancePuntos} detalle={`${f.puntosHechos}/${f.puntos}`} /></td>}
      <td><Cifra n={f.bloqueadas} largas={f.bloqueadasLargas} tipo="bloqueada" dias={color.bloqueada} /><Delta v={c?.bloqueadas} /></td><td>{f.enRevision}<Delta v={c?.enRevision} /></td><td><Cifra n={f.paradas} largas={f.paradasLargas} tipo="parada" dias={color.parada} /><Delta v={c?.paradas} /></td><td>{f.cerradas28}</td><td>{f.nuevas28}</td>
    </>
  );
  const atencion = d.atencion.filter((a) => (!motivo || a.motivo === motivo) && (persona === undefined || a.responsable === persona));
  return (
    <>
      {ajustar && <DiasColor dias={color} onClose={() => setAjustar(false)} />}
      <section className="card">
        <h2>{titulo}</h2>
        <div className="tabla-scroll">
          <table className="tabla">
            <thead><tr><th>Proyecto</th><th>Avance</th>{hayPuntos && <th>Avance en puntos</th>}<th>Bloqueadas</th><th>En revisión</th><th>Paradas</th><th>Cerradas 4 sem.</th><th>Nuevas 4 sem.</th></tr></thead>
            <tbody>
              {d.proyectos.map((p) => <tr key={p.id}><td><a href={`#/nodo/${p.id}`}>{p.nombre}</a><div className="muted">foto {fecha(p.sincronizado)}</div></td>{columnas(p, cambioDe(p.id))}</tr>)}
              {!proyecto && <tr className="total"><td>Total</td>{columnas(d.total, d.evolucion.cambioTotal)}</tr>}
            </tbody>
          </table>
        </div>
        <p className="muted">Sin contar épicas ni descartadas. «Parada»: en curso o en revisión, sin cambios en {d.diasParada} días o más. En rojo, si alguna bloqueada lleva {color.bloqueada} días o más sin cambios; en ámbar, si alguna parada lleva {color.parada} o más (<button className="enlace" onClick={() => setAjustar(true)}>cambiar</button>). Entre paréntesis, la diferencia con hace una semana (aparece cuando hay foto de entonces).
          {hayPuntos ? ` ${d.total.conPuntos} de ${d.total.total} tienen story points.` : " Ninguna tiene story points en la foto: sincroniza de nuevo para traerlos."}
          {d.sinFoto.length ? ` Sin foto, no incluidos: ${d.sinFoto.join(", ")}.` : ""}</p>
      </section>
      <section className="card">
        <div className="row between"><h2>Requiere atención ({d.atencionTotal ? d.atencionTotal.bloqueada + d.atencionTotal.parada : d.atencion.length})</h2>
          <div className="row">{["bloqueada", "parada"].map((m) => <button key={m} className={`btn sm${motivo === m ? " primary" : ""}`} onClick={() => { setMotivo(motivo === m ? "" : m); setVer(15); }}>{m === "bloqueada" ? "Bloqueadas" : "Paradas"}: {d.atencionTotal?.[m as "bloqueada" | "parada"] ?? d.atencion.filter((a) => a.motivo === m).length}</button>)}</div>
        </div>
        <PorPersona datos={motivo ? contar(d.atencion.filter((a) => a.motivo === motivo)) : d.porPersona} elegida={persona} onElegir={(p) => { setPersona(p); setVer(15); }} />
        {atencion.length ? (
          <div className="tabla-scroll"><table className="tabla">
            <thead><tr><th>Issue</th><th>Proyecto</th><th>Motivo</th><th>Asignada a</th><th>Días sin cambios</th></tr></thead>
            <tbody>{atencion.slice(0, ver).map((a) => <tr key={a.clave}><td><a href={a.url} target="_blank" rel="noreferrer" className="mono">{a.clave}</a> {a.titulo}</td><td>{a.proyecto}</td><td>{a.motivo} <span className="muted">({a.estado})</span></td><td>{a.responsable ?? "sin asignar"}</td><td>{a.dias}</td></tr>)}</tbody>
          </table></div>
        ) : <p className="muted">Nada bloqueado ni parado.</p>}
        {atencion.length > ver && <button className="btn sm ghost" onClick={() => setVer(ver + 50)}>Ver más ({atencion.length - ver})</button>}
      </section>
      <Evoluciones ev={d.evolucion} />
      <section className="card"><h2>Ritmo (12 semanas)</h2><Ritmo semanas={d.ritmo} /></section>
      <section className="card">
        <h2>Avance por épica</h2>
        {d.proyectos.map((p) => {
          const es = d.epicas.filter((e) => e.proyecto === p.nombre).sort((a, b) => (a.avance ?? 0) - (b.avance ?? 0));
          return es.length ? (
            <details key={p.id} open={d.proyectos.length === 1}>
              <summary><b>{p.nombre}</b> <span className="muted">· {es.length} épicas</span></summary>
              {es.map((e) => (
                <div key={e.clave} className="epica">
                  <span><span className="mono">{e.clave}</span> {e.titulo}</span>
                  <span className="progreso"><span style={{ width: `${e.avance ?? 0}%` }} /></span>
                  <span className="muted"><Pct v={e.avance} /> · {e.hechas}/{e.total}{e.bloqueadas ? ` · ${e.bloqueadas} bloq.` : ""}{e.puntos ? ` · ${e.puntosHechos}/${e.puntos} pts` : ""}</span>
                </div>
              ))}
            </details>
          ) : null;
        })}
      </section>
    </>
  );
}
