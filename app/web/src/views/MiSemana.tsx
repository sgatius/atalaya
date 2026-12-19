// Mi semana: lo primero que ve el PM. Qué requiere su atención en toda la cartera y qué ha pasado en 7 días.
import { useRefresco } from "../refresco";
import { useState } from "react";
import { AlertTriangle, Copy } from "lucide-react";
import { api, copiar, fecha } from "../api";
import { useAviso, useCarga } from "../ui";
import { Delta, type Cambio } from "./Evolucion";
import PorPersona, { type Persona } from "./PorPersona";

type Issue = { id: string; proyecto: string; clave: string; titulo: string; url?: string; cuando: string; responsable?: string | null; que?: string };
type Riesgo = { nodo: string; de: string; id: string; titulo: string; fechaLimite?: string };
export type Semana = {
  totales?: { bloqueadas: number; atencion: number; bloqueosNuevos: number; cambiosEstado: number; cerradas: number; nuevas: number };
  porPersona?: Persona[];
  riesgos: { propuestos: number; porAceptar?: Riesgo[]; vencidas: Riesgo[]; sinAccion: Riesgo[] }; desde: string; diasParada: number;
  proyectos: { id: string; nombre: string; sincronizado: string; avance: number | null; bloqueadas: number; paradas: number; cerradas: number; nuevas: number; cambio: Cambio }[];
  atencion: { proyecto: string; clave: string; titulo: string; url: string; motivo: string; responsable: string | null; dias: number }[];
  bloqueosNuevos: Issue[]; cambiosEstado: Issue[]; cerradas: Issue[]; nuevas: Issue[];
  notas: { id: string; de: string; fecha: string; titulo: string }[]; porRevisar: { id: string; titulo: string }[]; avisos: { id: string; proyecto: string; aviso: string }[];
};

function Lista({ titulo, issues, abierta, total = issues.length }: { titulo: string; issues: Issue[]; abierta?: boolean; total?: number }) {
  if (!issues.length) return null;
  return (
    <details open={abierta}>
      <summary><b>{titulo}</b> <span className="muted">({total})</span></summary>
      {issues.slice(0, 30).map((x, i) => (
        <div key={`${x.clave}-${i}`} className="linea-issue">
          {x.url ? <a href={x.url} target="_blank" rel="noreferrer" className="mono">{x.clave}</a> : <span className="mono">{x.clave}</span>} {x.titulo}
          <span className="muted"> · {x.proyecto}{x.que ? ` · ${x.que}` : x.responsable ? ` · ${x.responsable}` : ""}</span>
        </div>
      ))}
      {total > 30 && <p className="muted">Y {total - 30} más.</p>}
    </details>
  );
}

export default function MiSemana() {
  const avisar = useAviso();
  const { datos: d, recargar } = useCarga(() => api<Semana>("/api/semana"));
  useRefresco(recargar);
  const [ver, setVer] = useState(8);
  const [persona, setPersona] = useState<string | null | undefined>(undefined);
  const decidir = async (r: Riesgo, aceptar: boolean) => {
    try {
      await api(`/api/nodo/${encodeURIComponent(r.nodo)}/raid/${encodeURIComponent(r.id)}`, aceptar ? { method: "PUT", body: { estado: "abierto" } } : { method: "DELETE" });
      avisar(aceptar ? "Aceptada" : "Descartada", "ok");
      await recargar();
    } catch (e) { avisar((e as Error).message, "err"); }
  };
  const hayRiesgos = !!d?.riesgos && d.riesgos.propuestos + d.riesgos.vencidas.length + d.riesgos.sinAccion.length > 0;
  if (!d || (!d.proyectos.length && !d.avisos.length && !d.notas.length && !hayRiesgos)) return null;
  const bloqueadas = d.totales?.bloqueadas ?? d.atencion.filter((a) => a.motivo === "bloqueada").length;
  const enAtencion = d.totales?.atencion ?? d.atencion.length;
  const filtrada = d.atencion.filter((a) => persona === undefined || a.responsable === persona);
  const peticion = "Usa Atalaya: prepara mi semana con pm_mi_semana. Dime en qué tengo que fijarme primero y por qué, proyecto a proyecto, y qué le preguntarías a cada responsable.";
  return (
    <section className="card stack" style={{ marginBottom: 16 }}>
      <div className="row between">
        <h2 style={{ margin: 0 }}>Mi semana</h2>
        <button className="btn sm" onClick={async () => avisar((await copiar(peticion)) ? "Petición copiada: pégala en Claude Desktop" : peticion)}><Copy size={14} /> Copiar para Claude</button>
      </div>
      {d.avisos.map((a) => <div key={a.id} className="aviso-texto muted"><AlertTriangle size={13} style={{ verticalAlign: -2 }} /> <a href={`#/nodo/${a.id}`}>{a.proyecto}</a>: {a.aviso}</div>)}
      {d.porRevisar.length > 0 && <div>Tienes <b>{d.porRevisar.length}</b> cambio(s) para revisar: {d.porRevisar.slice(0, 3).map((c) => <a key={c.id} href={`#/cambios/${c.id}`} style={{ marginRight: 8 }}>{c.titulo}</a>)}</div>}
      {d.proyectos.length > 0 && (
        <div className="tabla-scroll"><table className="tabla">
          <thead><tr><th>Proyecto</th><th>Avance</th><th>Bloqueadas</th><th>Paradas</th><th>Cerradas 7 días</th><th>Nuevas 7 días</th></tr></thead>
          <tbody>{d.proyectos.map((p) => <tr key={p.id}><td><a href={`#/nodo/${p.id}`}>{p.nombre}</a><div className="muted">foto {fecha(p.sincronizado)}</div></td><td>{p.avance === null ? "—" : `${p.avance} %`}</td><td>{p.bloqueadas}<Delta v={p.cambio?.bloqueadas} /></td><td>{p.paradas}<Delta v={p.cambio?.paradas} /></td><td>{p.cerradas}</td><td>{p.nuevas}</td></tr>)}</tbody>
        </table></div>
      )}
      {d.riesgos && (d.riesgos.vencidas.length + d.riesgos.sinAccion.length + d.riesgos.propuestos > 0) && (
        <div>
          <h3>Riesgos <a href="#/riesgos" className="muted">· ver registro</a></h3>
          {d.riesgos.porAceptar?.map((r) => (
            <div key={r.nodo + r.id} className="linea-issue row">
              <span className="badge warn">propuesto</span> <b>{r.titulo}</b> <span className="muted">· {r.de}</span>
              <button className="btn sm" onClick={() => decidir(r, true)}>Aceptar</button>
              <button className="btn sm ghost" onClick={() => decidir(r, false)}>Descartar</button>
            </div>
          ))}
          {d.riesgos.propuestos > (d.riesgos.porAceptar?.length ?? 0) && <div className="linea-issue"><a href="#/riesgos">{d.riesgos.propuestos - (d.riesgos.porAceptar?.length ?? 0)} propuesta(s) más</a></div>}
          {d.riesgos.vencidas.map((r) => <div key={r.nodo + r.id} className="linea-issue"><span className="badge err">vencido</span> <b>{r.titulo}</b> <span className="muted">· {r.de} · {r.fechaLimite}</span></div>)}
          {d.riesgos.sinAccion.map((r) => <div key={r.nodo + r.id} className="linea-issue"><span className="badge err">sin acción</span> <b>{r.titulo}</b> <span className="muted">· {r.de}</span></div>)}
        </div>
      )}
      <Lista titulo="Se han bloqueado esta semana" issues={d.bloqueosNuevos} total={d.totales?.bloqueosNuevos} abierta />
      {d.atencion.length > 0 && (
        <div>
          <h3>Requiere atención <span className="muted">· {bloqueadas} bloqueadas, {enAtencion - bloqueadas} paradas {d.diasParada} días o más</span></h3>
          <PorPersona datos={d.porPersona} elegida={persona} onElegir={(p) => { setPersona(p); setVer(8); }} />
          {filtrada.slice(0, ver).map((a) => (
            <div key={a.clave} className="linea-issue">
              <span className={`badge ${a.motivo === "bloqueada" ? "err" : "warn"}`}>{a.motivo}</span> <a href={a.url} target="_blank" rel="noreferrer" className="mono">{a.clave}</a> {a.titulo}
              <span className="muted"> · {a.proyecto} · {a.responsable ?? "sin asignar"} · {a.dias} días</span>
            </div>
          ))}
          {filtrada.length > ver && <button className="btn sm ghost" onClick={() => setVer(ver + 30)}>Ver más ({filtrada.length - ver})</button>}
        </div>
      )}
      <Lista titulo="Cambios de estado" issues={d.cambiosEstado} total={d.totales?.cambiosEstado} />
      <Lista titulo="Cerradas" issues={d.cerradas} total={d.totales?.cerradas} />
      <Lista titulo="Nuevas" issues={d.nuevas} total={d.totales?.nuevas} />
      {d.notas.length > 0 && (
        <details><summary><b>Apuntado en memoria</b> <span className="muted">({d.notas.length})</span></summary>
          {d.notas.map((n, i) => <div key={i} className="linea-issue"><span className="muted">{n.fecha}</span> <a href={`#/memoria/${n.id}`}>{n.de}</a> · {n.titulo}</div>)}
        </details>
      )}
    </section>
  );
}
