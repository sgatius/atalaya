import { aHtml } from "../Markdown";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Download, ExternalLink, Link2, Loader2, MonitorPlay, Pencil, Plug, Plus, Power, RefreshCw, Settings, Trash2, Zap } from "lucide-react";
import { api, type Campo, type Conexion, type Conexiones, type Market, type Plugin } from "../api";
import { enviarTema, useTemaEnMarco } from "../tema";
import { Confirmar, ir, Modal, useAviso, useCarga } from "../ui";

const ESTADO: Record<Plugin["status"], [string, string]> = {
  active: ["ok", "activo"],
  inactive: ["", "desactivado"],
  unconfigured: ["warn", "falta configuración"],
  error: ["err", "error"],
};

function ConfigModal({ id, onClose, onCambio }: { id: string; onClose: () => void; onCambio: () => void }) {
  const avisar = useAviso();
  const { datos: p, recargar } = useCarga(() => api<Plugin>(`/api/plugins/${id}`), [id]);
  const [valores, setValores] = useState<Record<string, unknown>>({});
  const [secretos, setSecretos] = useState<Record<string, string>>({});
  const [borrar, setBorrar] = useState<string[]>([]);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [prueba, setPrueba] = useState<{ ok: boolean; output: string } | null>(null);
  const [verManual, setVerManual] = useState(false);
  useEffect(() => { if (p) setValores(Object.fromEntries(p.fields.filter((f) => !f.secret).map((f) => [f.key, f.value ?? ""]))); }, [p]);
  if (!p) return <Modal titulo="Plugin" onClose={onClose}><Loader2 className="spin" /></Modal>;

  const aplicar = async () => {
      const values = Object.fromEntries(Object.entries(valores).filter(([k, v]) => { const f = p.fields.find((x) => x.key === k); return f && v !== (f.value ?? ""); }));
      await api(`/api/plugins/${id}/config`, { method: "PUT", body: { values, secrets: Object.fromEntries(Object.entries(secretos).filter(([, v]) => v)), unsetSecrets: borrar } });
      setSecretos({}); setBorrar([]);
      await recargar(); onCambio();
  };
  const guardar = async () => {
    setOcupado("guardar");
    try { await aplicar(); avisar("Configuración guardada. Claude la usará en la próxima petición (sin reiniciar).", "ok"); }
    catch (e) { avisar((e as Error).message, "err"); } finally { setOcupado(null); }
  };
  // Probar usa lo que hay escrito en el formulario: primero se guarda y, si falla el guardado, no se prueba
  const probar = async () => {
    setOcupado("probar"); setPrueba(null);
    try {
      await aplicar();
      setPrueba(await api(`/api/plugins/${id}/test`, { method: "POST" }));
      await recargar(); onCambio();
    } catch (e) { setPrueba({ ok: false, output: (e as Error).message }); } finally { setOcupado(null); }
  };
  const input = (f: Campo) => {
    if (f.secret) return (
      <div className="row" style={{ flexWrap: "nowrap" }}>
        <input type="password" autoComplete="off" value={secretos[f.key] ?? ""} placeholder={f.configured && !borrar.includes(f.key) ? "•••••• configurado (escribe para reemplazar)" : "sin configurar"} onChange={(e) => setSecretos({ ...secretos, [f.key]: e.target.value })} />
        {f.configured && <button className="btn sm danger" onClick={() => setBorrar(borrar.includes(f.key) ? borrar.filter((k) => k !== f.key) : [...borrar, f.key])}>{borrar.includes(f.key) ? "No borrar" : "Borrar"}</button>}
      </div>
    );
    if (f.type === "boolean") return <label className="check"><input type="checkbox" checked={valores[f.key] === true} onChange={(e) => setValores({ ...valores, [f.key]: e.target.checked })} /> Sí</label>;
    if (f.type === "select") return <select value={String(valores[f.key] ?? "")} onChange={(e) => setValores({ ...valores, [f.key]: e.target.value })}>{f.options?.map((o) => <option key={o}>{o}</option>)}</select>;
    return <input type={f.type === "number" ? "number" : "text"} value={String(valores[f.key] ?? "")} placeholder={f.default !== undefined ? String(f.default) : ""} onChange={(e) => setValores({ ...valores, [f.key]: e.target.value })} />;
  };
  const [cls, txt] = ESTADO[p.status];
  return (
    <Modal titulo={<span className="row">{p.name} <span className="muted" style={{ fontSize: 13, fontWeight: 400 }}>v{p.version}</span> <span className={`badge ${cls}`}>{txt}</span></span>} onClose={onClose} ancho={verManual}>
      {verManual && p.manual ? (
        <>
          <button className="btn sm" onClick={() => setVerManual(false)}><ArrowLeft size={14} /> Volver a la configuración</button>
          <div className="md" dangerouslySetInnerHTML={{ __html: aHtml(p.manual) }} />
        </>
      ) : (
        <div className="stack">
          <p className="text-2">{p.description}</p>
          {p.error && <p className="error">{p.error}</p>}
          {p.fields.map((f) => (
            <label key={f.key} className="campo">{f.label}{f.required && " *"}{input(f)}{f.help && <span className="ayuda">{f.help}</span>}</label>
          ))}
          {ocupado === "probar" && <p className="muted">Guardado. Probando… Si hace falta iniciar sesión se abrirá el navegador: complétalo y espera aquí.</p>}
          {prueba && <pre className={prueba.ok ? "ok" : "error"} style={{ whiteSpace: "pre-wrap" }}>{prueba.output || (prueba.ok ? "OK" : "Error")}</pre>}
          <div className="row between" style={{ marginTop: 6 }}>
            <div className="row">
              {p.manual && <button className="btn" onClick={() => setVerManual(true)}>Manual</button>}
              <button className="btn" disabled={!!ocupado} onClick={probar}>{ocupado === "probar" ? <Loader2 size={14} className="spin" /> : <Zap size={14} />} Guardar y probar</button>
            </div>
            <div className="row">
              <button className="btn" onClick={onClose}>Cerrar</button>
              <button className="btn primary" disabled={!!ocupado} onClick={guardar}>{ocupado === "guardar" ? <Loader2 size={14} className="spin" /> : null} Guardar</button>
            </div>
          </div>
          <p className="muted" style={{ fontSize: 12 }}>{p.tools.length} herramientas para Claude{p.screens.length ? ` · pantalla «${p.screens[0].title}»` : ""}. Los secretos se guardan solo en el .env de tu carpeta de Atalaya.</p>
        </div>
      )}
    </Modal>
  );
}

/** Sistemas de gestión que reconoce Atalaya aunque aún no tengan plugin (para proponerlos al crear una conexión). */
const SISTEMAS_CONOCIDOS: Record<string, string> = { jira: "Jira", "azure-devops": "Azure DevOps", gitlab: "GitLab", github: "GitHub", redmine: "Redmine" };
const slugId = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);

function FormConexion({ inicial, sistemas, onClose, onGuardada }: { inicial: Conexion | null; sistemas: Record<string, string>; onClose: () => void; onGuardada: () => void }) {
  const avisar = useAviso();
  const [f, setF] = useState({ id: inicial?.id ?? "", sistema: inicial?.sistema ?? "jira", nombre: inicial?.nombre ?? "", url: inicial?.url ?? "" });
  const [idTocado, setIdTocado] = useState(!!inicial);
  const id = idTocado ? f.id : slugId(`${f.nombre}`) || slugId(f.sistema);
  const guardar = async () => {
    try {
      await api(`/api/conexiones/${encodeURIComponent(id)}`, { method: "PUT", body: { sistema: f.sistema, nombre: f.nombre, url: f.url } });
      avisar(inicial ? "Conexión guardada" : "Conexión creada", "ok");
      onGuardada();
    } catch (e) { avisar((e as Error).message, "err"); }
  };
  return (
    <Modal titulo={inicial ? `Editar ${inicial.nombre}` : "Nueva conexión"} onClose={onClose}>
      <div className="stack">
        <label className="campo">Sistema
          <select value={f.sistema} onChange={(e) => setF({ ...f, sistema: e.target.value })}>
            {Object.entries(sistemas).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <span className="ayuda">Para usarlo hace falta el plugin de ese sistema (Market). Hoy hay plugin para Jira.</span>
        </label>
        <label className="campo">Nombre <span className="ayuda">Cómo la llamas (p. ej. «Jira del cliente»)</span><input autoFocus value={f.nombre} onChange={(e) => setF({ ...f, nombre: e.target.value })} placeholder="Jira del cliente" /></label>
        <label className="campo">URL<input value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="https://<tu-instancia>.atlassian.net" /></label>
        <label className="campo">Identificador <span className="ayuda">Lo usan los grupos y proyectos para referirse a ella; no lo cambies si ya la usan</span><input className="mono" value={id} disabled={!!inicial} onChange={(e) => { setIdTocado(true); setF({ ...f, id: e.target.value }); }} /></label>
        <p className="muted" style={{ fontSize: 12.5 }}>Se guarda en config/conexiones.json, sin contraseñas ni sesiones: el inicio de sesión lo hace el plugin de cada sistema.</p>
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button className="btn" onClick={onClose}>Cancelar</button>
          <button className="btn primary" disabled={!f.nombre.trim() || !id} onClick={guardar}>{inicial ? "Guardar" : "Crear"}</button>
        </div>
      </div>
    </Modal>
  );
}

function VistaConexiones() {
  const avisar = useAviso();
  const { datos, recargar } = useCarga(() => api<Conexiones>("/api/conexiones"));
  const [form, setForm] = useState<{ c: Conexion | null } | null>(null);
  const [quitar, setQuitar] = useState<Conexion | null>(null);
  if (!datos) return <div className="empty"><Loader2 className="spin" /></div>;
  const sistemas = { ...SISTEMAS_CONOCIDOS, ...Object.fromEntries(datos.adaptadores.map((a) => [a.sistema, a.nombre])) };
  const borrar = async () => {
    if (!quitar) return;
    try { await api(`/api/conexiones/${encodeURIComponent(quitar.id)}`, { method: "DELETE" }); avisar("Conexión quitada", "ok"); setQuitar(null); recargar(); } catch (e) { avisar((e as Error).message, "err"); }
  };
  return (
    <>
      <div className="row between" style={{ marginBottom: 12 }}>
        <p className="muted" style={{ margin: 0 }}>Los sistemas donde está el trabajo de tus proyectos (Jira, Azure DevOps, GitLab…). Cada grupo o proyecto de la cartera dice con qué conexión trabaja.</p>
        <button className="btn primary" onClick={() => setForm({ c: null })}><Plus size={15} /> Nueva conexión</button>
      </div>
      {datos.conexiones.length ? (
        <div className="grid tres">
          {datos.conexiones.map((c) => (
            <section key={c.id} className="card plugin stack">
              <div className="row between"><h2 style={{ margin: 0 }}><Link2 size={16} style={{ verticalAlign: -2 }} /> {c.nombre}</h2><span className={`badge ${c.sistemaEstado.listo ? "ok" : "warn"}`}>{c.sistemaEstado.listo ? "lista" : c.sistemaEstado.plugin ? "plugin sin configurar" : "falta el plugin"}</span></div>
              <div className="desc">{sistemas[c.sistema] ?? c.sistema}{c.url ? <> · <a href={c.url} target="_blank" rel="noreferrer">{c.url.replace(/^https?:\/\//, "")}</a></> : null}</div>
              {!c.sistemaEstado.listo && <div className="aviso-texto muted" style={{ fontSize: 12.5 }}>{c.sistemaEstado.aviso}</div>}
              <div className="muted" style={{ fontSize: 12 }}>
                id <span className="mono">{c.id}</span>
                {c.usadaEn.length ? ` · la usan ${c.usadaEn.join(", ")}` : ""}
                {c.catalogos.length ? ` · catálogos de campos: ${c.catalogos.map((x) => x.contenedor).join(", ")}` : ""}
              </div>
              <div className="row">
                <button className="btn sm" onClick={() => setForm({ c })}><Pencil size={14} /> Editar</button>
                {c.sistemaEstado.plugin && <button className="btn sm" onClick={() => ir("plugins")}><Plug size={14} /> Plugin {sistemas[c.sistema] ?? c.sistema}</button>}
                <button className="btn sm danger" title="Quitar la conexión" onClick={() => setQuitar(c)}><Trash2 size={14} /></button>
              </div>
            </section>
          ))}
        </div>
      ) : <div className="card empty">No hay conexiones. Crea la de tu equipo (por ejemplo, Jira con la URL de tu instancia).</div>}
      {form && <FormConexion inicial={form.c} sistemas={sistemas} onClose={() => setForm(null)} onGuardada={() => { setForm(null); recargar(); }} />}
      {quitar && (
        <Confirmar titulo={`Quitar la conexión ${quitar.nombre}`} boton="Quitar" peligro onNo={() => setQuitar(null)} onSi={borrar}>
          <p>Solo se quita de Atalaya: el sistema no se toca. Los grupos o proyectos que la usen se quedan sin ámbito de trabajo hasta que les pongas otra.</p>
        </Confirmar>
      )}
    </>
  );
}

export function PantallaPlugin({ id, titulo, desdeMenu }: { id: string; titulo?: string; desdeMenu?: boolean }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [vuelta, setVuelta] = useState(0);
  const marco = useRef<HTMLIFrameElement>(null);
  useTemaEnMarco(marco, url);
  useEffect(() => {
    setUrl(null); setError(null);
    api<{ url: string }>(`/api/plugins/${id}/ui`, { method: "POST" }).then((r) => setUrl(r.url)).catch((e) => setError(e.message));
  }, [id, vuelta]);
  return (
    <div className="pantalla">
      <div className="barra">
        {!desdeMenu && <button className="btn sm" onClick={() => ir("plugins")}><ArrowLeft size={14} /> Plugins</button>}
        <b>{titulo ?? id}</b>
        <span className="muted" style={{ flex: 1 }}>{url ?? ""}</span>
        <button className="btn sm" onClick={() => setVuelta((v) => v + 1)}><RefreshCw size={14} /> Recargar</button>
        {url && <a className="btn sm" href={url} target="_blank" rel="noreferrer"><ExternalLink size={14} /> En otra pestaña</a>}
      </div>
      {error ? <div className="card error" style={{ margin: 20 }}>{error}<p className="muted">Comprueba en Plugins que el plugin está activo y configurado.</p></div>
        : url ? <iframe ref={marco} onLoad={(e) => { e.currentTarget.dataset.listo = "1"; enviarTema(e.currentTarget, url); }} key={url + vuelta} src={url} title={titulo ?? id} />
        : <div className="empty"><Loader2 className="spin" /> Arrancando la pantalla…</div>}
    </div>
  );
}

export default function Plugins({ pestana, onCambio }: { pestana?: string; onCambio: () => void }) {
  const avisar = useAviso();
  const instalados = useCarga(() => api<{ plugins: Plugin[] }>("/api/plugins"));
  const market = useCarga(() => api<Market>("/api/plugins/market"));
  const [config, setConfig] = useState<string | null>(null);
  // Varios a la vez: cada plugin lleva su propio «en curso»
  const [ocupados, setOcupados] = useState<Set<string>>(new Set());
  const marcar = (id: string, si: boolean) => setOcupados((o) => { const n = new Set(o); if (si) n.add(id); else n.delete(id); return n; });
  const enMarket = pestana === "market";
  const enConexiones = pestana === "conexiones";
  const recargarTodo = () => { instalados.recargar(); market.recargar(); onCambio(); };

  const accion = async (id: string, fn: () => Promise<unknown>, ok: string) => {
    marcar(id, true);
    try { await fn(); avisar(ok, "ok"); recargarTodo(); } catch (e) { avisar((e as Error).message, "err"); } finally { marcar(id, false); }
  };

  return (
    <>
      <div className="page-head">
        <div><h1>Plugins</h1><p className="muted">Tus herramientas (sistema de gestión, SharePoint, diagramas…). Claude las usa a través de Atalaya; al activar o configurar un plugin no hace falta reiniciar nada.</p></div>
      </div>
      <div className="tabs">
        <button className={`tab${!enMarket && !enConexiones ? " on" : ""}`} onClick={() => ir("plugins")}>Instalados ({instalados.datos?.plugins.length ?? "…"})</button>
        <button className={`tab${enConexiones ? " on" : ""}`} onClick={() => ir("plugins/conexiones")}>Conexiones</button>
        <button className={`tab${enMarket ? " on" : ""}`} onClick={() => ir("plugins/market")}>Market ({market.datos?.plugins.length ?? "…"})</button>
      </div>
      {enConexiones ? <VistaConexiones /> : !enMarket ? (
        instalados.datos?.plugins.length ? (
          <div className="grid tres">
            {instalados.datos.plugins.map((p) => {
              const [cls, txt] = ESTADO[p.status];
              return (
                <section key={p.id} className="card plugin stack">
                  <div className="row between"><h2 style={{ margin: 0 }}><Plug size={16} style={{ verticalAlign: -2 }} /> {p.name}</h2><span className={`badge ${cls}`}>{txt}</span></div>
                  <div className="desc">{p.description}</div>
                  <div className="muted" style={{ fontSize: 12 }}>v{p.version} · {p.tools.length} herramientas{p.missing.length ? ` · falta ${p.missing.join(", ")}` : ""}</div>
                  <div className="row">
                    {ocupados.has(p.id) ? <Loader2 size={16} className="spin" /> : <>
                      <button className="btn sm" onClick={() => setConfig(p.id)}><Settings size={14} /> Configurar</button>
                      {p.screens.length > 0 && p.status === "active" && <button className="btn sm primary" onClick={() => ir(`plugins/${p.id}/pantalla`)}><MonitorPlay size={14} /> Abrir</button>}
                      {p.enabled
                        ? <button className="btn sm" onClick={() => accion(p.id, () => api(`/api/plugins/${p.id}/disable`, { method: "POST" }), `${p.name} desactivado`)}><Power size={14} /> Desactivar</button>
                        : <button className="btn sm" onClick={() => accion(p.id, () => api(`/api/plugins/${p.id}/enable`, { method: "POST" }), `${p.name} activado`)}><Power size={14} /> Activar</button>}
                      {p.updateAvailable && <button className="btn sm" onClick={() => accion(p.id, () => api(`/api/plugins/${p.id}/update`, { method: "POST" }), `${p.name} actualizado`)}><Download size={14} /> Actualizar a {p.updateAvailable}</button>}
                      {!p.enabled && <button className="btn sm danger" onClick={() => { if (confirm(`¿Desinstalar ${p.name}? Su configuración se pierde; los secretos se conservan en .env.`)) accion(p.id, () => api(`/api/plugins/${p.id}`, { method: "DELETE" }), `${p.name} desinstalado`); }}><Trash2 size={14} /></button>}
                    </>}
                  </div>
                </section>
              );
            })}
          </div>
        ) : <div className="card empty">No hay plugins instalados. <a href="#/plugins/market">Ve al Market</a>.</div>
      ) : (
        <div className="grid tres">
          {market.datos?.plugins.map((m) => (
            <section key={m.id} className="card plugin stack">
              <div className="row between"><h2 style={{ margin: 0 }}>{m.name}</h2>{m.installed ? <span className="badge ok">instalado {m.installed}</span> : <span className="badge">v{m.latest}</span>}</div>
              <div className="desc">{m.description}</div>
              <div className="muted" style={{ fontSize: 12 }}>{m.tools} herramientas{m.screens.length ? " · con pantalla" : ""}</div>
              {m.error ? <p className="error">{m.error}</p> : !m.installed && (
                <div className="row">
                  {ocupados.has(m.id)
                    ? <span className="muted"><Loader2 size={14} className="spin" /> Instalando y compilando (puede tardar un minuto)…</span>
                    : <button className="btn sm primary" onClick={() => accion(m.id, () => api("/api/plugins/install", { method: "POST", body: { id: m.id } }), `${m.name} instalado: configúralo en Instalados`)}><Download size={14} /> Instalar</button>}
                </div>
              )}
            </section>
          ))}
        </div>
      )}
      {config && <ConfigModal id={config} onClose={() => setConfig(null)} onCambio={recargarTodo} />}
    </>
  );
}
