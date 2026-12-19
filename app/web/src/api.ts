// Cliente de la API local de Atalaya. Las peticiones que cambian algo llevan X-Atalaya (el servidor las exige).
export async function api<T = unknown>(ruta: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const method = opts.method || "GET";
  const r = await fetch(ruta, {
    method,
    headers: method === "GET" ? undefined : { "content-type": "application/json", "x-atalaya": "1" },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j as { error?: string }).error || `Error ${r.status}`);
  return j as T;
}

export type Paso = { id: string; titulo: string; hecho: boolean; detalle: string; ejemplos?: number; propios?: number; registrado?: boolean; claudeEncontrado?: boolean; conexiones?: number };
export type EstadoClaude = { encontrado: boolean; fichero?: string; tipo?: string; registrado: boolean; estaCarpeta?: boolean; raiz?: string; comando?: string; error?: string; extension: string | null };
export type EntradaPapelera = { entrada: string; id: string; nombre: string; tipo: "grupo" | "proyecto"; ruta: string; padre: string | null; padreNombre: string | null; contenido: string[]; ejemplo: boolean; eliminado: string };
export type ResultadoVaciado = { eliminados: string[]; conservados: { id: string; nombre: string; motivo: string }[] };
export type Actualizacion = { activo: boolean; actual: string; ultima?: string; hay: boolean; url?: string; notas?: string; comprobado?: string };
export type Estado = { app: string; version: string; raiz: string; extension: boolean; primerosPasos: Paso[]; menu: { id: string; texto: string }[] };

// Sistemas de gestión (Jira, Azure DevOps, GitLab…): contrato de gestión v1 (docs/contrato-gestion.md)
export type Por = "todo" | "epicas" | "etiquetas" | "area" | "hito" | "tablero" | "consulta";
export const POR_NOMBRE: Record<Por, string> = { todo: "Todo el espacio", epicas: "Épicas", etiquetas: "Etiquetas", area: "Áreas / componentes", hito: "Hitos / versiones", tablero: "Tablero", consulta: "Consulta nativa" };
export type Trabajo = { conexion?: string; contenedor?: string; por?: Por; valores?: string[]; consulta?: string };
export type Ambito = { conexion: string | null; sistema: string | null; nombreConexion: string | null; contenedor: string | null; por?: Por | "proyectos"; valores?: string[]; consulta?: string; descripcion?: string; incompleto?: string } | null;
export type Valores = { estado: Espacios["estado"]; valores?: { valor: string; nombre: string; contenedor?: string }[]; hayMas?: boolean; aviso?: string; mensaje?: string };
export type Espacios = { estado: "ok" | "sin-sesion" | "sin-plugin" | "error"; contenedores?: { clave: string; nombre: string }[]; mensaje?: string; plugin: string | null };
export type EstadoSistema = { sistema: string; plugin: string | null; nombre: string; estado: string | null; listo: boolean; aviso?: string };
export type Conexion = { id: string; sistema: string; nombre: string; url?: string; sistemaEstado: EstadoSistema; catalogos: { contenedor: string; fichero: string }[]; usadaEn: string[] };
export type Adaptador = { plugin: string; nombrePlugin: string; sistema: string; nombre: string; contenedor: string; ambitoPor: Por[]; estado: string; contenedorPatron: string | null; contenedorAyuda: string | null };
export type Conexiones = { conexiones: Conexion[]; adaptadores: Adaptador[] };

export type NodoArbol = { id: string; tipo: "grupo" | "proyecto"; nombre: string; estado?: string; cliente?: string; acota?: { por: Por; valores?: string[] }; ejemplo?: boolean; hijos: NodoArbol[] };
export type Cartera = { cartera: NodoArbol[]; errores: string[]; ejemplos: number; contexto: { nodo: string | null; at: string } | null };
export type Ficha = {
  id: string; tipo: "grupo" | "proyecto"; nombre: string; alias: string[]; descripcion?: string; estado?: string; cliente?: string; contrato?: string; ejemplo?: boolean;
  trabajo?: Trabajo;
  rituales?: { nombre: string; cuando: string }[]; umbrales?: Record<string, number>;
  ruta: string; padre: string | null; hijos: { id: string; nombre: string; tipo: string; ambito: string | null; incompleto: string | null }[];
  origen: Record<string, string>; camino: { id: string; nombre: string }[];
  memoria: { fichero: string; fecha: string; titulo: string; texto: string }[];
  ambito: Ambito; sistema: EstadoSistema | null; catalogoCampos: { fichero: string; campos: number; actualizado: string | null } | null;
};

export type Evento = {
  ts: string; fuente: "pasarela" | "code" | "app"; tipo: string; tool?: string; plugin?: string | null; args?: unknown; ok?: boolean; ms?: number;
  resultado?: string; error?: string; sesion?: string | null; peticion?: string; respuesta?: string | null; agente?: string; motivo?: string; origen?: string;
};
export type Sesion = { id: string; inicio: string; fin: string | null; ultimo: string; peticiones: number; herramientas: number; errores: number; primeraPeticion: string | null; ultimaRespuesta: string | null; abierta: boolean };

export type Campo = { key: string; label: string; type: "string" | "url" | "number" | "boolean" | "select"; required: boolean; secret: boolean; default?: unknown; options?: string[]; help?: string; value?: unknown; configured?: boolean };
export type Plugin = {
  id: string; name: string; version: string; description: string; status: "active" | "inactive" | "unconfigured" | "error"; enabled: boolean;
  missing: string[]; error?: string; updateAvailable?: string; fields: Campo[]; tools: { name: string; description: string }[];
  screens: { id: string; title: string; path: string; icon?: string; description?: string }[]; manual?: string | null; tags: string[];
};
export type Market = { plugins: { id: string; name: string; description: string; latest: string; installed?: string; tools: number; screens: unknown[]; error?: string; tags: string[] }[] };

/** Suscripción a los eventos nuevos del registro (SSE). Devuelve la función para cancelar. */
export function escucharEventos(fn: (e: Evento) => void): () => void {
  const es = new EventSource("/api/stream");
  es.onmessage = (m) => { try { fn(JSON.parse(m.data)); } catch {} };
  return () => es.close();
}

export async function copiar(texto: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(texto); return true; } catch { return false; }
}

export const fecha = (iso?: string | null) => (iso ? new Date(iso).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" }) : "—");
export const hora = (iso?: string | null) => (iso ? new Date(iso).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "—");
