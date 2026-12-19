import { createContext, useCallback, useContext, useEffect, useState, type ReactNode, useRef } from "react";
import { createPortal } from "react-dom";
import { MoreHorizontal, X } from "lucide-react";

// ---------- avisos ----------
type Aviso = { id: number; texto: string; tipo: "info" | "ok" | "err" };
const AvisosCtx = createContext<(texto: string, tipo?: Aviso["tipo"]) => void>(() => {});
export const useAviso = () => useContext(AvisosCtx);

export function Avisos({ children }: { children: ReactNode }) {
  const [lista, setLista] = useState<Aviso[]>([]);
  const avisar = useCallback((texto: string, tipo: Aviso["tipo"] = "info") => {
    const id = Date.now() + Math.random();
    setLista((l) => [...l, { id, texto, tipo }]);
    setTimeout(() => setLista((l) => l.filter((a) => a.id !== id)), tipo === "err" ? 8000 : 4000);
  }, []);
  return (
    <AvisosCtx.Provider value={avisar}>
      {children}
      <div className="avisos">{lista.map((a) => <div key={a.id} className={`aviso ${a.tipo}`}>{a.texto}</div>)}</div>
    </AvisosCtx.Provider>
  );
}

// ---------- modal ----------
// Se pinta en document.body (portal): dentro de una .card, su backdrop-filter haría de bloque contenedor del
// position: fixed y el diálogo quedaría recortado dentro de la tarjeta (mismo problema que anotó Atalaya en su memoria).
/** Lo que se pulsa y no es un botón: también con teclado (Tab para llegar, Intro o espacio para activar). */
export const pulsable = (accion: () => void) => ({
  role: "button", tabIndex: 0, onClick: accion,
  onKeyDown: (e: { key: string; target: EventTarget; currentTarget: EventTarget; preventDefault: () => void }) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); accion(); } },
});

export function Modal({ titulo, onClose, children, ancho }: { titulo: ReactNode; onClose: () => void; children: ReactNode; ancho?: boolean }) {
  const caja = useRef<HTMLDivElement>(null);
  // El foco entra en el diálogo, no se escapa con Tab y vuelve a donde estaba al cerrar
  useEffect(() => {
    const antes = document.activeElement as HTMLElement | null;
    if (!caja.current?.contains(document.activeElement)) caja.current?.focus();
    return () => antes?.focus?.();
  }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key !== "Tab" || !caja.current) return;
      const f = [...caja.current.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]),select,textarea,[tabindex="0"]')];
      if (!f.length) return;
      const fuera = !caja.current.contains(document.activeElement) || document.activeElement === caja.current;
      if (e.shiftKey && (fuera || document.activeElement === f[0])) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && (document.activeElement === f[f.length - 1] || !caja.current.contains(document.activeElement))) { e.preventDefault(); f[0].focus(); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return createPortal(
    <div className="modal-fondo" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`modal${ancho ? " ancho" : ""}`} role="dialog" aria-modal="true" ref={caja} tabIndex={-1} aria-label={typeof titulo === "string" ? titulo : undefined}>
        <div className="modal-head">
          <h2 style={{ margin: 0 }}>{titulo}</h2>
          <button className="btn ghost sm" onClick={onClose} aria-label="Cerrar"><X size={16} /></button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

/** Diálogo de confirmación. `onSi` puede ser asíncrono: el botón queda deshabilitado mientras dura. */
export function Confirmar({ titulo, children, boton, peligro, onSi, onNo }: { titulo: ReactNode; children: ReactNode; boton: ReactNode; peligro?: boolean; onSi: () => unknown; onNo: () => void }) {
  const [ocupado, setOcupado] = useState(false);
  return (
    <Modal titulo={titulo} onClose={onNo}>
      <div className="text-2">{children}</div>
      <div className="row" style={{ justifyContent: "flex-end", marginTop: 16 }}>
        <button className="btn" onClick={onNo}>Cancelar</button>
        <button className={`btn ${peligro ? "peligro" : "primary"}`} disabled={ocupado} onClick={async () => { setOcupado(true); try { await onSi(); } finally { setOcupado(false); } }}>{boton}</button>
      </div>
    </Modal>
  );
}

// ---------- menú «⋯» ----------
/** Acciones poco frecuentes detrás de un botón «⋯». Se cierra al elegir, al pulsar fuera y con Escape. */
export function MenuMas({ opciones }: { opciones: { texto: string; icono?: ReactNode; peligro?: boolean; onClick: () => void }[] }) {
  const [abierto, setAbierto] = useState(false);
  const caja = useRef<HTMLDivElement>(null);
  const boton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!abierto) return;
    caja.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const fuera = (e: PointerEvent) => { if (!caja.current?.contains(e.target as Node)) setAbierto(false); };
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setAbierto(false); boton.current?.focus(); }
      if (e.key === "Tab") setAbierto(false);
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      const xs = [...(caja.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
      xs[(xs.indexOf(document.activeElement as HTMLElement) + (e.key === "ArrowDown" ? 1 : -1) + xs.length) % xs.length]?.focus();
    };
    document.addEventListener("pointerdown", fuera);
    document.addEventListener("keydown", tecla);
    return () => { document.removeEventListener("pointerdown", fuera); document.removeEventListener("keydown", tecla); };
  }, [abierto]);
  return (
    <div className="menu-mas" ref={caja}>
      <button ref={boton} className="btn" aria-haspopup="menu" aria-expanded={abierto} title="Más acciones" aria-label="Más acciones" onClick={() => setAbierto(!abierto)}><MoreHorizontal size={15} /></button>
      {abierto && <div className="menu-opciones" role="menu">{opciones.map((o) => <button key={o.texto} role="menuitem" className={o.peligro ? "error" : undefined} onClick={() => { boton.current?.focus(); setAbierto(false); o.onClick(); }}>{o.icono} {o.texto}</button>)}</div>}
    </div>
  );
}

// ---------- datos ----------
/** Carga asíncrona simple con recarga. */
export function useCarga<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [datos, setDatos] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const recargar = useCallback(async () => {
    setCargando(true);
    try { setDatos(await fn()); setError(null); } catch (e) { setError((e as Error).message); } finally { setCargando(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { recargar(); }, [recargar]);
  return { datos, error, cargando, recargar, setDatos };
}

// ---------- rutas por hash ----------
export function useRuta(): string[] {
  const leer = () => (window.location.hash.replace(/^#\/?/, "") || "inicio").split("/").map(decodeURIComponent);
  const [ruta, setRuta] = useState(leer);
  useEffect(() => {
    const f = () => setRuta(leer());
    window.addEventListener("hashchange", f);
    return () => window.removeEventListener("hashchange", f);
  }, []);
  return ruta;
}
export const ir = (ruta: string) => { window.location.hash = `#/${ruta}`; };
