import { useState } from "react";
import { Copy, FolderOpen, Loader2, Plug, Puzzle, SquareTerminal, Unplug } from "lucide-react";
import { api, copiar, type EstadoClaude } from "../api";
import { Modal, useAviso, useCarga } from "../ui";

/** Ajuste local: arrancar la web cuando Claude carga Atalaya (y pararla al cerrarlo). */
function ArranqueWeb() {
  const avisar = useAviso();
  const { datos, setDatos } = useCarga(() => api<{ arrancarAppConClaude: boolean }>("/api/ajustes"));
  if (!datos) return null;
  const cambiar = async (v: boolean) => {
    try {
      setDatos(await api("/api/ajustes", { method: "PUT", body: { arrancarAppConClaude: v } }));
      avisar(v ? "La web se arrancará sola cuando Claude cargue Atalaya" : "La web ya no se arrancará sola: ábrela con el acceso «Atalaya» o pidiéndoselo a Claude", "ok");
    } catch (e) { avisar((e as Error).message, "err"); }
  };
  return (
    <label className="check" style={{ padding: "8px 12px", borderRadius: 9, background: "var(--surface-2)" }}>
      <input type="checkbox" checked={datos.arrancarAppConClaude} onChange={(e) => cambiar(e.target.checked)} />
      <span><b>Arrancar esta web sola con Claude Desktop</b> <span className="muted">· en segundo plano, sin ventana; se para al cerrar Claude. Siempre en http://127.0.0.1:4810.</span></span>
    </label>
  );
}

/**
 * Las tres formas de conectar Atalaya con Claude Desktop (manual, apartado 4):
 *  A. Configuración de Claude Desktop (MCP local): automática, sin extensión. Recomendada.
 *  B. Extensión (.mcpb): si la organización permite extensiones (o el admin la publica para todos).
 *  C. Pestaña Code abierta sobre la carpeta: sin instalar nada (usa .mcp.json).
 */
export function ConexionClaude({ raiz, onClose, onCambio }: { raiz: string; onClose: () => void; onCambio: () => void }) {
  const avisar = useAviso();
  const { datos: e, recargar } = useCarga(() => api<EstadoClaude>("/api/claude"));
  const [ocupado, setOcupado] = useState<string | null>(null);
  const hacer = async (id: string, fn: () => Promise<unknown>, ok: string) => {
    setOcupado(id);
    try { await fn(); avisar(ok, "ok"); recargar(); onCambio(); } catch (err) { avisar((err as Error).message, "err"); } finally { setOcupado(null); }
  };
  const copia = async (t: string, ok = "Copiado") => avisar((await copiar(t)) ? ok : t);
  return (
    <Modal titulo="Conectar Atalaya con Claude Desktop" onClose={onClose} ancho>
      {!e ? <Loader2 className="spin" /> : (
        <div className="stack">
          <p className="text-2">Hay tres formas. Usa <b>una</b>: con dos a la vez Claude vería las herramientas repetidas. Después de A o B, <b>cierra Claude Desktop del todo</b> (también desde el área de notificación, junto al reloj) y vuelve a abrirlo.</p>
          <ArranqueWeb />

          <section className="card">
            <div className="row between">
              <h3 style={{ margin: 0 }}><Plug size={15} style={{ verticalAlign: -2 }} /> A · Configuración de Claude Desktop (MCP) <span className="badge accent">recomendada</span></h3>
              {e.registrado && e.estaCarpeta ? <span className="badge ok">registrado</span> : e.registrado ? <span className="badge warn">apunta a otra carpeta</span> : <span className="badge">sin registrar</span>}
            </div>
            <p className="text-2">Atalaya se añade como servidor MCP local en el fichero de configuración de Claude Desktop. No necesita extensiones. Se hace copia de seguridad del fichero y no se toca nada más.</p>
            {!e.encontrado ? <p className="error">No se encuentra la configuración de Claude Desktop en este equipo. Ábrelo una vez y vuelve a intentarlo, o usa B o C.</p> : (
              <>
                <p className="muted mono" style={{ fontSize: 12 }}>{e.fichero}</p>
                {e.error && <p className="error">{e.error}</p>}
                <div className="row">
                  <button className="btn primary" disabled={!!ocupado} onClick={() => hacer("reg", () => api("/api/claude/registrar", { method: "POST" }), "Registrado. Cierra Claude Desktop del todo y vuelve a abrirlo.")}>{ocupado === "reg" ? <Loader2 size={14} className="spin" /> : <Plug size={14} />} {e.registrado ? "Volver a registrar" : "Conectar"}</button>
                  {e.registrado && <button className="btn" disabled={!!ocupado} onClick={() => hacer("quitar", () => api("/api/claude/quitar", { method: "POST" }), "Quitado. Reinicia Claude Desktop.")}><Unplug size={14} /> Quitar</button>}
                </div>
                <p className="muted" style={{ fontSize: 12 }}>¿Prefieres hacerlo a mano? El manual (apartado 4) explica cómo editar la configuración desde Claude Desktop → Ajustes → Desarrollador → «Editar configuración».</p>
              </>
            )}
          </section>

          <section className="card">
            <h3><Puzzle size={15} style={{ verticalAlign: -2 }} /> B · Extensión de Claude Desktop</h3>
            <p className="text-2">Si tu organización permite extensiones. Si el administrador ya ha publicado «Atalaya» para todos, búscala en Claude Desktop → Ajustes → Extensiones e instálala con un clic. Si no, instálala desde el fichero:</p>
            <ol className="text-2" style={{ marginTop: 0 }}>
              <li>Pulsa «Mostrar el fichero» (se abre su carpeta con <code>atalaya.mcpb</code> seleccionado) o copia su ruta.</li>
              <li>En Claude Desktop: <b>Ajustes → Extensiones → Ajustes avanzados → «Instalar extensión…»</b> y elige ese fichero.</li>
              <li>Comprueba que «Carpeta de Atalaya» es <code>{raiz}</code> y pulsa <b>Instalar</b>.</li>
            </ol>
            {e.extension ? (
              <div className="row">
                <button className="btn" onClick={() => hacer("ext", () => api("/api/extension/mostrar", { method: "POST" }), "Abierta la carpeta con la extensión seleccionada")}><FolderOpen size={14} /> Mostrar el fichero</button>
                <button className="btn" onClick={() => copia(e.extension!, "Ruta de la extensión copiada")}><Copy size={14} /> Copiar ruta</button>
              </div>
            ) : <p className="error">No está generada la extensión: ejecuta de nuevo el instalador.</p>}
            <p className="muted" style={{ fontSize: 12 }}>Hacer doble clic en el fichero no sirve: Windows no lo asocia con Claude Desktop y te pregunta con qué programa abrirlo.</p>
          </section>

          <section className="card">
            <h3><SquareTerminal size={15} style={{ verticalAlign: -2 }} /> C · Pestaña Code sobre tu carpeta</h3>
            <p className="text-2">Sin instalar nada. Sirve aunque la organización no permita extensiones. En Claude Desktop abre la pestaña <b>Code</b>, elige <b>abrir una carpeta local</b> y selecciona tu carpeta de Atalaya. La primera vez, acepta usar el servidor «atalaya» y los ajustes del proyecto. Además, así la app ve las sesiones completas.</p>
            <div className="row"><button className="btn" onClick={() => copia(raiz, "Ruta de la carpeta copiada")}><Copy size={14} /> Copiar ruta de la carpeta</button></div>
          </section>
        </div>
      )}
    </Modal>
  );
}
