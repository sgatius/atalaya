// Evolución de 12 semanas: avance (total frente a cerradas) y lo que está bloqueado, en revisión o parado.
export type SemanaEv = { semana: string; total: number; hechas: number; bloqueadas: number | null; enRevision: number | null; paradas: number | null };
export type Cambio = { hechas: number; total: number; bloqueadas: number; enRevision: number; paradas: number; puntosHechos: number } | null;
export type Evolucion = { semanas: SemanaEv[]; cambios: { id: string; cambio: Cambio }[]; cambioTotal: Cambio; desde: string | null };

const dia = (iso: string) => new Date(iso).toLocaleDateString("es-ES", { day: "numeric", month: "short", timeZone: "UTC" });
/** «(+3)» frente a hace una semana; nada si no hay foto de entonces o no cambia. */
export const Delta = ({ v }: { v: number | undefined }) => (v === undefined || v === 0 ? null : <span className="muted"> ({v > 0 ? "+" : ""}{v})</span>);

/** Porcentaje con su barra; `detalle` va detrás («13/32»). */
export const Avance = ({ v, detalle }: { v: number | null; detalle?: string }) => (
  <div className="avance">
    <span>{v === null ? "—" : `${v} %`}{detalle && <span className="muted"> ({detalle})</span>}</span>
    {v !== null && <span className="progreso" aria-hidden="true"><span style={{ width: `${v}%` }} /></span>}
  </div>
);
/** Cifra de bloqueadas o paradas: en color solo si alguna lleva demasiado tiempo sin cambios. */
export const Cifra = ({ n, largas = 0, tipo }: { n: number; largas?: number; tipo: "bloqueada" | "parada" }) => (largas > 0
  ? <b className={tipo === "bloqueada" ? "error" : "ambar"} title={`${largas} sin cambios desde hace ${tipo === "bloqueada" ? 7 : 28} días o más`}>{n}</b> : <>{n}</>);

function Lineas({ semanas, series, titulo }: { semanas: SemanaEv[]; titulo: string; series: { campo: keyof SemanaEv; nombre: string; clase: string }[] }) {
  const valores = series.flatMap((s) => semanas.map((x) => x[s.campo] as number | null).filter((v): v is number => v !== null));
  const tope = Math.ceil(Math.max(5, ...valores) / 5) * 5;
  const W = 720, H = 190, izq = 34, der = 50, base = H - 22, alto = base - 12, paso = (W - izq - der) / (semanas.length - 1);
  const x = (i: number) => izq + i * paso, y = (v: number) => base - (v / tope) * alto;
  return (
    <div>
      <h3>{titulo}</h3>
      <div className="row leyenda">{series.map((s) => <span key={s.clase}><i className={s.clase} /> {s.nombre}</span>)}</div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" className="ritmo" role="img" aria-label={titulo}>
        {[0, 0.5, 1].map((f) => <g key={f}><line x1={izq} x2={W - der} y1={y(f * tope)} y2={y(f * tope)} stroke="var(--line)" /><text x={izq - 6} y={y(f * tope) + 4} textAnchor="end">{Math.round(f * tope)}</text></g>)}
        {semanas.map((w, i) => (
          <g key={w.semana} className="semana">
            <rect x={x(i) - paso / 2} y={0} width={paso} height={base} fill="transparent" />
            {i % 2 === 1 && <text x={x(i)} y={H - 6} textAnchor="middle">{dia(w.semana)}</text>}
            <title>{`Semana del ${dia(w.semana)}: ${series.map((s) => `${s.nombre} ${w[s.campo] ?? "sin dato"}`).join(", ")}`}</title>
          </g>
        ))}
        {series.map((s) => {
          const puntos = semanas.map((w, i) => ({ i, v: w[s.campo] as number | null })).filter((p): p is { i: number; v: number } => p.v !== null);
          const ultimo = puntos.at(-1);
          return (
            <g key={s.clase} className={`linea ${s.clase}`} pointerEvents="none">
              {puntos.length > 1 && <polyline points={puntos.map((p) => `${x(p.i)},${y(p.v)}`).join(" ")} fill="none" strokeWidth={2} />}
              {ultimo && <><circle cx={x(ultimo.i)} cy={y(ultimo.v)} r={4} /><text x={x(ultimo.i) + 8} y={y(ultimo.v) + 4}>{ultimo.v}</text></>}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export default function Evoluciones({ ev }: { ev: Evolucion }) {
  return (
    <section className="card stack">
      <h2 style={{ margin: 0 }}>Evolución (12 semanas)</h2>
      <Lineas titulo="Avance" semanas={ev.semanas} series={[{ campo: "total", nombre: "Total", clase: "s1" }, { campo: "hechas", nombre: "Cerradas", clase: "s2" }]} />
      <p className="muted">Reconstruido con las fechas de creación y cierre: es aproximado, no refleja cuándo se descartó o sacó algo del ámbito.</p>
      <Lineas titulo="Bloqueadas, en revisión y paradas" semanas={ev.semanas} series={[{ campo: "bloqueadas", nombre: "Bloqueadas", clase: "s1" }, { campo: "enRevision", nombre: "En revisión", clase: "s2" }, { campo: "paradas", nombre: "Paradas", clase: "s3" }]} />
      <p className="muted">{ev.desde ? `Se guarda desde el ${dia(ev.desde)}: antes de esa fecha no hay dato.` : "Se empezará a guardar en la próxima sincronización."}</p>
      <details><summary className="muted">Ver como tabla</summary>
        <div className="tabla-scroll"><table className="tabla"><thead><tr><th>Semana del</th><th>Total</th><th>Cerradas</th><th>Bloqueadas</th><th>En revisión</th><th>Paradas</th></tr></thead>
          <tbody>{ev.semanas.map((w) => <tr key={w.semana}><td>{dia(w.semana)}</td><td>{w.total}</td><td>{w.hechas}</td><td>{w.bloqueadas ?? "—"}</td><td>{w.enRevision ?? "—"}</td><td>{w.paradas ?? "—"}</td></tr>)}</tbody></table></div>
      </details>
    </section>
  );
}
