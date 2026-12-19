import { useState } from "react";
import { FileText, Folder } from "lucide-react";
import { api } from "../api";
import Markdown from "../Markdown";
import { ir, useCarga, pulsable } from "../ui";
import Mapa, { type Nodo } from "./Mapa";


export default function Memoria({ seleccion }: { seleccion?: string }) {
  const { datos, recargar } = useCarga(() => api<{ nodos: Nodo[] }>("/api/memoria"));
  const [buscar, setBuscar] = useState("");
  const [mapa, setMapa] = useState(false);
  const nodos = datos?.nodos ?? [];
  const q = buscar.trim().toLowerCase();
  // El elegido y, si es un grupo, lo que cuelga de él
  const i = nodos.findIndex((n) => n.id === seleccion);
  let elegidos = nodos;
  if (i >= 0) { let j = i + 1; while (j < nodos.length && nodos[j].nivel > nodos[i].nivel) j++; elegidos = nodos.slice(i, j); }
  const notas = elegidos.flatMap((n) => n.notas.map((x) => ({ ...x, de: n.nombre, id: n.id })))
    .filter((x) => !q || `${x.titulo} ${x.texto}`.toLowerCase().includes(q))
    .sort((a, b) => b.fecha.localeCompare(a.fecha));
  const total = nodos.reduce((s, n) => s + n.notas.length, 0);
  return (
    <>
      <div className="page-head">
        <div><h1>Memoria</h1><p className="muted">Lo que Atalaya va recordando de cada grupo y proyecto: decisiones, acuerdos, riesgos y pendientes.</p></div>
        <button className="btn" onClick={recargar}>Actualizar</button>
      </div>
      <div className="tabs">
        <button className={`tab${!mapa ? " on" : ""}`} onClick={() => setMapa(false)}>Notas</button>
        <button className={`tab${mapa ? " on" : ""}`} onClick={() => setMapa(true)}>Mapa</button>
      </div>
      {mapa ? <Mapa nodos={nodos} /> : <div className="cartera">
        <section className="card arbol">
          <div className={`item${i < 0 ? " on" : ""}`} {...pulsable(() => ir("memoria"))}><span className="nombre">Toda la cartera</span><span className="muted">{total}</span></div>
          {nodos.map((n) => (
            <div key={n.id} className={`item${n.id === seleccion ? " on" : ""}`} style={{ paddingLeft: 8 + n.nivel * 16 }} {...pulsable(() => ir(`memoria/${n.id}`))}>
              {n.tipo === "grupo" ? <Folder size={15} color="var(--grupo)" /> : <FileText size={15} />}
              <span className="nombre">{n.nombre}</span><span className="muted">{n.notas.length || ""}</span>
            </div>
          ))}
        </section>
        <div className="stack">
          <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar en las notas" />
          {notas.length ? notas.map((x) => (
            <section key={`${x.id}/${x.fichero}`} className="card">
              <div className="row between"><h3 style={{ margin: 0 }}>{x.titulo}</h3><span className="muted"><a href={`#/nodo/${x.id}`}>{x.de}</a> · {x.fecha}</span></div>
              <Markdown texto={x.texto} />
            </section>
          )) : <div className="card empty">{q ? "Ninguna nota contiene ese texto." : "Todavía no hay notas. Pídele a Claude «apunta en <proyecto> que…»."}</div>}
        </div>
      </div>}
    </>
  );
}
