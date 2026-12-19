// Modo (claro, oscuro o el del equipo) y paleta de cada modo. Es una preferencia de este navegador: va en localStorage.
// Los colores están en temas.css; aquí solo los nombres.
import { useEffect, useSyncExternalStore } from "react";

export type Modo = "light" | "dark";
export type Preferencia = Modo | "sistema";
export type Apariencia = { preferencia: Preferencia; modo: Modo; temas: Record<Modo, string> };

export const PALETAS: Record<Modo, { id: string; nombre: string; detalle: string }[]> = {
  light: [
    { id: "niebla", nombre: "Niebla", detalle: "Gris azulado" },
    { id: "cielo", nombre: "Cielo", detalle: "Azul suave" },
    { id: "salvia", nombre: "Salvia", detalle: "Verde tranquilo" },
    { id: "arena", nombre: "Arena", detalle: "Cálido" },
    { id: "papel", nombre: "Papel", detalle: "Blanco y negro" },
  ],
  dark: [
    { id: "grafito", nombre: "Grafito", detalle: "Azul sobre gris" },
    { id: "medianoche", nombre: "Medianoche", detalle: "Azul marino" },
    { id: "bosque", nombre: "Bosque", detalle: "Verde profundo" },
    { id: "brasa", nombre: "Brasa", detalle: "Cálido" },
    { id: "carbon", nombre: "Carbón", detalle: "Sin color" },
  ],
};

const leer = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const guardar = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch {} };
const claro = window.matchMedia?.("(prefers-color-scheme: light)");

const paleta = (m: Modo) => PALETAS[m].find((p) => p.id === leer(`atalaya.tema.${m}`))?.id ?? PALETAS[m][0].id;
function calcular(): Apariencia {
  const g = leer("atalaya.modo");
  const preferencia: Preferencia = g === "light" || g === "dark" ? g : "sistema";
  return { preferencia, modo: preferencia === "sistema" ? (claro?.matches ? "light" : "dark") : preferencia, temas: { light: paleta("light"), dark: paleta("dark") } };
}

let actual = calcular();
const oyentes = new Set<() => void>();
function aplicar() {
  actual = calcular();
  document.documentElement.dataset.mode = actual.modo;
  document.documentElement.dataset.tema = actual.temas[actual.modo];
  oyentes.forEach((f) => f());
}
aplicar(); // al importarse, antes de pintar nada: sin destello del otro modo
claro?.addEventListener?.("change", aplicar);
window.addEventListener("storage", (e) => { if (e.key?.startsWith("atalaya.")) aplicar(); });

export function elegirModo(p: Preferencia) { guardar("atalaya.modo", p); aplicar(); }
/** Elige la paleta de un modo. Si el modo está fijado al otro, cambia a este para que se vea. */
export function elegirPaleta(modo: Modo, id: string) {
  guardar(`atalaya.tema.${modo}`, id);
  if (actual.preferencia !== "sistema") guardar("atalaya.modo", modo);
  aplicar();
}
export const useApariencia = () => useSyncExternalStore((f) => { oyentes.add(f); return () => { oyentes.delete(f); }; }, () => actual);

const COLORES = ["bg", "surface-solid", "text", "text-2", "muted", "accent", "accent-ink", "ok", "warn", "err"];
/** Pasa los colores a la pantalla de un plugin (otro origen: no puede leerlos). Se repite al cargar y al cambiar de tema. */
export function enviarTema(marco: HTMLIFrameElement | null, url: string) {
  const css = getComputedStyle(document.documentElement);
  marco?.contentWindow?.postMessage({ type: "atalaya:theme", mode: actual.modo, colores: Object.fromEntries(COLORES.map((c) => [c, css.getPropertyValue(`--${c}`).trim()])) }, new URL(url).origin);
}
export function useTemaEnMarco(marco: { current: HTMLIFrameElement | null }, url: string | null) {
  const a = useApariencia();
  // Antes de cargar, el marco aún no es del plugin: de eso se ocupa onLoad
  useEffect(() => { if (url && marco.current?.dataset.listo) enviarTema(marco.current, url); }, [a, url, marco]);
}
