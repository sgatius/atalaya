import { lazy, Suspense, useEffect, useState } from "react";
import { Activity, Brain, ShieldAlert, GitPullRequest, BookOpen, FolderTree, Home, Moon, ChevronLeft, LayoutGrid, Plug, Sun } from "lucide-react";
import { api, type Estado } from "./api";
import { ir, useCarga, useRuta } from "./ui";
import AvisoActualizacion from "./AvisoActualizacion";
import Inicio from "./views/Inicio";
import CarteraView from "./views/Cartera";
import Plugins, { PantallaPlugin } from "./views/Plugins";
import Bienvenida from "./views/Bienvenida";
import Raid from "./views/Raid";
import Sesiones from "./views/Sesiones";

// Pantallas que no hacen falta al abrir: se cargan al entrar en ellas
const Actividad = lazy(() => import("./views/Actividad"));
const Ayuda = lazy(() => import("./views/Ayuda"));
const Cambios = lazy(() => import("./views/Cambios"));
const Memoria = lazy(() => import("./views/Memoria"));

const leerLS = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const guardarLS = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch {} };

function useModo() {
  const sistema = window.matchMedia?.("(prefers-color-scheme: light)").matches ? "light" : "dark";
  const [modo, setModo] = useState<string>(leerLS("atalaya.modo") || sistema);
  useEffect(() => { document.documentElement.dataset.mode = modo; guardarLS("atalaya.modo", modo); }, [modo]);
  return [modo, () => setModo(modo === "dark" ? "light" : "dark")] as const;
}

const NAV = [
  { id: "inicio", texto: "Inicio", icono: Home },
  { id: "cartera", texto: "Cartera", icono: FolderTree },
  { id: "riesgos", texto: "Riesgos", icono: ShieldAlert },
  { id: "memoria", texto: "Memoria", icono: Brain },
  { id: "cambios", texto: "Cambios", icono: GitPullRequest },
  { id: "actividad", texto: "Actividad", icono: Activity },
  { id: "plugins", texto: "Plugins", icono: Plug },
  { id: "ayuda", texto: "Ayuda y tutorial", icono: BookOpen },
];

export default function App() {
  const ruta = useRuta();
  const [modo, cambiarModo] = useModo();
  const estado = useCarga(() => api<Estado>("/api/estado"));
  // El menú se puede dejar solo con iconos; se recuerda
  const [contraido, setContraido] = useState(() => leerLS("atalaya.menu") === "contraido");
  const alternarMenu = () => { guardarLS("atalaya.menu", contraido ? "" : "contraido"); setContraido(!contraido); };
  const [bienvenida, setBienvenida] = useState(() => !leerLS("atalaya.bienvenida"));
  const seccion = ruta[0] === "nodo" ? "cartera" : ruta[0];
  const pendientes = estado.datos?.primerosPasos.filter((p) => !p.hecho).length ?? 0;
  // Los plugins activos pueden añadir su entrada al menú (antes de «Plugins»)
  const dePlugins = (estado.datos?.menu ?? []).map((m) => ({ id: `app/${m.id}`, texto: m.texto, icono: LayoutGrid }));
  const corte = NAV.findIndex((n) => n.id === "plugins");
  const menu = [...NAV.slice(0, corte), ...dePlugins, ...NAV.slice(corte)];

  const cerrarBienvenida = (destino?: string) => {
    guardarLS("atalaya.bienvenida", new Date().toISOString());
    setBienvenida(false);
    if (destino) ir(destino);
  };

  // La pantalla de Jira (iframe local) pide abrir un cambio
  useEffect(() => {
    const oir = (e: MessageEvent) => {
      if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(e.origin) || e.data?.type !== "atalaya:navigate") return;
      const m = /^#\/runs\/chg:([A-Za-z0-9._-]+)$/.exec(String(e.data.hash));
      if (m) ir(`cambios/${m[1]}`);
    };
    window.addEventListener("message", oir);
    return () => window.removeEventListener("message", oir);
  }, []);

  let vista;
  if (seccion === "riesgos") vista = <><div className="page-head"><div><h1>Riesgos y decisiones</h1><p className="muted">Riesgos, incidencias, supuestos, dependencias y decisiones de toda tu cartera.</p></div></div><Raid /></>;
  else if (seccion === "memoria") vista = <Memoria seleccion={ruta[1]} />;
  else if (seccion === "cambios") vista = <Cambios seleccion={ruta[1]} />;
  else if (seccion === "cartera") vista = <CarteraView seleccion={ruta[1]} pestana={ruta[2]} />;
  else if (seccion === "actividad") vista = <Actividad />;
  else if (seccion === "app") vista = <PantallaPlugin key={ruta[1]} id={ruta[1]} titulo={estado.datos?.menu.find((m) => m.id === ruta[1])?.texto} desdeMenu />;
  else if (seccion === "plugins" && ruta[2] === "pantalla") vista = <PantallaPlugin id={ruta[1]} />;
  else if (seccion === "plugins") vista = <Plugins pestana={ruta[1]} onCambio={estado.recargar} />;
  else if (seccion === "ayuda") vista = <Ayuda seccion={ruta[1]} leccion={ruta[2]} />;
  else vista = <Inicio estado={estado.datos} recargar={estado.recargar} />;

  return (
    <div className={`app${contraido ? " contraido" : ""}`}>
      <aside className="side">
        <button className="plegar" onClick={alternarMenu} aria-expanded={!contraido} title={contraido ? "Desplegar el menú" : "Contraer el menú"} aria-label={contraido ? "Desplegar el menú" : "Contraer el menú"}><ChevronLeft size={14} /></button>
        <div className="brand">
          <img src="/atalaya.svg" width={30} height={30} alt="" style={{ borderRadius: 8 }} />
          <div className="texto">Atalaya<small>v{estado.datos?.version ?? "…"}</small></div>
        </div>
        {menu.map((n) => (
          <a key={n.id} href={`#/${n.id}`} title={n.texto} aria-label={n.texto} className={`nav${(seccion === "app" ? `app/${ruta[1]}` : seccion) === n.id ? " on" : ""}`}>
            <n.icono size={17} /> <span className="texto">{n.texto}</span>
            {n.id === "inicio" && pendientes > 0 && <span className="count">{pendientes} por hacer</span>}
          </a>
        ))}
        <div className="foot">
          <button className="btn ghost sm" onClick={cambiarModo} title={modo === "dark" ? "Modo claro" : "Modo oscuro"} aria-label={modo === "dark" ? "Modo claro" : "Modo oscuro"}>{modo === "dark" ? <Sun size={14} /> : <Moon size={14} />} <span className="texto">Modo {modo === "dark" ? "claro" : "oscuro"}</span></button>
          <span className="texto" title={estado.datos?.raiz}>Carpeta: {estado.datos?.raiz.split(/[\\/]/).slice(-2).join("\\") ?? "…"}</span>
        </div>
      </aside>
      <main className="main">
        <AvisoActualizacion />
        {!bienvenida && ruta[2] !== "pantalla" && seccion !== "app" && <Sesiones />}
        <Suspense fallback={<div className="empty">Cargando…</div>}>{vista}</Suspense>
      </main>
      {bienvenida && seccion === "inicio" && <Bienvenida onClose={cerrarBienvenida} />}
    </div>
  );
}
