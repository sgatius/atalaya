import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ChevronDown, ChevronRight, Eraser, Folder, FolderPlus, MessageSquareText, Pencil, Plus, RotateCcw, Star, FileText, Trash2, FolderTree } from "lucide-react";
import { api, copiar, fecha, POR_NOMBRE, type Cartera, type Conexiones, type EntradaPapelera, type Espacios, type Ficha, type NodoArbol, type Por, type ResultadoVaciado, type Valores } from "../api";
import { Confirmar, ir, MenuMas, Modal, useAviso, useCarga, pulsable } from "../ui";
import Espejo from "./Espejo";
import Metricas from "./Metricas";
import Informes from "./Informes";
import Raid from "./Raid";
import Actas from "./Actas";
import Markdown from "../Markdown";

/** «Vaciar cartera de ejemplo» con confirmación. Lo usan Inicio y Cartera. */
export function BotonVaciarEjemplo({ ejemplos, onHecho, sm }: { ejemplos: number; onHecho: () => void; sm?: boolean }) {
  const avisar = useAviso();
  const [confirmar, setConfirmar] = useState(false);
  if (!ejemplos) return null;
  const vaciar = async () => {
    try {
      const r = await api<ResultadoVaciado>("/api/cartera/vaciar-ejemplo", { method: "POST" });
      setConfirmar(false);
      avisar(r.eliminados.length ? `Cartera de ejemplo a la papelera: ${r.eliminados.join(", ")}` : "No había nada de ejemplo que quitar", "ok");
      for (const c of r.conservados) avisar(`Se conserva «${c.nombre}»: ${c.motivo}`, "info");
      onHecho();
    } catch (e) { avisar((e as Error).message, "err"); }
  };
  return (
    <>
      <button className={`btn${sm ? " sm" : ""}`} onClick={() => setConfirmar(true)}><Eraser size={sm ? 14 : 15} /> Vaciar cartera de ejemplo</button>
      {confirmar && (
        <Confirmar titulo="Vaciar la cartera de ejemplo" boton="Vaciar" peligro onNo={() => setConfirmar(false)} onSi={vaciar}>
          <p>Se quitan los <b>{ejemplos}</b> grupos y proyectos marcados como «ejemplo» (PROGRAMA ALFA, sus países y INDEPENDIENTE). Tus grupos y proyectos no se tocan: si metiste alguno tuyo dentro de un grupo de ejemplo, ese grupo se conserva.</p>
          <p>Van a la <b>papelera</b> de Cartera, desde donde puedes restaurarlos.</p>
        </Confirmar>
      )}
    </>
  );
}

function Papelera({ version, onRestaurado }: { version: number; onRestaurado: (id: string) => void }) {
  const avisar = useAviso();
  const { datos, recargar } = useCarga(() => api<{ papelera: EntradaPapelera[] }>("/api/papelera"), [version]);
  const [abierta, setAbierta] = useState(false);
  const [borrarEntrada, setBorrarEntrada] = useState<EntradaPapelera | null>(null);
  const lista = datos?.papelera ?? [];
  if (!lista.length) return null;
  const restaurar = async (e: EntradaPapelera) => {
    try {
      const r = await api<{ id: string; aLaRaiz: boolean }>(`/api/papelera/${encodeURIComponent(e.entrada)}/restaurar`, { method: "POST" });
      avisar(r.aLaRaiz ? `«${e.nombre}» restaurado en la raíz (su grupo ya no existe)` : `«${e.nombre}» restaurado`, "ok");
      recargar(); onRestaurado(r.id);
    } catch (err) { avisar((err as Error).message, "err"); }
  };
  return (
    <section className="card papelera" style={{ marginTop: 14 }}>
      <div className="row between" style={{ cursor: "pointer" }} {...pulsable(() => setAbierta(!abierta))} aria-expanded={abierta}>
        <h3 style={{ margin: 0 }}><Trash2 size={14} style={{ verticalAlign: -2 }} /> Papelera ({lista.length})</h3>
        {abierta ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
      </div>
      {abierta && <div className="stack" style={{ marginTop: 8 }}>
        {lista.map((e) => (
          <div key={e.entrada} className="entrada">
            {e.tipo === "grupo" ? <Folder size={14} color="var(--grupo)" /> : <FileText size={14} />}
            <div className="que">
              <div>{e.nombre}{e.ejemplo && <span className="muted"> · ejemplo</span>}</div>
              <div className="sub" title={e.contenido.join(", ")}>{fecha(e.eliminado)}{e.padreNombre ? ` · estaba en ${e.padreNombre}` : ""}{e.contenido.length ? ` · con ${e.contenido.length} dentro` : ""}</div>
            </div>
            <button className="btn sm" onClick={() => restaurar(e)}><RotateCcw size={13} /> Restaurar</button>
            <button className="btn sm danger" title="Eliminar definitivamente" onClick={() => setBorrarEntrada(e)}><Trash2 size={13} /></button>
          </div>
        ))}
      </div>}
      {borrarEntrada && (
        <Confirmar titulo={`Eliminar definitivamente ${borrarEntrada.nombre}`} boton="Eliminar definitivamente" peligro onNo={() => setBorrarEntrada(null)}
          onSi={async () => { try { await api(`/api/papelera/${encodeURIComponent(borrarEntrada.entrada)}`, { method: "DELETE" }); setBorrarEntrada(null); recargar(); } catch (err) { avisar((err as Error).message, "err"); } }}>
          <p>Se borra con su memoria, su foto y su historial. No se puede deshacer.</p>
        </Confirmar>
      )}
    </section>
  );
}


function aplanar(nodos: NodoArbol[], fuera?: string): { id: string; nombre: string; nivel: number }[] {
  const out: { id: string; nombre: string; nivel: number }[] = [];
  const v = (ns: NodoArbol[], nivel: number) => ns.forEach((n) => { if (n.id === fuera || n.tipo !== "grupo") return; out.push({ id: n.id, nombre: n.nombre, nivel }); v(n.hijos, nivel + 1); });
  v(nodos, 0);
  return out;
}

function Arbol({ nodos, sel, abiertos, alternar, onMover }: { nodos: NodoArbol[]; sel?: string; abiertos: Set<string>; alternar: (id: string) => void; onMover: (id: string, padre: string | null) => void }) {
  const [sobre, setSobre] = useState<string | null>(null);
  return (
    <>
      {nodos.map((n) => {
        const abierto = abiertos.has(n.id);
        return (
          <div key={n.id}>
            <div
              className={`item${sel === n.id ? " on" : ""}${sobre === n.id ? " drop" : ""}`}
              draggable
              onDragStart={(e) => e.dataTransfer.setData("text/nodo", n.id)}
              onDragOver={(e) => { if (n.tipo === "grupo") { e.preventDefault(); setSobre(n.id); } }}
              onDragLeave={() => setSobre(null)}
              onDrop={(e) => { e.preventDefault(); setSobre(null); const id = e.dataTransfer.getData("text/nodo"); if (id && id !== n.id) onMover(id, n.id); }}
              {...pulsable(() => ir(`nodo/${n.id}`))}
              aria-current={sel === n.id ? "page" : undefined}
              aria-expanded={n.tipo === "grupo" ? abierto : undefined}
              onKeyUp={(e) => { if (n.tipo === "grupo" && ((e.key === "ArrowRight" && !abierto) || (e.key === "ArrowLeft" && abierto))) alternar(n.id); }}
              title="Arrastra para mover a otro grupo"
            >
              <span className="flecha" onClick={(e) => { e.stopPropagation(); alternar(n.id); }}>
                {n.tipo === "grupo" ? (abierto ? <ChevronDown size={14} /> : <ChevronRight size={14} />) : null}
              </span>
              {n.tipo === "grupo" ? <Folder size={15} color="var(--grupo)" /> : <FileText size={15} />}
              <span className="nombre">{n.nombre}</span>
              {n.ejemplo && <span className="muted" style={{ fontSize: 10.5 }} title="Cartera de ejemplo">ej.</span>}
              {n.tipo === "grupo" && <span className="muted" style={{ fontSize: 11 }}>{n.hijos.length}</span>}
            </div>
            {n.tipo === "grupo" && abierto && n.hijos.length > 0 && (
              <div className="hijos"><Arbol nodos={n.hijos} sel={sel} abiertos={abiertos} alternar={alternar} onMover={onMover} /></div>
            )}
          </div>
        );
      })}
    </>
  );
}

type Form = { modo: "crear" | "editar"; tipo: "grupo" | "proyecto"; padre: string | null; id?: string; nombre: string; alias: string; cliente: string; contrato: string; estado: string; conexion: string; contenedor: string; por: Por | ""; valores: string[]; consulta: string; conexionHeredada?: string; incluir?: string[]; padreInicial?: string | null };

const mayus = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Elige épicas, etiquetas, tableros… de la lista del sistema (del espacio elegido o de todos), filtrando al escribir. */
function SelectorValores({ conexion, por, contenedor, valores, onCambio }: { conexion?: string; por: Por; contenedor: string; valores: string[]; onCambio: (v: string[], contenedor?: string) => void }) {
  const [texto, setTexto] = useState("");
  const [datos, setDatos] = useState<Valores | null>(null);
  const [cargando, setCargando] = useState(false);
  const [abierto, setAbierto] = useState(false);
  useEffect(() => {
    if (!conexion || !abierto) return;
    let vigente = true;
    setCargando(true);
    const t = setTimeout(() => {
      const q = new URLSearchParams({ por, contenedor: contenedor.trim(), texto: texto.trim() });
      api<Valores>(`/api/conexiones/${encodeURIComponent(conexion)}/valores?${q}`)
        .then((r) => { if (vigente) { setDatos(r); setCargando(false); } })
        .catch((e) => { if (vigente) { setDatos({ estado: "error", mensaje: (e as Error).message }); setCargando(false); } });
    }, 350);
    return () => { vigente = false; clearTimeout(t); };
  }, [conexion, por, contenedor, texto, abierto]);
  const poner = (valor: string, espacio?: string) => {
    if (!valores.includes(valor)) onCambio([...valores, valor], contenedor.trim() ? undefined : espacio);
    setTexto("");
  };
  const libres = (datos?.valores ?? []).filter((x) => !valores.includes(x.valor));
  return (
    <div className="campo selector" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setAbierto(false); }}>
      {POR_NOMBRE[por]}
      {valores.length > 0 && <div className="row">{valores.map((x) => <button type="button" key={x} className="chip" title="Quitar" onClick={() => onCambio(valores.filter((y) => y !== x))}>{x} ✕</button>)}</div>}
      <input value={texto} aria-label={`Buscar ${POR_NOMBRE[por]}`} placeholder={contenedor.trim() ? `Escribe para buscar en ${contenedor.trim()}` : "Escribe para buscar en todos los espacios"}
        onFocus={() => setAbierto(true)} onClick={() => setAbierto(true)} onChange={(e) => { setTexto(e.target.value); setAbierto(true); }}
        onKeyDown={(e) => { if (e.key === "Enter" && texto.trim()) { e.preventDefault(); poner(texto.trim()); } }} />
      {abierto && (
        <div className="opciones">
          {cargando ? <span className="muted">Buscando…</span>
            : datos && datos.estado !== "ok" ? <span className="muted">{datos.mensaje}{datos.estado === "sin-sesion" ? ": inicia sesión arriba" : ""}</span>
            : libres.length ? libres.map((x) => <button type="button" key={x.valor} onClick={() => poner(x.valor, x.contenedor)}>{x.nombre !== x.valor && por === "epicas" ? <><b>{x.valor}</b> {x.nombre}</> : x.nombre}</button>)
            : <span className="muted">{datos?.aviso ?? "Sin resultados"}</span>}
          {datos?.hayMas && <span className="muted">Hay más: escribe para acotar</span>}
        </div>
      )}
      <span className="ayuda">Pulsa para añadir; Enter añade lo escrito{por === "epicas" ? ". Cada épica incluye sus historias, tareas y subtareas" : ""}</span>
    </div>
  );
}

/** Elige el espacio del proyecto de la lista del sistema; si no hay sesión, pide iniciarla. */
function SelectorEspacio({ conexion, etiqueta, valor, onCambio, error }: { conexion?: string; etiqueta: string; valor: string; onCambio: (v: string) => void; error: string | null }) {
  const avisar = useAviso();
  const { datos, recargar } = useCarga(() => (conexion ? api<Espacios>(`/api/conexiones/${encodeURIComponent(conexion)}/contenedores`) : Promise.resolve(null)), [conexion]);
  const [entrando, setEntrando] = useState(false);
  const entrar = async () => {
    if (!datos?.plugin) return;
    setEntrando(true);
    try {
      // «Probar conexión» del plugin: si no hay sesión abre el navegador y espera a que se complete
      const r = await api<{ ok: boolean; output: string }>(`/api/plugins/${datos.plugin}/test`, { method: "POST" });
      avisar(r.ok ? "Sesión iniciada" : r.output, r.ok ? "ok" : "err");
      await recargar();
    } catch (e) { avisar((e as Error).message, "err"); } finally { setEntrando(false); }
  };
  const lista = datos?.contenedores ?? [];
  const elegido = lista.find((x) => x.clave.toLowerCase() === valor.trim().toLowerCase());
  return (
    <div className="stack" style={{ gap: 6 }}>
      <label className="campo">{etiqueta}
        <input list="espacios" value={valor} onChange={(e) => onCambio(e.target.value)} placeholder={datos?.estado === "ok" ? `Escribe para buscar entre ${lista.length}` : "Clave del espacio"} />
        <datalist id="espacios">{lista.map((x) => <option key={x.clave} value={x.clave}>{x.nombre} ({x.clave})</option>)}</datalist>
        {error ? <span className="error">{error}</span> : <span className="ayuda">{elegido ? elegido.nombre : conexion && !datos ? "Cargando la lista de espacios…" : "Elige el espacio donde está el trabajo de este proyecto"}</span>}
      </label>
      {datos && datos.estado !== "ok" && (
        <div className="aviso-ejemplo" style={{ margin: 0 }}>
          <span>{datos.mensaje}</span>
          {datos.estado === "sin-plugin" ? <a className="btn sm" href="#/plugins">Ir a Plugins</a>
            : <button type="button" className="btn sm primary" disabled={entrando} onClick={entrar}>{entrando ? "Completa el login en el navegador…" : "Iniciar sesión"}</button>}
        </div>
      )}
    </div>
  );
}

function FormNodo({ inicial, grupos, sueltos, onClose, onGuardado }: { inicial: Form; sueltos: { id: string; nombre: string }[]; grupos: { id: string; nombre: string; nivel: number }[]; onClose: () => void; onGuardado: (id: string) => void }) {
  const avisar = useAviso();
  const [f, setF] = useState(inicial);
  const [ocupado, setOcupado] = useState(false);
  const { datos: cx } = useCarga(() => api<Conexiones>("/api/conexiones"));
  const set = (k: keyof Form) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  // El sistema que atiende la conexión elegida (o la única que haya) dice cómo se llama su contenedor y cómo se puede acotar
  const conexion = cx?.conexiones.find((c) => c.id === (f.conexion || f.conexionHeredada)) ?? (cx?.conexiones.length === 1 ? cx.conexiones[0] : undefined);
  const adaptador = conexion ? cx?.adaptadores.find((a) => a.sistema === conexion.sistema) : undefined;
  const opcionesPor = (adaptador?.ambitoPor ?? (Object.keys(POR_NOMBRE) as Por[]));
  const conValores = f.por !== "" && f.por !== "todo" && f.por !== "consulta";
  // El sistema dice qué forma tiene su contenedor (en Jira, la clave del proyecto y no su nombre)
  const contenedorMal = !!f.contenedor.trim() && !!adaptador?.contenedorPatron && !new RegExp(adaptador.contenedorPatron).test(f.contenedor.trim());
  const grupo = f.tipo === "grupo";
  const guardar = async () => {
    setOcupado(true);
    const trabajo = grupo ? { conexion: f.conexion || null } : {
      conexion: f.conexion || null, contenedor: f.contenedor || null, por: f.por || null,
      valores: conValores ? f.valores : null, consulta: f.por === "consulta" ? f.consulta || null : null,
    };
    const datos = { nombre: f.nombre, alias: f.alias, cliente: f.cliente || null, trabajo, ...(grupo ? {} : { contrato: f.contrato || null, estado: f.estado || null }) };
    try {
      const r = f.modo === "crear"
        ? await api<{ id: string }>("/api/nodo", { method: "POST", body: { ...datos, tipo: f.tipo, padre: f.padre } })
        : await api<{ id: string }>(`/api/nodo/${f.id}`, { method: "PUT", body: { ...datos, tipo: f.tipo } });
      // Mover de grupo (al editar) y traer los proyectos sueltos marcados (al crear un grupo)
      if (f.modo === "editar" && f.padre !== f.padreInicial) await api(`/api/nodo/${r.id}/mover`, { method: "POST", body: { padre: f.padre } });
      if (f.modo === "crear" && grupo) for (const id of f.incluir ?? []) await api(`/api/nodo/${id}/mover`, { method: "POST", body: { padre: r.id } });
      avisar(f.modo === "crear" ? `${f.tipo === "grupo" ? "Grupo" : "Proyecto"} creado` : "Cambios guardados", "ok");
      onGuardado(r.id);
    } catch (e) { avisar((e as Error).message, "err"); } finally { setOcupado(false); }
  };
  return (
    <Modal titulo={f.modo === "crear" ? `Nuevo ${f.tipo}` : `Editar ${f.nombre}`} onClose={onClose}>
      <div className="stack">
        <div className="grid dos" style={{ gridTemplateColumns: "1fr 1fr" }}>
          <label className="campo">Tipo
            <select value={f.tipo} onChange={set("tipo")}>
              <option value="grupo">Grupo (programa, cliente…)</option>
              <option value="proyecto">Proyecto</option>
            </select>
          </label>
          {(
            <label className="campo">Grupo (dentro de)
              <select value={f.padre ?? ""} onChange={(e) => setF({ ...f, padre: e.target.value || null })}>
                <option value="">(sin grupo)</option>
                {grupos.map((g) => <option key={g.id} value={g.id}>{"  ".repeat(g.nivel)}{g.nombre}</option>)}
              </select>
            </label>
          )}
        </div>
        <label className="campo">Nombre<input autoFocus value={f.nombre} onChange={set("nombre")} placeholder={grupo ? "PROGRAMA ALFA" : "NORTE"} /></label>
        <label className="campo">Alias <span className="ayuda">Otros nombres con los que lo nombras al hablar con Claude, separados por comas</span><input value={f.alias} onChange={set("alias")} placeholder="nor, gt" /></label>
        <div className="grid dos" style={{ gridTemplateColumns: grupo ? "1fr" : "1fr 1fr 1fr" }}>
          <label className="campo">Cliente <span className="ayuda">{grupo ? "Opcional: lo heredan sus proyectos" : "Opcional"}</span><input value={f.cliente} onChange={set("cliente")} placeholder={f.padre ? "(heredado del grupo)" : ""} /></label>
          {!grupo && <label className="campo">Contrato<input value={f.contrato} onChange={set("contrato")} placeholder="T&M, precio cerrado…" /></label>}
          {!grupo && <label className="campo">Estado
            <select value={f.estado} onChange={set("estado")}><option value="">—</option><option>activo</option><option>en pausa</option><option>cerrado</option><option>archivado</option></select>
          </label>}
        </div>
        {f.modo === "crear" && grupo && sueltos.length > 0 && (
          <fieldset className="campo" style={{ border: 0, padding: 0, margin: 0 }}>
            Incluir proyectos que ya existen sin grupo
            {sueltos.map((p) => <label key={p.id} className="check"><input type="checkbox" checked={f.incluir?.includes(p.id) ?? false}
              onChange={(e) => setF({ ...f, incluir: e.target.checked ? [...(f.incluir ?? []), p.id] : (f.incluir ?? []).filter((x) => x !== p.id) })} /> {p.nombre}</label>)}
          </fieldset>
        )}
        <div className="sep" />
        <h3>Trabajo <span className="ayuda" style={{ fontWeight: 400 }}>{grupo ? "El grupo suma el trabajo de sus proyectos; cada uno tiene su espacio" : "Dónde está el trabajo de este proyecto en tu sistema de gestión"}</span></h3>
        <label className="campo">Conexión{grupo ? " (la heredan sus proyectos)" : ""}
          <select value={f.conexion} onChange={set("conexion")}>
            <option value="">{f.padre ? `(la del grupo${f.conexionHeredada ? `: ${cx?.conexiones.find((c) => c.id === f.conexionHeredada)?.nombre ?? f.conexionHeredada}` : ""})` : cx?.conexiones.length === 1 ? `(la única: ${cx.conexiones[0].nombre})` : "—"}</option>
            {cx?.conexiones.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
          {cx && !cx.conexiones.length && <span className="ayuda">No hay conexiones: añádelas en <a href="#/plugins/conexiones">Plugins → Conexiones</a></span>}
        </label>
        {!grupo && <>
          <SelectorEspacio conexion={conexion?.id} etiqueta={`${mayus(adaptador?.contenedor ?? "espacio")}${adaptador ? ` de ${adaptador.nombre}` : ""}`} valor={f.contenedor} onCambio={(contenedor) => setF((x) => ({ ...x, contenedor }))} error={contenedorMal ? `«${f.contenedor}» no es válido. ${adaptador?.contenedorAyuda}` : null} />
          <label className="campo">Qué parte del espacio es de este proyecto
            <select value={f.por} onChange={(e) => setF({ ...f, por: e.target.value as Por | "", valores: [] })}>
              <option value="">Todo el espacio</option>
              {opcionesPor.filter((p) => p !== "todo").map((p) => <option key={p} value={p}>{POR_NOMBRE[p]}</option>)}
            </select>
          </label>
          {conValores && <SelectorValores key={f.por} conexion={conexion?.id} por={f.por as Por} contenedor={f.contenedor} valores={f.valores} onCambio={(valores, espacio) => setF((x) => ({ ...x, valores, contenedor: espacio || x.contenedor }))} />}
          {f.por === "consulta" && <label className="campo">Consulta nativa <span className="ayuda">Opción avanzada, en el lenguaje del sistema (JQL en Jira)</span><textarea rows={2} className="mono" value={f.consulta} onChange={set("consulta")} /></label>}
        </>}
        <div className="row" style={{ justifyContent: "flex-end", marginTop: 8 }}>
          <button className="btn" onClick={onClose}>Cancelar</button>
          <button className="btn primary" disabled={ocupado || !f.nombre.trim() || contenedorMal} onClick={guardar}>{f.modo === "crear" ? "Crear" : "Guardar"}</button>
        </div>
      </div>
    </Modal>
  );
}

const PESTANAS = [["resumen", "Resumen"], ["issues", "Issues"], ["seguimiento", "Seguimiento"], ["informes", "Informes"], ["configuracion", "Configuración"]] as const;

function Detalle({ id, pestana, onEditar, onNuevo, contexto, onActivar, onEliminado }: { id: string; pestana?: string; onEditar: (f: Ficha) => void; onNuevo: (padre: string, tipo: "grupo" | "proyecto") => void; contexto: string | null; onActivar: (id: string) => void; onEliminado: () => void }) {
  const avisar = useAviso();
  const { datos: f, error } = useCarga(() => api<Ficha>(`/api/nodo/${encodeURIComponent(id)}`), [id]);
  const [eliminar, setEliminar] = useState(false);
  const [seguro, setSeguro] = useState(false);
  const [previo, setPrevio] = useState<{ proyectos: string[]; notas: number; issuesEnEspejo: number; cambios: number; enPapelera: number } | null>(null);
  const borrarDefinitivo = async () => {
    if (!f) return;
    try {
      await api(`/api/nodo/${encodeURIComponent(f.id)}?definitivo=1${f.hijos.length ? "&conHijos=1" : ""}`, { method: "DELETE" });
      setEliminar(false);
      avisar(`«${f.nombre}» eliminado definitivamente`, "ok");
      onEliminado();
    } catch (e) { avisar((e as Error).message, "err"); }
  };
  const abrirEliminar = () => { setSeguro(false); setPrevio(null); setEliminar(true); api<NonNullable<typeof previo>>(`/api/nodo/${encodeURIComponent(id)}/borrado`).then(setPrevio).catch(() => {}); };
  const borrar = async () => {
    if (!f) return;
    try {
      await api(`/api/nodo/${encodeURIComponent(f.id)}${f.hijos.length ? "?conHijos=1" : ""}`, { method: "DELETE" });
      setEliminar(false);
      avisar(`«${f.nombre}» movido a la papelera`, "ok");
      onEliminado();
    } catch (e) { avisar((e as Error).message, "err"); }
  };
  if (error) return <div className="card error">{error}</div>;
  if (!f) return <div className="card muted">Cargando…</div>;
  const her = (k: string) => (f.origen[k] ? <span className="heredado">heredado de {f.camino.find((c) => c.id === f.origen[k])?.nombre}</span> : null);
  const sistema = f.sistema?.nombre ?? "su sistema de gestión";
  const peticion = f.tipo === "grupo"
    ? `Usa Atalaya: ¿cómo va el grupo ${f.nombre}? Revisa en ${sistema} el trabajo de cada uno de sus proyectos (${f.hijos.map((h) => h.nombre).join(", ")}) y dime qué está en riesgo y por qué.`
    : `Usa Atalaya: ¿cómo va el proyecto ${f.nombre}${f.camino.length > 1 ? ` (${f.camino[f.camino.length - 2].nombre})` : ""}? Revisa su trabajo en ${sistema} y resúmeme avance, bloqueos y riesgos.`;
  const a = f.ambito;
  const tab = PESTANAS.some(([k]) => k === pestana) ? pestana : "resumen";
  return (
    <div className="stack">
      <section className="card ficha-cabeza">
        {f.camino.length > 1 && <div className="migas">{f.camino.slice(0, -1).map((c) => <span key={c.id}><a href={`#/nodo/${c.id}`}>{c.nombre}</a> ›</span>)}</div>}
        <div className="row between">
          <div className="row">
            <h1>{f.nombre}</h1>
            <span className={`badge ${f.tipo === "grupo" ? "grupo" : "accent"}`}>{f.tipo}</span>
            {f.estado && <span className="badge">{f.estado}</span>}
            {f.ejemplo && <span className="badge warn" title="Creado con «Crear cartera de ejemplo»">ejemplo</span>}
            {contexto === f.id && <span className="badge ok"><Star size={11} /> abierto para Claude</span>}
            {f.alias.length > 0 && <span className="muted">También: {f.alias.join(", ")}</span>}
          </div>
          <div className="row">
            <button className="btn" title="Copia una petición para pegarla en Claude Desktop" onClick={async () => { onActivar(f.id); avisar((await copiar(peticion)) ? "Petición copiada: pégala en Claude Desktop" : peticion); }}><MessageSquareText size={15} /> Copiar para Claude</button>
            <button className="btn" onClick={() => onEditar(f)}><Pencil size={15} /> Editar</button>
            <MenuMas opciones={[{ texto: `Eliminar ${f.tipo}…`, icono: <Trash2 size={14} />, peligro: true, onClick: abrirEliminar }]} />
          </div>
        </div>
        {eliminar && (
          <Modal titulo={`Eliminar ${f.tipo === "grupo" ? "el grupo" : "el proyecto"} ${f.nombre}`} onClose={() => setEliminar(false)}>
            <div className="stack">
              {f.hijos.length > 0 && <p>Contiene <b>{f.hijos.length}</b>: {f.hijos.map((h) => h.nombre).join(", ")}. Se eliminan también, con todo lo que tengan dentro.</p>}
              <p><b>Eliminar definitivamente</b> borra {previo ? <>{previo.proyectos.length} proyecto(s){previo.proyectos.length ? ` (${previo.proyectos.join(", ")})` : ""}, {previo.notas} nota(s) de memoria, la foto de {previo.issuesEnEspejo} issues con su historial de cifras, {previo.cambios} cambio(s) sobre ellas{previo.enPapelera ? ` y ${previo.enPapelera} elemento(s) suyo(s) de la papelera` : ""}</> : "todo lo que Atalaya guarda de él"}. No se puede deshacer.</p>
              <p className="muted">Tu sistema de gestión (Jira…) y SharePoint no se tocan. El registro de Actividad y tus conversaciones con Claude no se borran.</p>
              <label className="check"><input type="checkbox" checked={seguro} onChange={(e) => setSeguro(e.target.checked)} /> Entiendo que no se puede deshacer</label>
              <div className="row between">
                <button className="btn" onClick={borrar} title="Se puede restaurar">Mover a la papelera</button>
                <div className="row">
                  <button className="btn" onClick={() => setEliminar(false)}>Cancelar</button>
                  <button className="btn danger" disabled={!seguro} onClick={borrarDefinitivo}>Eliminar definitivamente</button>
                </div>
              </div>
            </div>
          </Modal>
        )}
        <nav className="tabs">
          {PESTANAS.map(([k, texto]) => <a key={k} className={`tab${tab === k ? " on" : ""}`} aria-current={tab === k ? "page" : undefined} href={`#/nodo/${f.id}${k === "resumen" ? "" : `/${k}`}`}>{texto}</a>)}
        </nav>
      </section>
      {tab === "resumen" && (
        <>
          {(!a || a.incompleto || (f.sistema && !f.sistema.listo)) && <div className="card aviso-texto"><AlertTriangle size={14} style={{ verticalAlign: -2 }} /> {(a?.incompleto ?? f.sistema?.aviso ?? "Sin ámbito de trabajo").replace(/\.$/, "")}. <a href={`#/nodo/${f.id}/configuracion`}>Ver configuración</a></div>}
          <Metricas id={f.id} proyecto={f.tipo === "proyecto"} />
        </>
      )}
      {tab === "issues" && <Espejo id={f.id} />}
      {tab === "seguimiento" && (
        <>
          <Raid nodo={f.id} compacto />
          <Actas id={f.id} nombre={f.nombre} />
          <section className="card">
            <div className="row between"><h2>Memoria ({f.memoria.length})</h2><a href={`#/memoria/${f.id}`} className="muted">Ver toda</a></div>
            {f.memoria.length ? f.memoria.slice(0, 3).map((n) => <details key={n.fichero}><summary><span className="muted">{n.fecha}</span> {n.titulo}</summary><Markdown texto={n.texto} /></details>)
              : <p className="muted">Sin notas todavía. Claude las guarda cuando en una conversación salen decisiones, acuerdos, riesgos o pendientes; o pídeselo: «apunta en {f.nombre} que…».</p>}
          </section>
        </>
      )}
      {tab === "informes" && <Informes id={f.id} nombre={f.nombre} />}
      {tab === "configuracion" && (
        <>
          <section className="card">
            <h2>Datos</h2>
            <dl className="kv">
              <dt>Cliente</dt><dd>{f.cliente ?? <span className="muted">—</span>}{her("cliente")}</dd>
              {f.contrato && <><dt>Contrato</dt><dd>{f.contrato}</dd></>}
              <dt>Sistema</dt><dd>{a?.nombreConexion ? <>{a.nombreConexion} <span className="muted">({f.sistema?.nombre ?? a.sistema})</span></> : <span className="muted">—</span>}{f.origen["trabajo.conexion"] === "(única conexión)" ? <span className="heredado">la única conexión</span> : her("trabajo.conexion")}</dd>
              {f.tipo === "proyecto" && <><dt>Espacio</dt><dd>{a?.contenedor ?? <span className="muted">—</span>}</dd></>}
              {a?.por && a.por !== "todo" && a.por !== "consulta" && a.por !== "proyectos" && <><dt>{POR_NOMBRE[a.por]}</dt><dd className="row">{a.valores?.map((k) => <span key={k} className="chip">{k}</span>)}</dd></>}
              {f.rituales && <><dt>Rituales</dt><dd>{f.rituales.map((r) => `${r.nombre} (${r.cuando})`).join(" · ")}{her("rituales")}</dd></>}
              {f.umbrales && <><dt>Umbrales</dt><dd>{Object.entries(f.umbrales).map(([k, v]) => `${k}: ${v}`).join(" · ")}{her("umbrales")}</dd></>}
                </dl>
                <details style={{ marginTop: 8 }}><summary className="muted">Detalle técnico</summary><p className="mono">cartera/{f.ruta} · id {f.id}</p></details>
          </section>
          <section className="card">
            <h2>Ámbito de trabajo</h2>
            {a && !a.incompleto ? (
              <>
                {a.por === "consulta" ? <div className="jql"><code>{a.consulta}</code></div> : <p>{a.descripcion}</p>}
                <p className="muted" style={{ marginTop: 6 }}>
                  {a.por === "epicas" ? "Las épicas con sus historias, tareas y subtareas. " : a.por === "todo" ? "Todo el espacio. " : a.por === "consulta" ? "Consulta propia del nodo, en el lenguaje del sistema. " : ""}
                  Claude lo usa cuando le preguntas por este {f.tipo}, sin que tengas que decirle dónde buscar.
                </p>
              </>
            ) : <p className="muted"><AlertTriangle size={14} style={{ verticalAlign: -2 }} /> {(a?.incompleto ?? "Sin ámbito").replace(/\.$/, "")}. Edita el {f.tipo} para completarlo.</p>}
            {f.sistema && !f.sistema.listo && <p className="error" style={{ marginTop: 8 }}>{f.sistema.aviso} <a href="#/plugins">Ir a Plugins</a></p>}
            {f.catalogoCampos && <p className="muted" style={{ marginTop: 8, fontSize: 12.5 }}>Catálogo de campos personalizados: <span className="mono">{f.catalogoCampos.fichero}</span> ({f.catalogoCampos.campos} campos{f.catalogoCampos.actualizado ? `, revisado el ${f.catalogoCampos.actualizado}` : ""}). Claude traduce con él los valores que le dices por su nombre.</p>}
          </section>
          {f.tipo === "grupo" && (
            <section className="card">
              <div className="row between">
                <h2>Contenido ({f.hijos.length})</h2>
                <div className="row">
                  <button className="btn sm" onClick={() => onNuevo(f.id, "proyecto")}><Plus size={14} /> Proyecto</button>
                  <button className="btn sm" onClick={() => onNuevo(f.id, "grupo")}><FolderPlus size={14} /> Subgrupo</button>
                </div>
              </div>
              {f.hijos.length ? <div className="stack">{f.hijos.map((h) => <a key={h.id} href={`#/nodo/${h.id}`} className="sesion row" style={{ textDecoration: "none", color: "inherit" }}>{h.tipo === "grupo" ? <Folder size={15} color="var(--grupo)" /> : <FileText size={15} />} {h.nombre}<span className={h.incompleto ? "muted aviso-texto" : "muted"} style={{ marginLeft: "auto", fontSize: 12 }}>{h.ambito ?? h.incompleto}</span></a>)}</div> : <p className="muted">Grupo vacío.</p>}
            </section>
          )}
        </>
      )}
    </div>
  );
}

export default function CarteraView({ seleccion, pestana }: { seleccion?: string; pestana?: string }) {
  const avisar = useAviso();
  const { datos, error, recargar } = useCarga(() => api<Cartera>("/api/cartera"));
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set());
  const [form, setForm] = useState<Form | null>(null);
  const [version, setVersion] = useState(0);
  const [arbolAbierto, setArbolAbierto] = useState(false);
  useEffect(() => setArbolAbierto(false), [seleccion]);
  const grupos = useMemo(() => aplanar(datos?.cartera ?? []), [datos]);
  useEffect(() => { if (datos) setAbiertos((a) => (a.size ? a : new Set(grupos.map((g) => g.id)))); }, [datos, grupos]);

  const alternar = (id: string) => setAbiertos((a) => { const n = new Set(a); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const mover = async (id: string, padre: string | null) => {
    try { await api(`/api/nodo/${id}/mover`, { method: "POST", body: { padre } }); avisar("Movido", "ok"); recargar(); } catch (e) { avisar((e as Error).message, "err"); }
  };
  const activar = async (id: string) => { try { await api("/api/contexto", { method: "PUT", body: { nodo: id } }); recargar(); } catch {} };
  const vacio = (tipo: "grupo" | "proyecto", padre: string | null): Form => ({ modo: "crear", tipo, padre, nombre: "", alias: "", cliente: "", contrato: "", estado: "activo", conexion: "", contenedor: "", por: "", valores: [], consulta: "" });

  if (error) return <div className="card error">{error}</div>;
  if (!datos) return <div className="empty">Cargando…</div>;
  return (
    <>
      <div className="page-head">
        <div><h1>Cartera</h1>{!seleccion && <p className="muted">Tus grupos (programas, clientes) y proyectos. Arrastra un nodo sobre un grupo para moverlo.</p>}</div>
        <div className="row">
          <button className="btn" onClick={() => setForm(vacio("grupo", null))}><FolderPlus size={15} /> Nuevo grupo</button>
          <button className="btn primary" onClick={() => setForm(vacio("proyecto", null))}><Plus size={15} /> Nuevo proyecto</button>
        </div>
      </div>
      {datos.errores.length > 0 && <div className="card error" style={{ marginBottom: 14 }}>{datos.errores.map((e) => <div key={e}>⚠ {e}</div>)}</div>}
      {datos.ejemplos > 0 && (
        <div className="aviso-ejemplo">
          <span>Tienes la <b>cartera de ejemplo</b> ({datos.ejemplos} grupos y proyectos marcados «ej.»). Practica con ella y vacíala cuando crees la tuya.</span>
          <BotonVaciarEjemplo sm ejemplos={datos.ejemplos} onHecho={() => { ir("cartera"); setTimeout(() => { setVersion((v) => v + 1); recargar(); }, 0); }} />
        </div>
      )}
      {!datos.cartera.length ? (
        <>
          <div className="card empty">
            <p>Tu cartera está vacía.</p>
            <div className="row" style={{ justifyContent: "center" }}>
              <button className="btn primary" onClick={() => setForm(vacio("grupo", null))}><FolderPlus size={15} /> Crear mi primer grupo</button>
              <button className="btn" onClick={async () => { await api("/api/cartera/ejemplo", { method: "POST" }); recargar(); }}>Crear la cartera de ejemplo</button>
            </div>
          </div>
          <Papelera version={version} onRestaurado={(id) => { recargar(); ir(`nodo/${id}`); }} />
        </>
      ) : (
        <div className="cartera">
          {seleccion && <button className="btn solo-estrecho" aria-expanded={arbolAbierto} onClick={() => setArbolAbierto(!arbolAbierto)}><FolderTree size={15} /> {arbolAbierto ? "Ocultar la cartera" : "Ver la cartera"}</button>}
          <div className={seleccion && !arbolAbierto ? "arbol-plegado" : undefined}>
            <section className="card arbol"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { if (e.target === e.currentTarget) { const id = e.dataTransfer.getData("text/nodo"); if (id) mover(id, null); } }}>
              <Arbol nodos={datos.cartera} sel={seleccion} abiertos={abiertos} alternar={alternar} onMover={mover} />
              <p className="muted" style={{ fontSize: 11.5, padding: "10px 8px 2px" }}>Suelta aquí (fuera de un grupo) para llevarlo a la raíz.</p>
            </section>
            <Papelera version={version} onRestaurado={(id) => { setVersion((v) => v + 1); recargar(); ir(`nodo/${id}`); }} />
          </div>
          {seleccion ? (
            <Detalle key={`${seleccion}-${version}`} id={seleccion} pestana={pestana} contexto={datos.contexto?.nodo ?? null} onActivar={activar}
              onEliminado={() => { ir("cartera"); setTimeout(() => { setVersion((v) => v + 1); recargar(); }, 0); /* tras desmontar la ficha: sin 404 */ }}
              onNuevo={(padre, tipo) => setForm(vacio(tipo, padre))}
              onEditar={(f) => setForm({ modo: "editar", id: f.id, tipo: f.tipo, padre: f.padre, padreInicial: f.padre, nombre: f.nombre, alias: f.alias.join(", "), cliente: f.origen.cliente ? "" : f.cliente ?? "", contrato: f.contrato ?? "", estado: f.estado ?? "", conexion: f.origen["trabajo.conexion"] ? "" : f.trabajo?.conexion ?? "", conexionHeredada: f.origen["trabajo.conexion"] ? f.trabajo?.conexion : undefined, contenedor: f.trabajo?.contenedor ?? "", por: f.trabajo?.por === "todo" ? "" : f.trabajo?.por ?? "", valores: f.trabajo?.valores ?? [], consulta: f.trabajo?.consulta ?? "" })} />
          ) : <div className="card empty">Elige un grupo o proyecto.</div>}
        </div>
      )}
      {form && <FormNodo inicial={form} grupos={form.id ? aplanar(datos.cartera, form.id) : grupos} sueltos={datos.cartera.filter((n) => n.tipo === "proyecto")} onClose={() => setForm(null)} onGuardado={(id) => { setForm(null); setVersion((v) => v + 1); recargar(); ir(`nodo/${id}`); }} />}
    </>
  );
}
