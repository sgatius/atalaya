import { useState } from "react";
import { Download, X } from "lucide-react";
import { api, type Actualizacion } from "./api";
import { useCarga } from "./ui";

const CLAVE = "atalaya.actualizacion.ignorada";
const leerLS = () => { try { return localStorage.getItem(CLAVE); } catch { return null; } };

/** «Hay una versión nueva»: solo si el repositorio está configurado y hay algo más nuevo que lo instalado. */
export default function AvisoActualizacion() {
  const { datos } = useCarga(() => api<Actualizacion>("/api/actualizacion"));
  const [ignorada, setIgnorada] = useState(leerLS);
  if (!datos?.hay || !datos.ultima || ignorada === datos.ultima) return null;
  const cerrar = () => { try { localStorage.setItem(CLAVE, datos.ultima!); } catch {} setIgnorada(datos.ultima!); };
  return (
    <div className="aviso-version" role="status">
      <Download size={16} />
      <span>
        <b>Hay una versión nueva de Atalaya: {datos.ultima}</b> (tienes la {datos.actual}). Descarga el zip, descomprímelo y ejecuta
        {" "}<span className="mono">Instalar Atalaya.cmd</span>: se conservan tu cartera y tu configuración.
      </span>
      {datos.url && <a className="btn sm primary" href={datos.url} target="_blank" rel="noreferrer">Ver y descargar</a>}
      <button className="btn ghost sm" onClick={cerrar} aria-label="No avisar de esta versión" title="No avisar de esta versión"><X size={14} /></button>
    </div>
  );
}
