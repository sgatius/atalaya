import { hayDatosNuevos, useRefresco } from "../refresco";
import { useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { api, fecha } from "../api";
import Markdown from "../Markdown";
import { useAviso, useCarga } from "../ui";
import { Avance } from "./Evolucion";

type Elemento = { clave: string; url: string; titulo: string; tipo: string; tipoNativo: string; estado: string; estadoNativo: string; responsable: { nombre: string } | null; padre: { clave: string; titulo?: string; tipo?: string } | null; conDescripcion?: boolean };
type Foto = { sincronizado: string | null; error: string | null; ambito?: string; total?: number; truncado?: boolean; novedades: { cuando: string; clave: string; titulo: string; que: string }[] } | null;
type Datos = { ajustes: { activo: boolean; minutos: number }; intervalos: number[]; estado?: Foto; elementos?: Elemento[]; proyectos?: { id: string; nombre: string; estado: Foto; cuenta: Record<string, number> }[] };

const ESTADOS: [string, string][] = [["por-hacer", "Por hacer"], ["en-curso", "En curso"], ["hecho", "Hecho"], ["cancelado", "Cancelado"]];
const cada = (m: number) => (m < 60 ? `${m} min` : `${m / 60} h`);

/** La descripción se pide al desplegar la issue por primera vez. */
function Issue({ nodo, e }: { nodo: string; e: Elemento }) {
  const [abierta, setAbierta] = useState(false);
  const [texto, setTexto] = useState<string | null>(null);
  const abrir = (o: boolean) => {
    setAbierta(o);
    if (o && texto === null && e.conDescripcion) api<{ descripcion: string }>(`/api/nodo/${encodeURIComponent(nodo)}/espejo/${encodeURIComponent(e.clave)}`).then((r) => setTexto(r.descripcion)).catch(() => setTexto("No se ha podido leer la descripción."));
  };
  return (
    <details onToggle={(ev) => abrir(ev.currentTarget.open)}>
      <summary><span className="mono">{e.clave}</span> {e.titulo} <span className="muted">· {e.tipoNativo} · {e.estadoNativo}{e.responsable ? ` · ${e.responsable.nombre}` : ""}</span></summary>
      {abierta && <>
        <p><a href={e.url} target="_blank" rel="noreferrer">Abrir en el sistema</a>{e.padre ? ` · dentro de ${e.padre.clave}` : ""}</p>
        {!e.conDescripcion ? <p className="muted">Sin descripción.</p> : texto === null ? <p className="muted">Cargando…</p> : <Markdown texto={texto} />}
      </>}
    </details>
  );
}

type Grupo = { clave: string; titulo: string; epica?: Elemento; elementos: { e: Elemento; nivel: number }[] };

/**
 * Agrupa por la épica de la que cuelga cada elemento, subiendo por sus padres (una subtarea va con la épica de su
 * historia, debajo de ella). Si por el camino no hay épica, por el padre más alto que se conozca.
 */
function porEpica(todos: Elemento[]): Grupo[] {
  const porClave = new Map(todos.map((e) => [e.clave, e]));
  const grupos = new Map<string, Grupo>();
  const grupo = (clave: string, titulo: string) => {
    let g = grupos.get(clave);
    if (!g) grupos.set(clave, (g = { clave, titulo, elementos: [] }));
    return g;
  };
  const sitio = new Map<string, { raiz: string; titulo: string; cadena: string[] }>();
  const situar = (e: Elemento) => {
    const cadena = [e.clave];
    let actual: Elemento = e;
    for (;;) {
      const p: Elemento["padre"] = actual.padre;
      if (!p || cadena.includes(p.clave)) return { raiz: actual === e ? "" : actual.clave, titulo: actual === e ? "" : actual.titulo, cadena };
      const conocido = porClave.get(p.clave);
      if (p.tipo === "epica" || conocido?.tipo === "epica" || !conocido) return { raiz: p.clave, titulo: conocido?.titulo ?? p.titulo ?? "", cadena };
      cadena.unshift(p.clave);
      actual = conocido;
    }
  };
  for (const e of todos) if (e.tipo !== "epica") sitio.set(e.clave, situar(e));
  // Un padre que no es épica pero encabeza un grupo va como cabecera, no dentro de «sin épica»
  const cabeceras = new Set([...sitio.values()].map((x) => x.raiz).filter(Boolean));
  for (const e of todos) if (e.tipo === "epica") grupo(e.clave, e.titulo).epica = e;
  const orden = [...sitio].sort(([, a], [, b]) => a.cadena.join(">").localeCompare(b.cadena.join(">"), "es", { numeric: true }));
  for (const [clave, x] of orden) {
    const e = porClave.get(clave)!;
    if (cabeceras.has(clave)) { grupo(clave, e.titulo).epica = e; continue; }
    grupo(x.raiz, x.titulo).elementos.push({ e, nivel: x.cadena.length - 1 });
  }
  return [...grupos.values()].sort((a, b) => Number(!a.clave) - Number(!b.clave) || a.clave.localeCompare(b.clave, "es", { numeric: true }));
}

function Epica({ nodo, g, visibles, abrir }: { nodo: string; g: Grupo; visibles: Set<string>; abrir: boolean }) {
  const [abierto, setAbierto] = useState(false);
  const dentro = g.elementos.filter((x) => visibles.has(x.e.clave));
  // Como en el Resumen: lo cancelado no cuenta para el avance
  const vivas = g.elementos.filter((x) => x.e.estado !== "cancelado");
  const hechas = vivas.filter((x) => x.e.estado === "hecho").length;
  const canceladas = g.elementos.length - vivas.length;
  const ver = abrir || abierto;
  return (
    <details className="grupo-epica" open={ver} onToggle={(ev) => { if (!abrir) setAbierto(ev.currentTarget.open); /* lo que abre el filtro no se recuerda */ }}>
      <summary>
        <div className="epica-fila"><span>
        {g.clave ? <><span className="mono">{g.clave}</span> <b>{g.titulo}</b></> : <b>Sin épica</b>}{" "}
        <span className="muted">· {g.elementos.length ? `${hechas} de ${vivas.length} hechas${canceladas ? ` · ${canceladas} ${canceladas === 1 ? "cancelada" : "canceladas"}` : ""}` : "sin elementos"}{dentro.length !== g.elementos.length ? ` · ${dentro.length} con el filtro` : ""}{g.epica ? ` · ${g.epica.estadoNativo}` : ""}</span>
        </span>{vivas.length > 0 && <Avance v={Math.round((hechas / vivas.length) * 100)} />}</div>
      </summary>
      {ver && (
        <div className="stack" style={{ gap: 4 }}>
          {g.epica && visibles.has(g.epica.clave) && <Issue nodo={nodo} e={g.epica} />}
          {dentro.map((x) => <div key={x.e.clave} style={{ marginLeft: x.nivel * 18 }}><Issue nodo={nodo} e={x.e} /></div>)}
        </div>
      )}
    </details>
  );
}

const LS_EPICAS = "atalaya.issues.porEpica";
const leerAgrupar = () => { try { return localStorage.getItem(LS_EPICAS) !== "no"; } catch { return true; } };

/** Estado del proyecto según la foto local de su ámbito en el sistema de gestión (solo lectura). */
export default function Espejo({ id }: { id: string }) {
  const avisar = useAviso();
  const { datos: d, error: falloCarga, recargar } = useCarga(() => api<Datos>(`/api/nodo/${encodeURIComponent(id)}/espejo`), [id]);
  useRefresco(recargar);
  const [ocupado, setOcupado] = useState(false);
  const [filtro, setFiltro] = useState("");
  const [estado, setEstado] = useState("");
  const [ver, setVer] = useState(100);
  const [agrupar, setAgrupar] = useState(leerAgrupar);
  const cambiarAgrupar = (v: boolean) => { setAgrupar(v); try { localStorage.setItem(LS_EPICAS, v ? "si" : "no"); } catch {} };
  if (!d) return falloCarga ? <section className="card error">{falloCarga}</section> : null;
  const grupo = !!d.proyectos;
  const ajustar = async (cambios: Partial<Datos["ajustes"]>) => { try { await api("/api/espejo", { method: "PUT", body: cambios }); await recargar(); } catch (e) { avisar((e as Error).message, "err"); } };
  const sincronizar = async () => {
    setOcupado(true);
    try {
      for (const p of grupo ? d.proyectos!.map((x) => x.id) : [id]) {
        const r = await api<NonNullable<Foto>>(`/api/nodo/${encodeURIComponent(p)}/espejo`, { method: "POST" });
        if (r.error) avisar(r.error, "err");
      }
      hayDatosNuevos();
    } catch (e) { avisar((e as Error).message, "err"); } finally { setOcupado(false); }
  };
  const todos = d.elementos ?? [];
  const q = filtro.trim().toLowerCase();
  const filtrados = todos.filter((e) => (!estado || e.estado === estado) && (!q || `${e.clave} ${e.titulo} ${e.responsable?.nombre ?? ""}`.toLowerCase().includes(q)));
  const visibles = new Set(filtrados.map((e) => e.clave));
  const grupos = agrupar ? porEpica(todos).filter((g) => (g.epica && visibles.has(g.epica.clave)) || g.elementos.some((x) => visibles.has(x.e.clave))) : [];
  return (
    <section className="card stack">
      <div className="row between">
        <h2 style={{ margin: 0 }}>Estado en el sistema de gestión</h2>
        <button className="btn sm primary" disabled={ocupado} onClick={sincronizar}>{ocupado ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />} Sincronizar ahora</button>
      </div>
      <div className="row">
        <label className="check"><input type="checkbox" checked={d.ajustes.activo} onChange={(e) => ajustar({ activo: e.target.checked })} /> Sincronizar solo cada</label>
        <select style={{ width: "auto" }} value={d.ajustes.minutos} onChange={(e) => ajustar({ minutos: Number(e.target.value) })}>{d.intervalos.map((m) => <option key={m} value={m}>{cada(m)}</option>)}</select>
        <span className="muted">Vale para todos los proyectos, mientras Atalaya esté en marcha. Solo lee.</span>
      </div>
      {grupo ? (d.proyectos!.map((p) => (
        <a key={p.id} href={`#/nodo/${p.id}`} className="sesion row between" style={{ textDecoration: "none", color: "inherit" }}>
          <b>{p.nombre}</b>
          <span className="muted">{p.estado?.sincronizado ? `${ESTADOS.map(([k, n]) => `${n} ${p.cuenta[k]}`).join(" · ")} — ${fecha(p.estado.sincronizado)}` : p.estado?.error ?? "sin sincronizar"}</span>
        </a>
      ))) : <>
        {d.estado?.error && <p className="error">{d.estado.error}</p>}
        {!d.estado?.sincronizado ? <p className="muted">Todavía no hay foto de este proyecto.</p> : <>
          <p className="muted">{d.estado.ambito} · {d.estado.total} elementos · foto de {fecha(d.estado.sincronizado)}{d.estado.truncado ? " · incompleta: hay más de 2000" : ""}</p>
          <div><div className="segmentos" role="group" aria-label="Filtrar por estado">
            {[["", "Todas"], ...ESTADOS].map(([k, n]) => { const c = k ? todos.filter((e) => e.estado === k).length : todos.length; return <button key={k} aria-pressed={estado === k} disabled={!c && estado !== k} onClick={() => { setEstado(k); setVer(100); }}>{n} <span className="cuenta">{c}</span></button>; })}
          </div></div>
          {d.estado.novedades.length > 0 && <details><summary>Novedades ({d.estado.novedades.length})</summary>{d.estado.novedades.slice(0, 50).map((n, i) => <div key={i}><span className="muted">{fecha(n.cuando)}</span> <b>{n.clave}</b> {n.que} <span className="muted">{n.titulo}</span></div>)}</details>}
          <input value={filtro} onChange={(e) => { setFiltro(e.target.value); setVer(100); }} placeholder="Filtrar por clave, título o responsable" />
          <label className="check"><input type="checkbox" checked={agrupar} onChange={(e) => cambiarAgrupar(e.target.checked)} /> Agrupar por épica</label>
          {agrupar ? (
            <div className="stack" style={{ gap: 6 }}>
              {grupos.map((g) => <Epica key={g.clave} nodo={id} g={g} visibles={visibles} abrir={grupos.length === 1 || !!q || (!!estado && filtrados.length <= 40)} />)}
              {!grupos.length && <p className="muted">Nada con ese filtro.</p>}
            </div>
          ) : (
            <>
              <div className="stack" style={{ gap: 4 }}>
                {filtrados.slice(0, ver).map((e) => <Issue key={e.clave} nodo={id} e={e} />)}
              </div>
              {filtrados.length > ver && <button className="btn sm ghost" onClick={() => setVer(ver + 200)}>Ver más ({filtrados.length - ver})</button>}
            </>
          )}
        </>}
      </>}
    </section>
  );
}
