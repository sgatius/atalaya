// Mapa de la memoria como sistemas solares: cada grupo es un sol con sus proyectos (y subgrupos) en órbita; un
// proyecto sin grupo es su propio sol. Las notas son las lunas de su grupo o proyecto.
import { useEffect, useMemo, useRef, useState } from "react";
import { Maximize2, Pause, Play } from "lucide-react";
import Markdown from "../Markdown";
import { ir } from "../ui";

export type Nota = { fichero: string; fecha: string; titulo: string; texto: string };
export type Nodo = { id: string; nombre: string; tipo: string; nivel: number; notas: Nota[] };
type Astro = Nodo & { hijos: Astro[]; radio: number; orbita: number; alcance: number };

const MAX_LUNAS = 16;

function arbol(nodos: Nodo[]): Astro[] {
  const raiz: Astro[] = [];
  const pila: Astro[] = [];
  for (const n of nodos) {
    const a: Astro = { ...n, hijos: [], radio: n.nivel === 0 ? 24 : 13, orbita: 0, alcance: 0 };
    pila.length = n.nivel;
    (n.nivel ? pila[n.nivel - 1].hijos : raiz).push(a);
    pila[n.nivel] = a;
  }
  const medir = (a: Astro) => {
    a.hijos.forEach(medir);
    const lunas = a.radio + 28;
    const mayor = Math.max(0, ...a.hijos.map((h) => h.alcance));
    // La órbita deja sitio a las lunas propias, a los satélites del hijo y a todos los hijos sin pisarse
    a.orbita = a.hijos.length ? Math.max(lunas + mayor + 18, (a.hijos.length * (mayor * 2 + 12)) / (Math.PI * 2)) : 0;
    a.alcance = a.hijos.length ? a.orbita + mayor : lunas;
  };
  raiz.forEach(medir);
  return raiz;
}

export default function Mapa({ nodos }: { nodos: Nodo[] }) {
  const sistemas = useMemo(() => arbol(nodos), [nodos]);
  const [t, setT] = useState(0);
  const [pausa, setPausa] = useState(() => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);
  const [encima, setEncima] = useState(false);
  const [nota, setNota] = useState<(Nota & { de: string }) | null>(null);
  const [vista, setVista] = useState({ x: 0, y: 0, k: 1 });
  const arrastre = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (pausa || encima) return; // se detiene al acercar el ratón a un astro, para poder pulsarlo
    let antes = performance.now();
    let raf = requestAnimationFrame(function paso(ahora) {
      setT((x) => x + (ahora - antes) / 1000);
      antes = ahora;
      raf = requestAnimationFrame(paso);
    });
    return () => cancelAnimationFrame(raf);
  }, [pausa, encima]);

  // Los sistemas se colocan en rejilla
  const columnas = Math.max(1, Math.ceil(Math.sqrt(sistemas.length)));
  const celda = Math.max(180, ...sistemas.map((s) => s.alcance * 2 + 70));
  const ancho = columnas * celda;
  const alto = Math.max(1, Math.ceil(sistemas.length / columnas)) * celda;

  const pintar = (a: Astro, x: number, y: number): React.ReactNode => {
    const sol = a.nivel === 0;
    const color = sol ? "var(--warn)" : a.tipo === "grupo" ? "var(--grupo)" : "var(--accent)";
    const lunas = a.notas.slice(0, MAX_LUNAS);
    return (
      <g key={a.id}>
        {a.orbita > 0 && <circle cx={x} cy={y} r={a.orbita} fill="none" stroke="var(--text)" strokeOpacity={0.22} strokeDasharray="2 5" />}
        {lunas.map((n, i) => {
          const ang = (i / lunas.length) * Math.PI * 2 - t * 0.35;
          const lx = x + Math.cos(ang) * (a.radio + 16);
          const ly = y + Math.sin(ang) * (a.radio + 16);
          return (
            <circle key={n.fichero} cx={lx} cy={ly} r={5} fill="var(--text)" style={{ cursor: "pointer", opacity: nota?.fichero === n.fichero ? 1 : 0.65 }}
              onMouseEnter={() => setEncima(true)} onMouseLeave={() => setEncima(false)} onClick={() => setNota({ ...n, de: a.nombre })}>
              <title>{n.titulo}</title>
            </circle>
          );
        })}
        <g className="astro" style={{ cursor: "pointer" }} onMouseEnter={() => setEncima(true)} onMouseLeave={() => setEncima(false)} onClick={() => ir(`nodo/${a.id}`)}>
          <circle cx={x} cy={y} r={a.radio} fill={color} style={{ filter: `drop-shadow(0 0 ${sol ? 14 : 7}px ${color})` }} />
          <text x={x} y={y + a.radio + 34} textAnchor="middle" fill="var(--text)" fontSize={sol ? 15 : 12} fontWeight={sol ? 700 : 500}>{a.nombre}</text>
          <title>{`${a.nombre} · ${a.tipo} · ${a.notas.length} notas`}</title>
        </g>
        {a.hijos.map((h, i) => {
          const ang = (i / a.hijos.length) * Math.PI * 2 + t * (sol ? 0.08 : 0.16);
          return pintar(h, x + Math.cos(ang) * a.orbita, y + Math.sin(ang) * a.orbita);
        })}
      </g>
    );
  };

  if (!sistemas.length) return <div className="card empty">Tu cartera está vacía.</div>;
  return (
    <div className="stack">
      <section className="card mapa">
        <div className="row between">
          <span className="muted">Sol: grupo (o proyecto sin grupo) · Planetas: sus proyectos · Lunas: notas. Rueda para acercar, arrastra para moverte.</span>
          <div className="row">
            <button className="btn sm" onClick={() => setPausa(!pausa)}>{pausa ? <Play size={14} /> : <Pause size={14} />} {pausa ? "Animar" : "Pausar"}</button>
            <button className="btn sm" onClick={() => setVista({ x: 0, y: 0, k: 1 })}><Maximize2 size={14} /> Centrar</button>
          </div>
        </div>
        <svg width="100%" height="560" viewBox={`0 0 ${ancho} ${alto}`} style={{ cursor: "grab", touchAction: "none" }}
          onWheel={(e) => setVista((v) => ({ ...v, k: Math.min(6, Math.max(0.3, v.k * (e.deltaY < 0 ? 1.1 : 1 / 1.1))) }))}
          onPointerDown={(e) => { arrastre.current = { x: e.clientX, y: e.clientY }; }}
          onPointerUp={() => { arrastre.current = null; }} onPointerLeave={() => { arrastre.current = null; }}
          onPointerMove={(e) => {
            const a = arrastre.current;
            if (!a) return;
            const escala = Math.max(ancho / e.currentTarget.clientWidth, alto / e.currentTarget.clientHeight);
            const dx = (e.clientX - a.x) * escala, dy = (e.clientY - a.y) * escala;
            arrastre.current = { x: e.clientX, y: e.clientY };
            setVista((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
          }}>
          <g transform={`translate(${vista.x + ancho / 2} ${vista.y + alto / 2}) scale(${vista.k}) translate(${-ancho / 2} ${-alto / 2})`}>
            {sistemas.map((s, i) => pintar(s, (i % columnas) * celda + celda / 2, Math.floor(i / columnas) * celda + celda / 2))}
          </g>
        </svg>
      </section>
      {nota && (
        <section className="card">
          <div className="row between"><h3 style={{ margin: 0 }}>{nota.titulo}</h3><span className="muted">{nota.de} · {nota.fecha} <button className="btn sm ghost" onClick={() => setNota(null)}>Cerrar</button></span></div>
          <Markdown texto={nota.texto} />
        </section>
      )}
    </div>
  );
}
