import { pulsable } from "../ui";
import { useEffect, useState } from "react";
import { AlertTriangle, Bot, CircleStop, LogIn, LogOut, MessageSquare, Radio, Wrench } from "lucide-react";
import { api, escucharEventos, fecha, hora, type Evento, type Sesion } from "../api";

const nombreTool = (t?: string) => (t || "").replace(/^mcp__[^_]+(?:_[^_]+)*?__/, "");

function icono(e: Evento) {
  if (e.tipo === "error" || e.ok === false) return <AlertTriangle size={15} color="var(--err)" />;
  if (e.tipo === "UserPromptSubmit") return <MessageSquare size={15} color="var(--accent)" />;
  if (e.tipo === "Stop") return <Bot size={15} color="var(--ok)" />;
  if (e.tipo === "SessionStart" || e.tipo === "inicio") return <LogIn size={15} />;
  if (e.tipo === "SessionEnd") return <LogOut size={15} />;
  if (e.tipo === "SubagentStart" || e.tipo === "SubagentStop") return <Bot size={15} />;
  return <Wrench size={15} />;
}

function titulo(e: Evento): string {
  switch (e.tipo) {
    case "tool": return `${e.tool}${e.plugin && e.plugin !== "pm-core" ? ` · ${e.plugin}` : ""}`;
    case "PostToolUse": return nombreTool(e.tool);
    case "UserPromptSubmit": return "Petición del PM";
    case "Stop": return "Respuesta de Claude";
    case "SessionStart": return "Empieza una sesión de la pestaña Code";
    case "SessionEnd": return `Termina la sesión${e.motivo ? ` (${e.motivo})` : ""}`;
    case "SubagentStart": return `Empieza el subagente ${e.agente ?? ""}`;
    case "SubagentStop": return `Termina el subagente ${e.agente ?? ""}`;
    case "inicio": return "Claude ha arrancado Atalaya";
    case "error": return `Error${e.plugin ? ` en ${e.plugin}` : ""}`;
    default: return e.tipo;
  }
}

export function LineaEvento({ e, compacta, nuevo }: { e: Evento; compacta?: boolean; nuevo?: boolean }) {
  const args = e.args && typeof e.args === "object" && Object.keys(e.args as object).length ? JSON.stringify(e.args) : "";
  const texto = e.peticion || e.respuesta || "";
  return (
    <div className={`linea${nuevo ? " nuevo" : ""}`}>
      <span className="hora" title={fecha(e.ts)}>{hora(e.ts)}</span>
      <span className="icono">{icono(e)}</span>
      <div className="que">
        <div>{titulo(e)} {e.fuente === "pasarela" ? <span className="badge" title="Chat o Cowork de Claude Desktop (o pestaña Code) a través del servidor MCP de Atalaya">MCP</span> : e.fuente === "code" ? <span className="badge accent">Code</span> : null}</div>
        {!compacta && texto && <div className="bloque">{texto}</div>}
        {compacta && texto && <div className="sub">{texto}</div>}
        {args && <div className="sub mono" title={args}>{args}</div>}
        {!compacta && e.resultado && <div className="sub" title={e.resultado}>→ {e.resultado}</div>}
        {e.error && <div className="sub error">{e.error}</div>}
      </div>
      <span className="muted" style={{ fontSize: 11.5 }}>{e.ms !== undefined ? `${e.ms} ms` : ""}</span>
    </div>
  );
}

export default function Actividad() {
  const [pestana, setPestana] = useState<"todo" | "sesiones">("todo");
  const [eventos, setEventos] = useState<Evento[]>([]);
  const [nuevos, setNuevos] = useState<Set<string>>(new Set());
  const [sesiones, setSesiones] = useState<Sesion[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [deSesion, setDeSesion] = useState<Evento[]>([]);

  const cargarSesiones = () => api<{ sesiones: Sesion[] }>("/api/sesiones").then((r) => setSesiones(r.sesiones)).catch(() => {});
  useEffect(() => {
    api<{ eventos: Evento[] }>("/api/eventos?limite=300").then((r) => setEventos(r.eventos)).catch(() => {});
    cargarSesiones();
    return escucharEventos((e) => {
      setEventos((l) => [e, ...l].slice(0, 500));
      setNuevos((s) => new Set(s).add(e.ts));
      if (e.fuente === "code") cargarSesiones();
    });
  }, []);
  useEffect(() => {
    if (!sel) return;
    api<{ eventos: Evento[] }>(`/api/eventos?sesion=${encodeURIComponent(sel)}&limite=1000`).then((r) => setDeSesion(r.eventos.reverse())).catch(() => {});
  }, [sel, eventos]);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Actividad</h1>
          <p className="muted">Todo lo que Claude hace con Atalaya, en directo. <Radio size={13} className="pulse" style={{ verticalAlign: -2, color: "var(--ok)" }} /></p>
        </div>
      </div>
      <div className="tabs">
        <button className={`tab${pestana === "todo" ? " on" : ""}`} onClick={() => setPestana("todo")}>Todo</button>
        <button className={`tab${pestana === "sesiones" ? " on" : ""}`} onClick={() => setPestana("sesiones")}>Sesiones de la pestaña Code ({sesiones.length})</button>
      </div>
      {pestana === "todo" ? (
        <section className="card">
          <p className="muted" style={{ marginBottom: 8 }}>
            <span className="badge">MCP</span> = herramientas de Atalaya usadas desde el chat, Cowork o la pestaña Code. <span className="badge accent">Code</span> = sesiones completas de la pestaña Code abiertas sobre tu carpeta de Atalaya.
            Del chat normal solo se ve lo que pasa por Atalaya: la conversación vive en tu cuenta de Claude.
          </p>
          {eventos.length ? eventos.map((e, i) => <LineaEvento key={`${e.ts}-${i}`} e={e} nuevo={nuevos.has(e.ts)} />) : <div className="empty">Aún no hay actividad.</div>}
        </section>
      ) : (
        <div className="cartera">
          <section className="card stack">
            {sesiones.length ? sesiones.map((s) => (
              <div key={s.id} className={`sesion${sel === s.id ? " on" : ""}`} {...pulsable(() => setSel(s.id))}>
                <div className="row between">
                  <b style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 200 }}>{s.primeraPeticion || "(sin petición)"}</b>
                  {s.abierta ? <span className="badge ok">abierta</span> : <span className="badge"><CircleStop size={11} /> cerrada</span>}
                </div>
                <div className="muted" style={{ fontSize: 12 }}>{fecha(s.inicio)} · {s.peticiones} peticiones · {s.herramientas} herramientas{s.errores ? ` · ${s.errores} errores` : ""}</div>
              </div>
            )) : <p className="muted">No hay sesiones todavía. Abre la carpeta de Atalaya en la pestaña Code de Claude Desktop y pregunta algo.</p>}
          </section>
          <section className="card">
            {sel ? deSesion.map((e, i) => <LineaEvento key={`${e.ts}-${i}`} e={e} />) : <div className="empty">Elige una sesión para ver su conversación y lo que hizo Claude.</div>}
          </section>
        </div>
      )}
    </>
  );
}
