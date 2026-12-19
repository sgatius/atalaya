// Las pantallas calculadas sobre las fotos se refrescan solas: cuando algo avisa de datos nuevos, al volver a la
// pestaña y cada minuto (la sincronización automática ocurre en segundo plano).
import { useEffect, useRef } from "react";

const EVENTO = "atalaya:datos";
export const hayDatosNuevos = () => window.dispatchEvent(new Event(EVENTO));

export function useRefresco(recargar: () => void) {
  const fn = useRef(recargar);
  fn.current = recargar;
  useEffect(() => {
    const ya = () => fn.current();
    const t = setInterval(() => { if (!document.hidden) ya(); }, 60000);
    window.addEventListener(EVENTO, ya);
    window.addEventListener("focus", ya);
    return () => { clearInterval(t); window.removeEventListener(EVENTO, ya); window.removeEventListener("focus", ya); };
  }, []);
}
