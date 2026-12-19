// Registro RAID: riesgos, incidencias, supuestos, dependencias y decisiones (de un nodo o de toda la cartera).
import { useState } from "react";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { api, type Cartera, type NodoArbol } from "../api";
import { Confirmar, Modal, useAviso, useCarga } from "../ui";
import { useRefresco } from "../refresco";

export const TIPO_RAID: Record<string, string> = { riesgo: "Riesgo", incidencia: "Incidencia", supuesto: "Supuesto", dependencia: "Dependencia", decision: "Decisión", accion: "Acción" };
const NIVEL = ["—", "Baja", "Media", "Alta"];
export type Entrada = {
  id: string; nodo: string; de: string; tipo: string; titulo: string; descripcion?: string; estado: "propuesto" | "abierto" | "cerrado"; probabilidad?: number | null; impacto?: number | null;
  severidad: number | null; responsable?: string; accion?: string; fechaLimite?: string; claves?: string[]; origen: string; vencida: boolean; sinAccion: boolean;
};
type Form = { nodo: string; entrada?: string; tipo: string; titulo: string; descripcion: string; probabilidad: string; impacto: string; responsable: string; accion: string; fechaLimite: string; claves: string; estado: string };

const aplanar = (ns: NodoArbol[], nivel = 0): { id: string; nombre: string; nivel: number }[] => ns.flatMap((n) => [{ id: n.id, nombre: n.nombre, nivel }, ...aplanar(n.hijos, nivel + 1)]);
const url = (nodo: string, entrada?: string) => `/api/nodo/${encodeURIComponent(nodo)}/raid${entrada ? `/${entrada}` : ""}`;

function Formulario({ inicial, nodos, onClose, onGuardado }: { inicial: Form; nodos: { id: string; nombre: string; nivel: number }[]; onClose: () => void; onGuardado: () => void }) {
  const avisar = useAviso();
  const [f, setF] = useState(inicial);
  const set = (k: keyof Form) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const decision = f.tipo === "decision";
  const accion = f.tipo === "accion";
  const guardar = async () => {
    const { nodo, entrada, ...datos } = f;
    try {
      await api(url(nodo, entrada), { method: entrada ? "PUT" : "POST", body: { ...datos, probabilidad: datos.probabilidad || null, impacto: datos.impacto || null } });
      avisar("Guardado", "ok");
      onGuardado();
    } catch (e) { avisar((e as Error).message, "err"); }
  };
  return (
    <Modal titulo={f.entrada ? `Editar ${f.entrada}` : "Nueva entrada"} onClose={onClose}>
      <div className="stack">
        <div className="grid dos" style={{ gridTemplateColumns: "1fr 1fr" }}>
          <label className="campo">Tipo<select value={f.tipo} onChange={set("tipo")} disabled={!!f.entrada}>{Object.entries(TIPO_RAID).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label className="campo">De<select value={f.nodo} onChange={set("nodo")} disabled={!!f.entrada}>{nodos.map((n) => <option key={n.id} value={n.id}>{"  ".repeat(n.nivel)}{n.nombre}</option>)}</select></label>
        </div>
        <label className="campo">Título<input autoFocus value={f.titulo} onChange={set("titulo")} /></label>
        <label className="campo">{decision ? "Qué se decidió y por qué" : "Descripción"}<textarea rows={3} value={f.descripcion} onChange={set("descripcion")} /></label>
        {!decision && !accion && (
          <>
            <div className="grid dos" style={{ gridTemplateColumns: "1fr 1fr" }}>
              <label className="campo">Probabilidad<select value={f.probabilidad} onChange={set("probabilidad")}>{NIVEL.map((n, i) => <option key={n} value={i || ""}>{n}</option>)}</select></label>
              <label className="campo">Impacto<select value={f.impacto} onChange={set("impacto")}>{NIVEL.map((n, i) => <option key={n} value={i || ""}>{n}</option>)}</select></label>
            </div>
            <label className="campo">Acción <span className="ayuda">Mitigación o siguiente paso</span><input value={f.accion} onChange={set("accion")} /></label>
          </>
        )}
        <div className="grid dos" style={{ gridTemplateColumns: "1fr 1fr" }}>
          <label className="campo">{decision ? "Quién la tomó" : "Responsable"}<input value={f.responsable} onChange={set("responsable")} /></label>
          {!decision && <label className="campo">Fecha límite<input type="date" value={f.fechaLimite} onChange={set("fechaLimite")} /></label>}
        </div>
        <label className="campo">Issues relacionadas<input value={f.claves} onChange={set("claves")} placeholder="ABC-12, ABC-40" /></label>
        {f.entrada && <label className="campo">Estado<select value={f.estado} onChange={set("estado")}><option value="propuesto">Propuesto</option><option value="abierto">{decision ? "Vigente" : "Abierto"}</option><option value="cerrado">{decision ? "Sin efecto" : "Cerrado"}</option></select></label>}
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button className="btn" onClick={onClose}>Cancelar</button>
          <button className="btn primary" disabled={!f.titulo.trim() || !f.nodo} onClick={guardar}>Guardar</button>
        </div>
      </div>
    </Modal>
  );
}

type Agrupar = "proyecto" | "gravedad" | "no";
type Grupo = { clave: string; titulo: string; enlace?: string; entradas: Entrada[] };
const GRAVEDAD = ["Gravedad alta (6 a 9)", "Gravedad media (3 a 5)", "Gravedad baja (1 o 2)", "Sin valorar", "Decisiones"];
const gravedad = (e: Entrada) => (e.tipo === "decision" ? 4 : !e.severidad ? 3 : e.severidad >= 6 ? 0 : e.severidad >= 3 ? 1 : 2);
const cuantas = (xs: Entrada[], f: (e: Entrada) => boolean) => xs.filter(f).length;

/** Grupos de la lista. Por proyecto, primero los que tienen más cosas vencidas o sin acción. */
function agrupar(entradas: Entrada[], por: Agrupar): Grupo[] {
  if (por === "no") return [{ clave: "todo", titulo: "", entradas }];
  if (por === "gravedad") return GRAVEDAD.map((titulo, i) => ({ clave: titulo, titulo, entradas: entradas.filter((e) => gravedad(e) === i) })).filter((g) => g.entradas.length);
  const nodos = new Map<string, Grupo>();
  for (const e of entradas) {
    if (!nodos.has(e.nodo)) nodos.set(e.nodo, { clave: e.nodo, titulo: e.de, enlace: `#/nodo/${e.nodo}/seguimiento`, entradas: [] });
    nodos.get(e.nodo)!.entradas.push(e);
  }
  const urgentes = (g: Grupo) => cuantas(g.entradas, (e) => e.vencida || e.sinAccion);
  return [...nodos.values()].sort((a, b) => urgentes(b) - urgentes(a) || a.titulo.localeCompare(b.titulo, "es"));
}

export default function Raid({ nodo, compacto }: { nodo?: string; compacto?: boolean }) {
  const avisar = useAviso();
  const { datos, error: falloCarga, recargar } = useCarga(() => api<{ entradas: Entrada[]; avisos?: { id: string; proyecto: string; aviso: string }[] }>(`/api/raid${nodo ? `?nodo=${encodeURIComponent(nodo)}` : ""}`), [nodo]);
  useRefresco(recargar);
  const { datos: cartera } = useCarga(() => api<Cartera>("/api/cartera"));
  const [form, setForm] = useState<Form | null>(null);
  const [quitar, setQuitar] = useState<Entrada | null>(null);
  const [tipo, setTipo] = useState("");
  const [cerrados, setCerrados] = useState(false);
  const [elegido, setElegido] = useState<string | null>(() => { try { return localStorage.getItem("atalaya.riesgos.grupo"); } catch { return null; } });
  if (!datos) return falloCarga ? <section className="card error">{falloCarga}</section> : null;
  const nodos = aplanar(cartera?.cartera ?? []);
  const visibles = datos.entradas.filter((e) => (!tipo || e.tipo === tipo) && (cerrados || e.estado !== "cerrado"));
  // En un proyecto suelto no hay nada que agrupar por proyecto: va por gravedad
  const unoSolo = !!nodo && datos.entradas.every((e) => e.nodo === nodo);
  const por: Agrupar = elegido === "no" || elegido === "gravedad" ? elegido : unoSolo ? "gravedad" : "proyecto";
  const elegir = (v: string) => { setElegido(v); try { localStorage.setItem("atalaya.riesgos.grupo", v); } catch {} };
  const grupos = agrupar(visibles, por);
  const nuevo = (): Form => ({ nodo: nodo ?? nodos[0]?.id ?? "", tipo: tipo || "riesgo", titulo: "", descripcion: "", probabilidad: "", impacto: "", responsable: "", accion: "", fechaLimite: "", claves: "", estado: "abierto" });
  const editar = (e: Entrada): Form => ({ nodo: e.nodo, entrada: e.id, tipo: e.tipo, titulo: e.titulo, descripcion: e.descripcion ?? "", probabilidad: String(e.probabilidad ?? ""), impacto: String(e.impacto ?? ""), responsable: e.responsable ?? "", accion: e.accion ?? "", fechaLimite: e.fechaLimite ?? "", claves: (e.claves ?? []).join(", "), estado: e.estado });
  const poner = async (e: Entrada, estado: string, ok: string) => { try { await api(url(e.nodo, e.id), { method: "PUT", body: { estado } }); avisar(ok, "ok"); recargar(); } catch (x) { avisar((x as Error).message, "err"); } };
  const eliminar = async (e: Entrada) => { try { await api(url(e.nodo, e.id), { method: "DELETE" }); setQuitar(null); recargar(); } catch (x) { avisar((x as Error).message, "err"); } };
  return (
    <section className="card stack">
      <div className="row between">
        <h2 style={{ margin: 0 }}>{compacto ? "Riesgos y decisiones" : "Registro"} <span className="muted">({visibles.length})</span></h2>
        <div className="row">
          <select style={{ width: "auto" }} value={tipo} onChange={(e) => setTipo(e.target.value)} aria-label="Tipo"><option value="">Todos los tipos</option>{Object.entries(TIPO_RAID).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <select style={{ width: "auto" }} value={por} onChange={(e) => elegir(e.target.value)} aria-label="Agrupar">{!unoSolo && <option value="proyecto">Por proyecto</option>}<option value="gravedad">Por gravedad</option><option value="no">Sin agrupar</option></select>
          <label className="check"><input type="checkbox" checked={cerrados} onChange={(e) => setCerrados(e.target.checked)} /> Cerrados</label>
          <button className="btn sm primary" disabled={!nodos.length} onClick={() => setForm(nuevo())}><Plus size={14} /> Añadir</button>
        </div>
      </div>
      {datos.avisos?.map((a) => <div key={a.id} className="error">{a.proyecto}: {a.aviso}</div>)}
      {visibles.length ? grupos.map((g) => { const filas = g.entradas.map((e) => (
        <div key={`${e.nodo}/${e.id}`} className={`raid-fila${e.estado === "cerrado" ? " cerrada" : ""}`}>
          <div className="que">
            <div>
              <span className="badge">{TIPO_RAID[e.tipo]}</span> <span className="mono muted">{e.id}</span> <b>{e.titulo}</b>{" "}
              {e.estado === "propuesto" && <span className="badge warn">propuesto{e.origen === "claude" ? " por Claude" : ""}</span>}{" "}
              {e.severidad !== null && e.tipo !== "decision" && <span className={`badge ${e.severidad >= 6 ? "err" : e.severidad >= 3 ? "warn" : ""}`} title="Probabilidad × impacto">severidad {e.severidad}</span>}{" "}
              {e.vencida && <span className="badge err">vencido</span>}{" "}{e.sinAccion && <span className="badge err">sin acción</span>}
            </div>
            {e.descripcion && <div className="text-2">{e.descripcion}</div>}
            <div className="muted">
              {[nodo === e.nodo || por === "proyecto" ? "" : e.de, e.responsable, e.fechaLimite ? `para el ${e.fechaLimite}` : "", e.accion ? `acción: ${e.accion}` : "", e.claves?.join(", ")].filter(Boolean).join(" · ")}
            </div>
          </div>
          <div className="row">
            {e.estado === "propuesto" && <button className="btn sm" onClick={() => poner(e, "abierto", "Aceptado")}><Check size={13} /> Aceptar</button>}
            {e.estado === "abierto" && <button className="btn sm" onClick={() => poner(e, "cerrado", "Cerrado")}><X size={13} /> Cerrar</button>}
            <button className="btn sm ghost" title="Editar" onClick={() => setForm(editar(e))}><Pencil size={13} /></button>
            <button className="btn sm ghost" title={e.estado === "propuesto" ? "Descartar" : "Eliminar"} onClick={() => setQuitar(e)}><Trash2 size={13} /></button>
          </div>
        </div>
      ));
        if (por === "no") return <div key={g.clave}>{filas}</div>;
        const vencidos = cuantas(g.entradas, (e) => e.vencida), sin = cuantas(g.entradas, (e) => e.sinAccion), porAceptar = cuantas(g.entradas, (e) => e.estado === "propuesto");
        return (
          <details key={`${por}/${g.clave}`} className="raid-grupo" open>
            <summary><b>{g.titulo}</b> <span className="muted">({g.entradas.length})</span>{" "}
              {vencidos > 0 && <span className="badge err">{vencidos} {vencidos === 1 ? "vencido" : "vencidos"}</span>}{" "}
              {sin > 0 && <span className="badge err">{sin} sin acción</span>}{" "}
              {porAceptar > 0 && <span className="badge warn">{porAceptar} por aceptar</span>}{" "}
              {g.enlace && g.clave !== nodo && <a href={g.enlace} className="muted">Abrir ficha</a>}
            </summary>
            {filas}
          </details>
        );
      }) : <p className="muted">Nada anotado. Añade una entrada o dile a Claude «anota como riesgo en …».</p>}
      {form && <Formulario inicial={form} nodos={nodos} onClose={() => setForm(null)} onGuardado={() => { setForm(null); recargar(); }} />}
      {quitar && (
        <Confirmar titulo={`${quitar.estado === "propuesto" ? "Descartar" : "Eliminar"} ${quitar.id}`} boton={quitar.estado === "propuesto" ? "Descartar" : "Eliminar"} peligro onNo={() => setQuitar(null)} onSi={() => eliminar(quitar)}>
          <p>«{quitar.titulo}» se borra del registro. Si ya no aplica y quieres conservar el rastro, mejor ciérralo.</p>
        </Confirmar>
      )}
    </section>
  );
}
