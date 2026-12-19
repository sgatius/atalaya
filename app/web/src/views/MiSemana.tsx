// Mi semana: lo primero que ve el PM. Qué requiere su atención en toda la cartera y qué ha pasado en 7 días.
import { useRefresco } from "../refresco";
import { useState, type ReactNode } from "react";
import { AlertTriangle, Copy, Settings } from "lucide-react";
import { api, copiar, fecha } from "../api";
import { useAviso, useCarga } from "../ui";
import { Avance, Cifra, Delta, type Cambio } from "./Evolucion";
import DiasColor, { DIAS_DE_SERIE, type Dias } from "../DiasColor";
import PorPersona, { contar, type Persona } from "./PorPersona";

type Issue = { id: string; proyecto: string; clave: string; titulo: string; url?: string; cuando: string; responsable?: string | null; que?: string };
type Riesgo = { nodo: string; de: string; id: string; titulo: string; fechaLimite?: string };
export type Semana = {
  totales?: { bloqueadas: number; atencion: number; bloqueosNuevos: number; cambiosEstado: number; cerradas: number; nuevas: number };
  porPersona?: Persona[];
  riesgos: { propuestos: number; porAceptar?: Riesgo[]; vencidas: Riesgo[]; sinAccion: Riesgo[] }; desde: string; diasParada: number; diasColor?: Dias;
  proyectos: { id: string; nombre: string; sincronizado: string; avance: number | null; bloqueadas: number; paradas: number; bloqueadasLargas?: number; paradasLargas?: number; cerradas: number; nuevas: number; cambio: Cambio }[]; cambioTotal?: Cambio;
  atencion: { proyecto: string; clave: string; titulo: string; url: string; motivo: string; responsable: string | null; dias: number }[];
  bloqueosNuevos: Issue[]; cambiosEstado: Issue[]; cerradas: Issue[]; nuevas: Issue[];
  notas: { id: string; de: string; fecha: string; titulo: string }[]; porRevisar: { id: string; titulo: string }[]; avisos: { id: string; proyecto: string; aviso: string }[];
};

function Lista({ titulo, issues, abierta, id, total = issues.length }: { titulo: string; issues: Issue[]; abierta?: boolean; id?: string; total?: number }) {
  if (!issues.length) return null;
  return (
    <details open={abierta} id={id}>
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

/** Cifra grande de la cabecera; pulsarla lleva a su lista. */
function Total({ n, titulo, detalle, tono, onClick }: { n: number; titulo: string; detalle: ReactNode; tono?: "error" | "ambar"; onClick: () => void }) {
  return (
    <button className="card total-semana" onClick={onClick} disabled={!n}>
      <span className="muted">{titulo}</span>
      <b className={n && tono ? tono : undefined}>{n}</b>
      <small className="muted">{detalle}</small>
    </button>
  );
}
const bajarA = (id: string) => setTimeout(() => {
  const e = document.getElementById(id);
  if (e instanceof HTMLDetailsElement) e.open = true;
  e?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
});

export default function MiSemana() {
  const avisar = useAviso();
  const { datos: d, recargar } = useCarga(() => api<Semana>("/api/semana"));
  useRefresco(recargar);
  const [ver, setVer] = useState(8);
  const [ajustar, setAjustar] = useState(false);
  const [motivo, setMotivo] = useState("");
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
  const filtrada = d.atencion.filter((a) => (!motivo || a.motivo === motivo) && (persona === undefined || a.responsable === persona));
  const color = d.diasColor ?? DIAS_DE_SERIE;
  const suma = (k: "bloqueadasLargas" | "paradasLargas" | "cerradas" | "nuevas") => d.proyectos.reduce((s, p) => s + (p[k] ?? 0), 0);
  const verMotivo = (m: string) => { setMotivo(m); setPersona(undefined); setVer(8); bajarA("atencion"); };
  const largas = suma("bloqueadasLargas"), muyParadas = suma("paradasLargas"), cerradas = suma("cerradas"), vencidos = d.riesgos?.vencidas.length ?? 0;
  const peticion = "Usa Atalaya: prepara mi semana con pm_mi_semana. Dime en qué tengo que fijarme primero y por qué, proyecto a proyecto, y qué le preguntarías a cada responsable.";
  return (
    <>
    {ajustar && <DiasColor dias={color} onClose={() => setAjustar(false)} />}
    <div className="totales-semana">
      <Total n={bloqueadas} titulo="Bloqueadas" tono={largas ? "error" : undefined} onClick={() => verMotivo("bloqueada")} detalle={!bloqueadas ? "Nada bloqueado" : <>{largas ? `${largas} sin cambios en ${color.bloqueada} días o más` : `Ninguna lleva ${color.bloqueada} días sin cambios`}<Delta v={d.cambioTotal?.bloqueadas} /></>} />
      <Total n={enAtencion - bloqueadas} titulo="Paradas" tono={muyParadas ? "ambar" : undefined} onClick={() => verMotivo("parada")} detalle={enAtencion === bloqueadas ? "Nada parado" : <>{muyParadas ? `${muyParadas} sin cambios en ${color.parada} días o más` : `Sin cambios en ${d.diasParada} días o más`}<Delta v={d.cambioTotal?.paradas} /></>} />
      <Total n={vencidos} titulo="Riesgos vencidos" tono="error" onClick={() => bajarA("riesgos-semana")} detalle={d.riesgos?.propuestos ? <>{vencidos ? "" : "Ninguno vencido · "}{d.riesgos.propuestos} por aceptar</> : vencidos ? "Con la fecha límite pasada" : "Ninguno vencido"} />
      <Total n={cerradas} titulo="Cerradas en 7 días" onClick={() => bajarA("cerradas-semana")} detalle={`${suma("nuevas")} nuevas`} />
    </div>
    <section className="card stack" style={{ marginBottom: 16 }}>
      <div className="row between">
        <h2 style={{ margin: 0 }}>Mi semana</h2>
        <div className="row">
        <button className="btn sm ghost" onClick={() => setAjustar(true)} title="Cuándo avisar con color" aria-label="Cuándo avisar con color"><Settings size={14} /></button>
        <button className="btn sm" onClick={async () => avisar((await copiar(peticion)) ? "Petición copiada: pégala en Claude Desktop" : peticion)}><Copy size={14} /> Copiar para Claude</button>
        </div>
      </div>
      {d.avisos.map((a) => <div key={a.id} className="aviso-texto muted"><AlertTriangle size={13} style={{ verticalAlign: -2 }} /> <a href={`#/nodo/${a.id}`}>{a.proyecto}</a>: {a.aviso}</div>)}
      {d.porRevisar.length > 0 && <div>Tienes <b>{d.porRevisar.length}</b> cambio(s) para revisar: {d.porRevisar.slice(0, 3).map((c) => <a key={c.id} href={`#/cambios/${c.id}`} style={{ marginRight: 8 }}>{c.titulo}</a>)}</div>}
      {d.proyectos.length > 0 && (
        <div className="tabla-scroll"><table className="tabla">
          <thead><tr><th>Proyecto</th><th>Avance</th><th>Bloqueadas</th><th>Paradas</th><th>Cerradas 7 días</th><th>Nuevas 7 días</th></tr></thead>
          <tbody>{d.proyectos.map((p) => <tr key={p.id}><td><a href={`#/nodo/${p.id}`}>{p.nombre}</a><div className="muted">foto {fecha(p.sincronizado)}</div></td><td><Avance v={p.avance} /></td><td><Cifra n={p.bloqueadas} largas={p.bloqueadasLargas} tipo="bloqueada" dias={color.bloqueada} /><Delta v={p.cambio?.bloqueadas} /></td><td><Cifra n={p.paradas} largas={p.paradasLargas} tipo="parada" dias={color.parada} /><Delta v={p.cambio?.paradas} /></td><td>{p.cerradas}</td><td>{p.nuevas}</td></tr>)}</tbody>
        </table></div>
      )}
      {d.riesgos && (d.riesgos.vencidas.length + d.riesgos.sinAccion.length + d.riesgos.propuestos > 0) && (
        <div id="riesgos-semana">
          <h3>Riesgos <a href="#/riesgos" className="muted">· ver registro</a></h3>
          {d.riesgos.vencidas.map((r) => <div key={r.nodo + r.id} className="linea-issue"><span className="badge err">vencido</span> <b>{r.titulo}</b> <span className="muted">· {r.de} · {r.fechaLimite}</span></div>)}
          {d.riesgos.porAceptar?.map((r) => (
            <div key={r.nodo + r.id} className="linea-issue row">
              <span className="badge warn">propuesto</span> <b>{r.titulo}</b> <span className="muted">· {r.de}</span>
              <button className="btn sm" onClick={() => decidir(r, true)}>Aceptar</button>
              <button className="btn sm ghost" onClick={() => decidir(r, false)}>Descartar</button>
            </div>
          ))}
          {d.riesgos.propuestos > (d.riesgos.porAceptar?.length ?? 0) && <div className="linea-issue"><a href="#/riesgos">{d.riesgos.propuestos - (d.riesgos.porAceptar?.length ?? 0)} propuesta(s) más</a></div>}
          {d.riesgos.sinAccion.map((r) => <div key={r.nodo + r.id} className="linea-issue"><span className="badge err">sin acción</span> <b>{r.titulo}</b> <span className="muted">· {r.de}</span></div>)}
        </div>
      )}
      <Lista titulo="Se han bloqueado esta semana" issues={d.bloqueosNuevos} total={d.totales?.bloqueosNuevos} abierta />
      {d.atencion.length > 0 && (
        <div id="atencion">
          <div className="row between" style={{ marginBottom: 8 }}><h3 style={{ margin: 0 }}>Requiere atención</h3>
            <div className="row">{([["bloqueada", "Bloqueadas", bloqueadas], ["parada", "Paradas", enAtencion - bloqueadas]] as const).map(([m, t, n]) => <button key={m} className={`btn sm${motivo === m ? " primary" : ""}`} aria-pressed={motivo === m} onClick={() => { setMotivo(motivo === m ? "" : m); setVer(8); }}>{t}: {n}</button>)}</div>
          </div>
          <PorPersona datos={motivo ? contar(d.atencion.filter((a) => a.motivo === motivo)) : d.porPersona} elegida={persona} onElegir={(p) => { setPersona(p); setVer(8); }} />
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
      <Lista id="cerradas-semana" titulo="Cerradas" issues={d.cerradas} total={d.totales?.cerradas} />
      <Lista titulo="Nuevas" issues={d.nuevas} total={d.totales?.nuevas} />
      {d.notas.length > 0 && (
        <details><summary><b>Apuntado en memoria</b> <span className="muted">({d.notas.length})</span></summary>
          {d.notas.map((n, i) => <div key={i} className="linea-issue"><span className="muted">{n.fecha}</span> <a href={`#/memoria/${n.id}`}>{n.de}</a> · {n.titulo}</div>)}
        </details>
      )}
    </section>
    </>
  );
}
