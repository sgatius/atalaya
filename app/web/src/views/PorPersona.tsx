export type Persona = { nombre: string | null; cuantas: number };

/** Filtro por persona de lo que requiere atención. `elegida`: undefined = todas; null = sin asignar. */
export default function PorPersona({ datos, elegida, onElegir }: { datos?: Persona[]; elegida: string | null | undefined; onElegir: (p: string | null | undefined) => void }) {
  if (!datos || datos.length < 2) return null;
  return (
    <div className="row" style={{ marginBottom: 8 }}>
      <span className="muted">Asignadas a:</span>
      {datos.map((p) => <button key={p.nombre ?? ""} className={`btn sm${elegida === p.nombre ? " primary" : ""}`} aria-pressed={elegida === p.nombre} onClick={() => onElegir(elegida === p.nombre ? undefined : p.nombre)}>{p.nombre ?? "sin asignar"} · {p.cuantas}</button>)}
    </div>
  );
}
