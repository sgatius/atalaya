import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Excalidraw, exportToSvg, serializeAsJSON } from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import "./app.css";

type Node = { name: string; path: string; type: "folder" | "diagram"; children?: Node[] };
type Api = any;

const EXT = ".excalidraw";
const qs = new URLSearchParams(location.search);
const DEFAULT_BG = "#f5faff";
const AUTOSAVE_DEBOUNCE_MS = 1500;
const AUTOSAVE_MAX_WAIT_MS = 10000;
const LAST_KEY = "atalaya-excalidraw:last";
const THEME_KEY = "atalaya-excalidraw:theme";
const DRAFTS = ""; // borradores sueltos en la raíz
const savedTheme = (localStorage.getItem(THEME_KEY) as "light" | "dark" | null) || "dark";
const pad = (n: number) => String(n).padStart(2, "0");
const tempName = (dir = DRAFTS) => {
  const d = new Date();
  return `${dir ? dir + "/" : ""}sin-titulo-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}${EXT}`;
};

async function api<T = any>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as T;
}

const enc = encodeURIComponent;
const parentOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
const flatDiagrams = (nodes: Node[]): string[] =>
  nodes.flatMap((n) => (n.type === "diagram" ? [n.path] : flatDiagrams(n.children || [])));

const nameOf = (p: string) => p.slice(p.lastIndexOf("/") + 1).replace(EXT, "");
const joinPath = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);
const countDiagrams = (n: Node): number => (n.type === "diagram" ? 1 : (n.children || []).reduce((a, c) => a + countDiagrams(c), 0));
const filterTree = (nodes: Node[], q: string): Node[] =>
  !q ? nodes : nodes.flatMap((n) => {
    if (n.type === "diagram") return n.name.toLowerCase().includes(q) ? [n] : [];
    const children = filterTree(n.children || [], q);
    return children.length || n.name.toLowerCase().includes(q) ? [{ ...n, children }] : [];
  });

const I = {
  chevron: <svg viewBox="0 0 16 16" width="12" height="12"><path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>,
  folder: <svg viewBox="0 0 16 16" width="15" height="15"><path d="M1.5 4.2c0-.7.5-1.2 1.2-1.2h3.2l1.4 1.5h5.9c.7 0 1.3.5 1.3 1.2v6.6c0 .7-.6 1.2-1.3 1.2H2.7c-.7 0-1.2-.5-1.2-1.2z" fill="currentColor" opacity=".9" /></svg>,
  folderOpen: <svg viewBox="0 0 16 16" width="15" height="15"><path d="M1.5 4.2c0-.7.5-1.2 1.2-1.2h3.2l1.4 1.5h5.4c.7 0 1.2.5 1.2 1.2V6H4.2L1.5 12.2z" fill="currentColor" opacity=".55" /><path d="M3.8 6.5h11l-2.4 6.2H1.5z" fill="currentColor" opacity=".9" /></svg>,
  diagram: <svg viewBox="0 0 16 16" width="15" height="15"><rect x="1.5" y="2" width="5.5" height="4.5" rx="1.2" fill="none" stroke="currentColor" strokeWidth="1.3" /><rect x="9" y="9.5" width="5.5" height="4.5" rx="1.2" fill="none" stroke="currentColor" strokeWidth="1.3" /><path d="M4.2 6.5v4.7H9" fill="none" stroke="currentColor" strokeWidth="1.3" /></svg>,
  plusFile: <svg viewBox="0 0 16 16" width="14" height="14"><path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>,
  plusFolder: <svg viewBox="0 0 16 16" width="14" height="14"><path d="M1.5 4.2c0-.7.5-1.2 1.2-1.2h3.2l1.4 1.5h5.9c.7 0 1.3.5 1.3 1.2v6.6c0 .7-.6 1.2-1.3 1.2H2.7c-.7 0-1.2-.5-1.2-1.2z" fill="none" stroke="currentColor" strokeWidth="1.3" /><path d="M8 7v4M6 9h4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" /></svg>,
  edit: <svg viewBox="0 0 16 16" width="13" height="13"><path d="M10.5 2.5l3 3L6 13H3v-3z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" /></svg>,
  trash: <svg viewBox="0 0 16 16" width="13" height="13"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" /></svg>,
  refresh: <svg viewBox="0 0 16 16" width="14" height="14"><path d="M13 8a5 5 0 1 1-1.5-3.6M13 2.5v3h-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>,
  collapse: <svg viewBox="0 0 16 16" width="14" height="14"><path d="M10 3.5L5.5 8l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>,
  save: <svg viewBox="0 0 16 16" width="13" height="13"><path d="M3 2.5h8l2.5 2.5v8.5H3z M5.5 2.5v3.5h4.5V2.5 M5.5 13.5V9.5h5v4" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" /></svg>,
};

type Editing = { kind: "rename"; path: string } | { kind: "folder"; parent: string } | null;

// Diálogo propio (sin alert/confirm del navegador), mismo aspecto que el modal de preguntas de Atalaya.
type AskReq = { message: string; alert?: boolean; danger?: boolean; resolve: (v: boolean) => void };
let pushAsk: ((r: AskReq) => void) | null = null;
const ask = (message: string, opts: { danger?: boolean } = {}) =>
  new Promise<boolean>((resolve) => (pushAsk ? pushAsk({ message, ...opts, resolve }) : resolve(false)));
const notice = (message: string) =>
  new Promise<void>((resolve) => (pushAsk ? pushAsk({ message, alert: true, resolve: () => resolve() }) : resolve()));

function AskHost() {
  const [queue, setQueue] = useState<AskReq[]>([]);
  useEffect(() => { pushAsk = (r) => setQueue((q) => [...q, r]); return () => { pushAsk = null; }; }, []);
  const cur = queue[0];
  useEffect(() => {
    if (!cur) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); done(false); } };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }); // eslint-disable-line
  if (!cur) return null;
  function done(v: boolean) { cur.resolve(v); setQueue((q) => q.slice(1)); }
  return (
    <div className="ask-backdrop" onMouseDown={(e) => e.target === e.currentTarget && done(false)}>
      <div className="ask-modal" role="dialog">
        <div className="ask-head"><strong>{cur.alert ? "Aviso" : "Confirmar"}</strong><button className="icon-btn" title="Cerrar (Esc)" onClick={() => done(false)}>✕</button></div>
        <div className="ask-body">{cur.message}</div>
        <div className="ask-foot">
          {!cur.alert && <button className="ask-btn" onClick={() => done(false)}>Cancelar</button>}
          <button className={`ask-btn ${cur.danger ? "danger" : "primary"}`} autoFocus onClick={() => done(true)}>{cur.alert ? "Entendido" : "Aceptar"}</button>
        </div>
      </div>
    </div>
  );
}

function InlineInput({ initial, onDone, depth, icon }: { initial: string; onDone: (v: string | null) => void; depth: number; icon: ReactNode }) {
  const [v, setV] = useState(initial);
  const done = useRef(false);
  const finish = (val: string | null) => { if (done.current) return; done.current = true; onDone(val); };
  return (
    <div className="row editing" style={{ paddingLeft: 10 + depth * 14 }}>
      <span className="chev" />
      <span className="ico">{icon}</span>
      <input autoFocus value={v} onFocus={(e) => e.target.select()} onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") finish(v.trim() || null); if (e.key === "Escape") finish(null); }}
        onBlur={() => finish(v.trim() || null)} />
    </div>
  );
}

type TreeProps = {
  nodes: Node[]; depth?: number; current: string | null; folder: string; open: Set<string>; editing: Editing; dropTarget: string | null; forceOpen: boolean;
  onToggle: (p: string) => void; onSelect: (n: Node) => void; onNewDiagram: (dir: string) => void; onNewFolder: (dir: string) => void;
  onRename: (p: string) => void; onRemove: (n: Node) => void; onEditDone: (v: string | null) => void;
  onDrag: (p: string | null) => void; onDropOn: (dir: string, from?: string) => void; setDropTarget: (p: string | null) => void;
};

function Tree(props: TreeProps) {
  const { nodes, depth = 0, current, folder, open, editing, dropTarget, forceOpen } = props;
  const newFolderHere = editing?.kind === "folder" && depth === 0 && editing.parent === "";
  return (
    <ul className="tree">
      {newFolderHere && <li><InlineInput initial="nueva-carpeta" depth={depth} icon={I.folder} onDone={props.onEditDone} /></li>}
      {nodes.map((n) => {
        const isOpen = n.type === "folder" && (forceOpen || open.has(n.path));
        const renaming = editing?.kind === "rename" && editing.path === n.path;
        const childFolderEditing = editing?.kind === "folder" && editing.parent === n.path;
        const cls = ["row", n.type, n.type === "diagram" && n.name.startsWith("sin-titulo-") ? "untitled" : "",
          current === n.path ? "active" : "",
          n.type === "folder" && folder === n.path ? "selected" : "",
          n.type === "folder" && current?.startsWith(n.path + "/") ? "ancestor" : "",
          dropTarget === n.path ? "drop" : ""].join(" ");
        return (
          <li key={n.path}>
            {renaming ? (
              <InlineInput initial={n.name} depth={depth} icon={n.type === "folder" ? I.folder : I.diagram} onDone={props.onEditDone} />
            ) : (
              <div className={cls} style={{ paddingLeft: 10 + depth * 14 }} title={n.path}
                draggable
                onDragStart={(e) => { e.stopPropagation(); e.dataTransfer.setData("text/plain", n.path); e.dataTransfer.effectAllowed = "move"; props.onDrag(n.path); }}
                onDragEnd={() => { props.onDrag(null); props.setDropTarget(null); }}
                onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); props.setDropTarget(n.type === "folder" ? n.path : parentOf(n.path)); }}
                onDrop={(e) => { e.preventDefault(); e.stopPropagation(); props.onDropOn(n.type === "folder" ? n.path : parentOf(n.path), e.dataTransfer.getData("text/plain")); }}
                onClick={() => (n.type === "folder" ? props.onToggle(n.path) : props.onSelect(n))}
                onDoubleClick={(e) => { e.stopPropagation(); props.onRename(n.path); }}
              >
                <span className={`chev ${isOpen ? "open" : ""}`}>{n.type === "folder" ? I.chevron : null}</span>
                <span className="ico">{n.type === "folder" ? (isOpen ? I.folderOpen : I.folder) : I.diagram}</span>
                <span className="label">{n.name}</span>
                {n.type === "diagram" && n.name.startsWith("sin-titulo-") && <span className="tag" title="Borrador sin nombre: doble clic para renombrar">sin nombre</span>}
                {n.type === "folder" && <span className="count">{countDiagrams(n) || ""}</span>}
                <span className="row-actions" onClick={(e) => e.stopPropagation()}>
                  {n.type === "folder" && <>
                    <button title="Nuevo diagrama aquí" onClick={() => props.onNewDiagram(n.path)}>{I.plusFile}</button>
                    <button title="Nueva subcarpeta" onClick={() => props.onNewFolder(n.path)}>{I.plusFolder}</button>
                  </>}
                  <button title="Renombrar (doble clic)" onClick={() => props.onRename(n.path)}>{I.edit}</button>
                  <button title="Borrar" className="danger" onClick={() => props.onRemove(n)}>{I.trash}</button>
                </span>
              </div>
            )}
            {n.type === "folder" && (isOpen || childFolderEditing) && (
              <>
                {childFolderEditing && <InlineInput initial="nueva-carpeta" depth={depth + 1} icon={I.folder} onDone={props.onEditDone} />}
                {n.children?.length ? <Tree {...props} nodes={n.children} depth={depth + 1} />
                  : !childFolderEditing && <div className="row hint" style={{ paddingLeft: 10 + (depth + 1) * 14 + 34 }}>Vacía · arrastra aquí un diagrama</div>}
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function App() {
  const [tree, setTree] = useState<Node[]>([]);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [current, setCurrent] = useState<string | null>(qs.get("path") || localStorage.getItem(LAST_KEY));
  const [folder, setFolder] = useState<string>(current ? parentOf(current) : "");
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState("");
  const [collapsed, setCollapsed] = useState(false);
  const [editing, setEditing] = useState<Editing>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const newIn = useRef<string | null>(null);
  const [excalidraw, setExcalidraw] = useState<Api>(null);
  const loadedVersion = useRef<number>(0);
  const skipChanges = useRef(true);
  const saving = useRef<Promise<unknown> | null>(null);
  const debounce = useRef<number | undefined>(undefined);
  const firstDirtyAt = useRef<number>(0);
  const lastSceneTheme = useRef<string>(savedTheme);
  // Ruta a la que se cambia sin recargar la escena (tras guardar un borrador nuevo o renombrar).
  const keepScene = useRef<string | null>(null);

  const refresh = useCallback(async () => setTree((await api<{ tree: Node[] }>("GET", "/api/tree")).tree), []);
  useEffect(() => { refresh().catch((e) => setStatus(e.message)); }, [refresh]);

  const openAncestors = (p: string) =>
    setOpen((prev) => {
      const s = new Set(prev);
      const parts = p.split("/");
      for (let i = 1; i < parts.length; i++) s.add(parts.slice(0, i).join("/"));
      return s;
    });

  const sceneVersion = () =>
    (excalidraw?.getSceneElementsIncludingDeleted() || []).reduce((a: number, e: any) => a + (e.version || 0), 0);

  const load = useCallback(async (p: string | null) => {
    if (!excalidraw) return;
    skipChanges.current = true;
    if (!p) {
      excalidraw.resetScene();
      excalidraw.updateScene({ appState: { viewBackgroundColor: DEFAULT_BG, theme: lastSceneTheme.current } });
    } else {
      const scene = await api("GET", `/api/diagram?path=${enc(p)}`).catch((e) => {
        if (p === localStorage.getItem(LAST_KEY)) localStorage.removeItem(LAST_KEY);
        setCurrent(null);
        throw e;
      });
      if (scene.files) excalidraw.addFiles(Object.values(scene.files));
      excalidraw.updateScene({ elements: scene.elements || [], appState: { ...(scene.appState || {}), collaborators: new Map() } });
      excalidraw.scrollToContent(undefined, { fitToContent: true });
      openAncestors(p);
      setFolder(parentOf(p));
    }
    excalidraw.history.clear();
    loadedVersion.current = sceneVersion();
    setDirty(false);
    setTimeout(() => (skipChanges.current = false), 0);
    const url = new URL(location.href);
    p ? url.searchParams.set("path", p) : url.searchParams.delete("path");
    p ? localStorage.setItem(LAST_KEY, p) : localStorage.removeItem(LAST_KEY);
    history.replaceState(null, "", url);
    document.title = `Atalaya · ${p ? p.replace(EXT, "") : "Diagramas"}`;
  }, [excalidraw]);

  useEffect(() => {
    if (!excalidraw) return;
    if (current && keepScene.current === current) {
      keepScene.current = null;
      const url = new URL(location.href);
      url.searchParams.set("path", current);
      history.replaceState(null, "", url);
      localStorage.setItem(LAST_KEY, current);
      document.title = `Atalaya · ${current.replace(EXT, "")}`;
      setFolder(parentOf(current));
      return;
    }
    load(current).catch((e) => setStatus(e.message));
  }, [excalidraw, current]); // eslint-disable-line

  // Antes de cambiar de diagrama se guarda lo pendiente (ya no hay que descartar nada).
  const flushThen = (fn: () => void) => {
    if (!dirty) return fn();
    save({ auto: true }).then(fn, (e) => notice(`No se pudo guardar: ${e.message}`));
  };

  const select = (n: Node) => {
    if (n.path === current) return;
    flushThen(() => setCurrent(n.path));
  };

  const save = useCallback(async (opts: { auto?: boolean } = {}) => {
    if (!excalidraw) return;
    if (saving.current) await saving.current.catch(() => undefined);
    window.clearTimeout(debounce.current);
    firstDirtyAt.current = 0;
    // Nunca se pierde un dibujo: si aún no tiene nombre, se guarda como borrador con nombre temporal (renombrable).
    const target = current || tempName(newIn.current ?? DRAFTS);
    const version = sceneVersion();
    const elements = excalidraw.getSceneElements();
    const appState = excalidraw.getAppState();
    const files = excalidraw.getFiles();
    const json = serializeAsJSON(elements, appState, files, "local");
    const run = (async () => {
      const r = await api<{ path: string }>("PUT", `/api/diagram?path=${enc(target)}`, json);
      // Exportación SVG real del editor (en claro) para incrustar en specs; si falla no bloquea el guardado.
      exportToSvg({ elements, appState: { ...appState, exportBackground: true, exportWithDarkMode: false }, files })
        .then((svg) => api("PUT", `/api/svg?path=${enc(r.path)}`, { svg: svg.outerHTML }))
        .catch(() => undefined);
      return r;
    })();
    saving.current = run;
    let r: { path: string };
    try { r = await run; } finally { saving.current = null; }
    loadedVersion.current = version;
    if (sceneVersion() === version) setDirty(false);
    else window.setTimeout(() => saveRef.current?.({ auto: true }).catch(() => undefined), AUTOSAVE_DEBOUNCE_MS);
    setStatus(`${opts.auto ? "Autoguardado" : "Guardado"} ${new Date().toLocaleTimeString()}`);
    if (r.path !== current) {
      keepScene.current = r.path;
      setCurrent(r.path);
    }
    await refresh();
    openAncestors(r.path);
  }, [excalidraw, current, refresh]);

  const saveRef = useRef(save);
  saveRef.current = save;

  // Autoguardado: 1,5 s después del último cambio y, como mucho, cada 10 s mientras se dibuja sin parar.
  const scheduleAutosave = useCallback(() => {
    if (!firstDirtyAt.current) firstDirtyAt.current = Date.now();
    window.clearTimeout(debounce.current);
    const wait = Math.max(0, Math.min(AUTOSAVE_DEBOUNCE_MS, firstDirtyAt.current + AUTOSAVE_MAX_WAIT_MS - Date.now()));
    debounce.current = window.setTimeout(() => save({ auto: true }).catch((e) => setStatus(`Error al autoguardar: ${e.message}`)), wait);
  }, [save]);

  // Al salir de la pantalla (otra sección de Atalaya, cerrar pestaña) se guarda lo pendiente.
  useEffect(() => {
    const flush = () => {
      if (!excalidraw || skipChanges.current || sceneVersion() === loadedVersion.current) return;
      window.clearTimeout(debounce.current);
      const target = current || tempName(newIn.current ?? DRAFTS);
      const json = serializeAsJSON(excalidraw.getSceneElements(), excalidraw.getAppState(), excalidraw.getFiles(), "local");
      fetch(`/api/diagram?path=${enc(target)}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: json, keepalive: json.length < 60000 }).catch(() => undefined);
      localStorage.setItem(LAST_KEY, target);
    };
    const onVis = () => { if (document.visibilityState === "hidden") flush(); };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVis);
    return () => { window.removeEventListener("pagehide", flush); document.removeEventListener("visibilitychange", onVis); };
  }, [excalidraw, current]); // eslint-disable-line

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        e.stopPropagation();
        save().catch((err) => setStatus(err.message));
      }
      if (e.altKey && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
        const list = flatDiagrams(tree);
        if (!list.length) return;
        const i = current ? list.indexOf(current) : -1;
        const next = list[(i + (e.key === "ArrowDown" ? 1 : -1) + list.length) % list.length];
        if (next) flushThen(() => setCurrent(next));
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [save, tree, current, dirty]); // eslint-disable-line

  const act = (fn: () => Promise<unknown>) => fn().catch((e) => notice(e.message));

  const toggleFolder = (p: string) => {
    setFolder(p);
    setOpen((o) => { const n = new Set(o); n.has(p) ? n.delete(p) : n.add(p); return n; });
  };

  // Nuevo diagrama en la carpeta indicada: se guarda solo como <carpeta>/sin-titulo-<fecha> al empezar a dibujar.
  const newDiagram = (dir = folder) => flushThen(() => {
    newIn.current = dir;
    if (dir) openAncestors(dir + "/x");
    if (current === null) load(null);
    setCurrent(null);
    setStatus(`Nuevo diagrama en ${dir || "la raíz"}: se guarda solo al dibujar`);
  });

  const newFolder = (parent = folder) => {
    if (parent) openAncestors(parent + "/x");
    setEditing({ kind: "folder", parent });
  };

  const renamePath = (p: string) => setEditing({ kind: "rename", path: p });

  // Mueve/renombra un diagrama o carpeta; mantiene abierto el diagrama actual si cambia de ruta.
  const move = async (from: string, to: string) => {
    const isDiagram = from.endsWith(EXT);
    const toArg = isDiagram ? to.replace(/\.excalidraw$/, "") : to;
    if ((isDiagram ? toArg + EXT : toArg) === from) return;
    if (!isDiagram && (to === from || to.startsWith(from + "/"))) throw new Error("No puedes mover una carpeta dentro de sí misma");
    const affectsCurrent = current && (current === from || current.startsWith(from + "/"));
    if (affectsCurrent && dirty) await save();
    const r = await api<{ path: string }>("POST", "/api/rename", { from, to: toArg });
    if (affectsCurrent) {
      const next = current === from ? r.path : r.path + current!.slice(from.length);
      keepScene.current = next;
      setCurrent(next);
      openAncestors(next);
    }
    if (folder === from || folder.startsWith(from + "/")) setFolder(r.path + folder.slice(from.length));
    await refresh();
    openAncestors(r.path + "/x");
    setStatus(`Movido a ${r.path.replace(EXT, "")}`);
  };

  const onEditDone = (value: string | null) => {
    const e = editing;
    setEditing(null);
    if (!e || !value) return;
    if (/[/\\]/.test(value)) return void notice("El nombre no puede contener «/». Para mover, arrastra.");
    act(async () => {
      if (e.kind === "folder") {
        const p = joinPath(e.parent, value);
        await api("POST", `/api/folder?path=${enc(p)}`);
        await refresh();
        openAncestors(p + "/x");
        setFolder(p);
      } else {
        await move(e.path, joinPath(parentOf(e.path), value + (e.path.endsWith(EXT) ? EXT : "")));
      }
    });
  };

  const onDropOn = (dir: string, dropped?: string) => {
    const from = dropped || dragging;
    setDragging(null);
    setDropTarget(null);
    if (!from || parentOf(from) === dir) return;
    act(() => move(from, joinPath(dir, from.slice(from.lastIndexOf("/") + 1))));
  };

  const removeNode = (n: Node) => act(async () => {
    const isFolder = n.type === "folder";
    const count = isFolder ? countDiagrams(n) : 0;
    const msg = isFolder ? (count ? `¿Borrar la carpeta «${n.name}» y sus ${count} diagrama(s)?` : `¿Borrar la carpeta «${n.name}»?`) : `¿Borrar «${n.name}»?`;
    if (!await ask(msg, { danger: true })) return;
    const hitsCurrent = current && (current === n.path || current.startsWith(n.path + "/"));
    if (hitsCurrent) { window.clearTimeout(debounce.current); firstDirtyAt.current = 0; }
    await api("DELETE", `/api/entry?path=${enc(n.path)}${isFolder ? "&recursive=1" : ""}`);
    if (hitsCurrent) { setDirty(false); setCurrent(null); }
    if (folder === n.path || folder.startsWith(n.path + "/")) setFolder(parentOf(n.path));
    await refresh();
  });

  const shown = filterTree(tree, query.trim().toLowerCase());
  const total = tree.reduce((a, n) => a + countDiagrams(n), 0);

  return (
    <div className={`layout ${collapsed ? "collapsed" : ""}`}>
      <aside className="sidebar">
        <header>
          <div className="title"><span className="logo">{I.diagram}</span><strong>Diagramas</strong><span className="badge">{total}</span></div>
          <div className="tools">
            <button className="icon-btn" title={`Nuevo diagrama en ${folder || "la raíz"}`} onClick={() => newDiagram()}>{I.plusFile}</button>
            <button className="icon-btn" title={`Nueva carpeta en ${folder || "la raíz"}`} onClick={() => newFolder()}>{I.plusFolder}</button>
            <button className="icon-btn" title="Recargar" onClick={() => act(refresh)}>{I.refresh}</button>
            <button className="icon-btn" title="Ocultar panel" onClick={() => setCollapsed(true)}>{I.collapse}</button>
          </div>
        </header>
        <div className="search">
          <input placeholder="Buscar diagramas…" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
        </div>
        <div className={`tree-wrap ${dragging ? "dragging" : ""}`}
          onClick={(e) => { if (e.target === e.currentTarget) setFolder(""); }}
          onDragOver={(e) => { if (dragging) { e.preventDefault(); setDropTarget(""); } }}
          onDrop={(e) => { e.preventDefault(); onDropOn("", e.dataTransfer.getData("text/plain")); }}>
          {shown.length || editing?.kind === "folder" ? (
            <Tree nodes={shown} current={current} folder={folder} open={open} editing={editing} dropTarget={dropTarget} forceOpen={!!query.trim()}
              onToggle={toggleFolder} onSelect={select} onNewDiagram={(d) => newDiagram(d)} onNewFolder={(d) => newFolder(d)}
              onRename={renamePath} onRemove={removeNode} onEditDone={onEditDone}
              onDrag={setDragging} onDropOn={onDropOn} setDropTarget={setDropTarget} />
          ) : (
            <p className="empty">{query ? "Sin resultados." : "Aún no hay diagramas. Empieza a dibujar: se guarda solo."}</p>
          )}
          {dragging && <div className={`root-drop ${dropTarget === "" ? "drop" : ""}`}>Soltar aquí para mover a la raíz</div>}
        </div>
        <footer>
          <div className="crumb" title={current ? "Doble clic para renombrar" : undefined} onDoubleClick={() => current && renamePath(current)}>
            <span className={`dot ${dirty ? "dirty" : current ? "saved" : ""}`} />
            <span className="path">{current ? <>{parentOf(current) && <span className="dir">{parentOf(current)}/</span>}{nameOf(current)}</> : <span className="dir">nuevo en {(newIn.current ?? DRAFTS) || "la raíz"}</span>}</span>
            <button className="icon-btn" title="Guardar ahora (Ctrl/⌘+S)" disabled={!dirty} onClick={() => act(() => save())}>{I.save}</button>
          </div>
          <div className="status">{status || "Autoguardado · arrastra para mover · doble clic para renombrar"}</div>
        </footer>
      </aside>
      {collapsed && <button className="expand" title="Mostrar panel" onClick={() => setCollapsed(false)}>{I.diagram}</button>}
      <main className="canvas">
        <Excalidraw
          excalidrawAPI={setExcalidraw}
          langCode="es-ES"
          initialData={{ appState: { theme: savedTheme, viewBackgroundColor: DEFAULT_BG } }}
          onChange={(_els: unknown, appState: any) => {
            if (appState?.theme && appState.theme !== lastSceneTheme.current) {
              lastSceneTheme.current = appState.theme;
              localStorage.setItem(THEME_KEY, appState.theme);
            }
            if (skipChanges.current) return;
            const isDirty = sceneVersion() !== loadedVersion.current;
            if (isDirty !== dirty) setDirty(isDirty);
            if (isDirty) scheduleAutosave();
          }}
          UIOptions={{ canvasActions: { loadScene: true, saveToActiveFile: false } }}
        />
      </main>
      <AskHost />
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
