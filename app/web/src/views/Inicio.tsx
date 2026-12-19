import { hayDatosNuevos } from "../refresco";
import { useEffect, useState } from "react";
import { ArrowRight, Check, Copy, FolderOpen, GraduationCap, Loader2, Plug, Puzzle, RefreshCw, FileText, Folder } from "lucide-react";
import { ConexionClaude } from "./Conexion";
import { api, copiar, escucharEventos, type Estado, type Evento, type Paso, type Cartera, type NodoArbol } from "../api";
import { ir, useAviso, useCarga } from "../ui";
import { LineaEvento } from "./Actividad";
import { BotonVaciarEjemplo } from "./Cartera";
import MiSemana from "./MiSemana";

const PREGUNTA = "¿Qué proyectos llevo en Atalaya? Resúmeme cómo están agrupados.";

function AccionPaso({ paso, estado, recargar }: { paso: Paso; estado: Estado; recargar: () => void }) {
  const avisar = useAviso();
  const [ocupado, setOcupado] = useState(false);
  const [conexion, setConexion] = useState(false);
  const hacer = async (fn: () => Promise<unknown>, ok: string) => {
    setOcupado(true);
    try { await fn(); avisar(ok, "ok"); recargar(); } catch (e) { avisar((e as Error).message, "err"); } finally { setOcupado(false); }
  };
  if (ocupado) return <Loader2 size={16} className="spin" />;
  switch (paso.id) {
    case "extension":
      return (
        <div className="row">
          {!paso.hecho && !paso.registrado && paso.claudeEncontrado && (
            <button className="btn sm primary" onClick={() => hacer(() => api("/api/claude/registrar", { method: "POST" }), "Registrado: cierra Claude Desktop del todo y vuelve a abrirlo")}><Plug size={14} /> Conectar</button>
          )}
          <button className="btn sm" onClick={() => setConexion(true)}><Puzzle size={14} /> {paso.hecho ? "Ver" : "Otras formas"}</button>
          {conexion && <ConexionClaude raiz={estado.raiz} onClose={() => setConexion(false)} onCambio={recargar} />}
        </div>
      );
    case "cartera":
      if (!paso.ejemplos && !paso.propios) {
        return (
          <div className="row">
            <button className="btn sm primary" onClick={() => ir("cartera")}>Crear la mía</button>
            <button className="btn sm" onClick={() => hacer(() => api("/api/cartera/ejemplo", { method: "POST" }), "Cartera de ejemplo creada: practica con ella y vacíala cuando quieras")}>Probar con el ejemplo</button>
          </div>
        );
      }
      return (
        <div className="row">
          <button className="btn sm" onClick={() => ir("cartera")}>Ver cartera <ArrowRight size={14} /></button>
          <BotonVaciarEjemplo sm ejemplos={paso.ejemplos ?? 0} onHecho={recargar} />
        </div>
      );
    case "sistema":
      return <button className="btn sm" onClick={() => ir(paso.conexiones ? "plugins" : "plugins/conexiones")}>{paso.conexiones ? "Ir a Plugins" : "Añadir conexión"} <ArrowRight size={14} /></button>;
    case "ambito":
      return <button className="btn sm" onClick={() => ir("cartera")}>Ir a Cartera <ArrowRight size={14} /></button>;
    case "chat":
      return <button className="btn sm" onClick={async () => avisar((await copiar(PREGUNTA)) ? "Pregunta copiada: pégala en Claude Desktop" : PREGUNTA)}><Copy size={14} /> Copiar pregunta</button>;
    case "code":
      return (
        <div className="row">
          <button className="btn sm" onClick={async () => avisar((await copiar(estado.raiz)) ? "Ruta copiada" : estado.raiz)}><Copy size={14} /> Copiar ruta</button>
          <button className="btn sm" title="Abrir la carpeta" aria-label="Abrir la carpeta" onClick={() => hacer(() => api("/api/carpeta/abrir", { method: "POST" }), "Carpeta abierta")}><FolderOpen size={14} /></button>
        </div>
      );
    default:
      return null;
  }
}

/** Resumen de la cartera real, para cuando ya no hacen falta los primeros pasos. */
function MiCartera() {
  const { datos } = useCarga(() => api<Cartera>("/api/cartera"));
  const fila = (n: NodoArbol, nivel: number): JSX.Element[] => [
    <a key={n.id} href={`#/nodo/${n.id}`} className="sesion row" style={{ textDecoration: "none", color: "inherit", marginLeft: nivel * 18 }}>
      {n.tipo === "grupo" ? <Folder size={15} color="var(--grupo)" /> : <FileText size={15} />} {n.nombre}
    </a>,
    ...n.hijos.flatMap((h) => fila(h, nivel + 1)),
  ];
  return (
    <section className="card">
      <div className="row between"><h2>Mi cartera</h2><a href="#/cartera" className="muted">Abrir</a></div>
      <div className="stack" style={{ gap: 6 }}>{datos?.cartera.flatMap((n) => fila(n, 0))}</div>
    </section>
  );
}

export default function Inicio({ estado, recargar }: { estado: Estado | null; recargar: () => void }) {
  const [eventos, setEventos] = useState<Evento[]>([]);
  const [verPasos, setVerPasos] = useState(false);
  useEffect(() => {
    api<{ eventos: Evento[] }>("/api/eventos?limite=8").then((r) => setEventos(r.eventos)).catch(() => {});
    return escucharEventos((e) => { setEventos((l) => [e, ...l].slice(0, 8)); if (e.fuente === "pasarela" || e.fuente === "code") recargar(); });
  }, [recargar]);

  if (!estado) return <div className="empty"><Loader2 className="spin" /></div>;
  const hechos = estado.primerosPasos.filter((p) => p.hecho).length;
  const total = estado.primerosPasos.length;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Inicio</h1>
          <p className="muted">{hechos === total ? "Tu cartera, de un vistazo." : "Te quedan pasos por completar para tener Atalaya preparado."}</p>
        </div>
        <button className="btn" onClick={() => { recargar(); hayDatosNuevos(); }}><RefreshCw size={15} /> Actualizar</button>
      </div>
      <MiSemana />
      <div className="grid dos">
        <div className="stack">
        {hechos === total && <MiCartera />}
        {hechos === total && !verPasos ? (
          <section className="card row between"><span><Check size={15} style={{ verticalAlign: -3 }} /> Primeros pasos completados ({total} de {total})</span><button className="btn sm ghost" onClick={() => setVerPasos(true)}>Ver los pasos</button></section>
        ) : <section className="card">
          <div className="row between"><h2>Primeros pasos</h2><span className="muted">{hechos} de {total}</span></div>
          <div className="progreso" style={{ marginBottom: 12 }}><div style={{ width: `${(hechos / total) * 100}%` }} /></div>
          <div className="pasos">
            {estado.primerosPasos.map((p, i) => (
              <div key={p.id} className={`paso${p.hecho ? " hecho" : ""}`}>
                <div className="marca">{p.hecho ? <Check size={14} /> : i + 1}</div>
                <div><div className="titulo">{p.titulo}</div><div className="detalle">{p.detalle}</div></div>
                <AccionPaso paso={p} estado={estado} recargar={recargar} />
              </div>
            ))}
          </div>
        </section>}
        </div>
        <div className="stack">
          <section className="card">
            <h2><GraduationCap size={18} style={{ verticalAlign: -3 }} /> Tutorial</h2>
            <p className="text-2">Doce lecciones cortas: cómo encaja todo, tu cartera y tu sistema de gestión, el espejo, el seguimiento semanal, la memoria, los riesgos, los cambios con IA y cómo pedírselo a Claude.</p>
            <button className="btn primary" onClick={() => ir("ayuda/tutorial/como-funciona")}>Empezar el tutorial</button>
            <button className="btn ghost" onClick={() => ir("ayuda/manual")}>Leer el manual</button>
          </section>
          <section className="card">
            <div className="row between"><h2>Actividad reciente</h2><a href="#/actividad" className="muted">Ver todo</a></div>
            {eventos.length ? eventos.map((e, i) => <LineaEvento key={`${e.ts}-${i}`} e={e} compacta />) : <p className="muted">Aún no hay actividad. Aparecerá aquí en cuanto Claude use Atalaya.</p>}
          </section>
        </div>
      </div>
    </>
  );
}
