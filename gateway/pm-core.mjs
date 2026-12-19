// pm-core: herramientas propias de Atalaya (SPEC §6.5): cartera (grupos y proyectos), nodo activo, actividad y la capa
// común de gestión de trabajo (SPEC §14, docs/contrato-gestion.md). Las pm_trabajo_* no saben de Jira ni de ningún
// sistema: resuelven el nodo, eligen el plugin adaptador del sistema de su conexión, traducen los campos con el
// catálogo y llaman a <prefijo><acción> del plugin a través de la pasarela (llamarHerramienta).
import path from "node:path";
import { abrirUrl } from "../tools/abrir-url.mjs";
import * as cartera from "../tools/cartera.mjs";
import * as eventos from "../tools/eventos.mjs";
import * as campos from "../tools/campos.mjs";
import * as memoria from "../tools/memoria.mjs";
import * as cambios from "../tools/cambios.mjs";
import * as cambiosDoc from "../tools/cambios-doc.mjs";
import * as documentos from "../tools/documentos.mjs";
import * as espejo from "../tools/espejo.mjs";
import * as metricas from "../tools/metricas.mjs";
import { miSemana } from "../tools/semana.mjs";
import * as informe from "../tools/informe.mjs";
import * as raid from "../tools/raid.mjs";
import * as actas from "../tools/actas.mjs";
import * as conexiones from "../tools/conexiones.mjs";
import * as gestion from "../tools/gestion.mjs";

// La web la arranca la pasarela en segundo plano y la para al cerrarse (tools/app-auto.mjs).
export { URL_APP_POR_DEFECTO, urlApp, appViva, arrancarApp } from "../tools/app-auto.mjs";
import { diasColor, urlApp, appViva, arrancarApp } from "../tools/app-auto.mjs";
import { HERRAMIENTAS } from "./pm-herramientas.mjs";
import { crearTrabajo } from "./pm-trabajo.mjs";
import { texto, json, error, esperar, Fallo } from "./pm-ayudas.mjs";
export { HERRAMIENTAS };

/** Abre una URL en el navegador predeterminado del PM y lo trae al frente. */
export const abrirNavegador = abrirUrl;

/** Texto JSON de la respuesta de un adaptador (o null si no es JSON). */

/**
 * `llamarHerramienta(nombre, args)` la inyecta la pasarela para llamar a las herramientas del contrato de los plugins;
 * sin ella (pruebas de pm-core sueltas) las pm_trabajo_* explican que necesitan la pasarela.
 * `deps` permite sustituir el arranque, el navegador y la comprobación de la app en las pruebas.
 */
export function crearPmCore({ root, llamarHerramienta = null, deps = {} }) {
  const d = { viva: appViva, arrancar: arrancarApp, abrir: abrirNavegador, esperaMs: 250, intentos: 40, ...deps };
  const nombres = new Set(HERRAMIENTAS.map((h) => h.name));

  /** Plugin que atiende un sistema (con su prefijo), o por qué no se puede usar (aviso). */
  const adaptadorDe = (sistema) => gestion.estadoSistema(root, sistema);
  const { trabajo, conexionesInfo } = crearTrabajo({ root, llamarHerramienta, nodoDe, adaptadorDe });

  function fichaNodo(arbol, id) {
    const e = cartera.efectivo(arbol, id);
    const { hijos, padre, ruta, ...resto } = e;
    const ambito = cartera.ambitoTrabajo(arbol, id);
    const ad = ambito?.sistema ? adaptadorDe(ambito.sistema) : null;
    const cat = ambito?.contenedor ? campos.cargar(root, { conexion: ambito.conexion, contenedor: ambito.contenedor }) : null;
    return {
      ...resto,
      ruta: `cartera/${ruta}`,
      padre: padre ? { id: padre, nombre: arbol.nodos.get(padre)?.nombre } : null,
      hijos: hijos.map((h) => { const a = cartera.ambitoTrabajo(arbol, h); return { id: h, nombre: arbol.nodos.get(h)?.nombre, tipo: arbol.nodos.get(h)?.tipo, ambito: a?.descripcion || a?.incompleto || null }; }),
      ambito,
      ...(ad ? { sistema: { plugin: ad.plugin, nombre: ad.nombre, ...(ad.aviso ? { aviso: ad.aviso } : { listo: true }) } } : {}),
      catalogoCampos: cat ? cat.fichero : null,
      memoria: memoria.listar(root, e).slice(0, 15).map((n) => `${n.fecha} ${n.titulo}`),
      enLaApp: `${urlApp(root)}/#/nodo/${encodeURIComponent(id)}`,
    };
  }

  /** Nodo por id, nombre o alias, o Fallo con los candidatos. */
  function nodoDe(arbol, q) {
    const r = cartera.buscar(arbol, q);
    if (r.nodo) return r.nodo;
    throw new Fallo(r.candidatos?.length
      ? `«${q}» es ambiguo. Candidatos: ${r.candidatos.map((c) => `${c.nombre} (id ${c.id})`).join(", ")}. Pregunta al PM cuál es.`
      : `No hay ningún grupo o proyecto «${q}» en la cartera. Usa pm_cartera para ver los que hay.`);
  }

  /**
   * Dónde trabajar: { conexion, sistema, adaptador, contenedor?, ambito?, nodo? } a partir de nodo, conexion o la única
   * conexión que haya. `exigirAmbito`: el nodo debe tener el ámbito completo (buscar, iteraciones).
   */
  async function llamar(nombre, args = {}) {
    if (!nombres.has(nombre)) return error(`pm-core no tiene la herramienta ${nombre}`);
    try {
      return await llamarInterno(nombre, args);
    } catch (e) {
      if (e instanceof Fallo) return error(e.message);
      throw e;
    }
  }

  async function llamarInterno(nombre, args) {
    const arbol = cartera.cargar(root);
    if (nombre === "pm_cartera") {
      const plano = cartera.arbolPlano(arbol);
      if (!plano.cartera.length) return texto(`La cartera está vacía. El PM puede crear grupos y proyectos en la app Atalaya (${urlApp(root)}).${plano.errores.length ? `\nErrores: ${plano.errores.join(" | ")}` : ""}`);
      const aviso = plano.ejemplos ? ` · ${plano.ejemplos} son de EJEMPLO («ejemplo»: true), creados para practicar: no son proyectos reales del PM; díselo si te pregunta por ellos` : "";
      return json(`Cartera (${arbol.nodos.size} nodos${aviso})`, plano);
    }
    if (nombre === "pm_nodo") {
      const n = nodoDe(arbol, args.nodo);
      return json(`${n.tipo === "grupo" ? "Grupo" : "Proyecto"} ${n.nombre}${n.ejemplo ? " (DE EJEMPLO: no es un proyecto real del PM)" : ""}`, fichaNodo(arbol, n.id));
    }
    if (nombre === "pm_memoria_guardar") {
      const n = nodoDe(arbol, args.nodo);
      try { return json(`Nota guardada en la memoria de ${n.nombre}`, memoria.guardar(root, n, args)); }
      catch (e) { if (e instanceof cartera.CarteraError) throw new Fallo(e.message); throw e; }
    }
    if (nombre === "pm_memoria_leer") {
      const n = nodoDe(arbol, args.nodo);
      const q = campos.norm(args.buscar || "");
      const notas = [n.id, ...cartera.descendientes(arbol, n.id)].flatMap((id) => memoria.listar(root, arbol.nodos.get(id)).map(({ fichero: _f, ...x }) => ({ de: arbol.nodos.get(id).nombre, ...x })))
        .filter((x) => !q || campos.norm(`${x.titulo} ${x.texto}`).includes(q))
        .sort((a, b) => b.fecha.localeCompare(a.fecha)).slice(0, 40);
      return notas.length ? json(`Memoria de ${n.nombre} (${notas.length} notas)`, notas) : texto(`No hay notas${q ? " con ese texto" : ""} en la memoria de ${n.nombre}.`);
    }
    if (nombre === "pm_espejo") {
      const n = nodoDe(arbol, args.nodo);
      const ids = n.tipo === "proyecto" ? [n.id] : cartera.descendientes(arbol, n.id).filter((h) => arbol.nodos.get(h).tipo === "proyecto");
      const q = campos.norm(args.texto || "");
      const proyectos = ids.map((id) => {
        const { estado, elementos } = espejo.leer(root, arbol.nodos.get(id));
        const nombreP = arbol.nodos.get(id).nombre;
        if (!estado?.sincronizado) return { proyecto: nombreP, sinFoto: estado?.error || "Todavía no se ha sincronizado (en la ficha del proyecto: «Sincronizar ahora»)" };
        if (args.clave) return { proyecto: nombreP, elemento: elementos.find((e) => e.clave.toLowerCase() === String(args.clave).toLowerCase()) ?? null };
        const filtrados = elementos.filter((e) => (!args.estado || e.estado === args.estado) && (!q || campos.norm(`${e.clave} ${e.titulo}`).includes(q)));
        return {
          proyecto: nombreP, ambito: estado.ambito, sincronizado: estado.sincronizado, ...(estado.error ? { ultimoError: estado.error } : {}), ...(estado.truncado ? { aviso: "Foto incompleta: hay más elementos" } : {}),
          recuento: espejo.contar(elementos), novedades: estado.novedades.slice(0, 20), total: filtrados.length,
          elementos: filtrados.slice(0, 100).map(({ descripcion: _d, ...e }) => ({ clave: e.clave, tipo: e.tipoNativo, titulo: e.titulo, estado: e.estadoNativo, responsable: e.responsable?.nombre ?? null, padre: e.padre?.clave ?? null })),
        };
      });
      return json(`Espejo de ${n.nombre}`, { proyectos });
    }
    if (nombre === "pm_metricas") {
      const n = nodoDe(arbol, args.nodo);
      const fotos = espejo.fotos(root, arbol, n.id);
      const m = { ...metricas.calcular(fotos, Date.now(), diasColor(root)), evolucion: metricas.evolucion(fotos) };
      return json(`Métricas de ${n.nombre} (épicas y descartadas no cuentan; parada = en curso sin cambios ${m.diasParada} días)`, { ...m, atencion: m.atencion.slice(0, 60).map(({ url: _u, ...x }) => x), totalAtencion: m.atencion.length, epicas: m.epicas.map(({ url: _u, ...x }) => x) });
    }
    if (nombre === "pm_mi_semana") {
      const s = miSemana(root);
      const corto = (xs, n = 40) => xs.slice(0, n).map(({ url: _u, id: _i, ...x }) => x);
      return json("Mi semana (últimos 7 días; di de cuándo son las fotos)", {
        ...s, atencion: corto(s.atencion, 60), bloqueosNuevos: corto(s.bloqueosNuevos), cambiosEstado: corto(s.cambiosEstado), cerradas: corto(s.cerradas), nuevas: corto(s.nuevas),
        totales: { atencion: s.atencion.length, cerradas: s.cerradas.length, nuevas: s.nuevas.length, cambiosEstado: s.cambiosEstado.length },
      });
    }
    if (nombre === "pm_informe" || nombre === "pm_informe_guardar") {
      const n = nodoDe(arbol, args.nodo);
      try {
        if (nombre === "pm_informe_guardar") return texto(`Informe guardado como ${informe.guardar(root, n.id, args.texto).nombre} en la ficha de ${n.nombre}: ${urlApp(root)}/#/nodo/${encodeURIComponent(n.id)}`);
        if (args.nombre) return texto(informe.leer(root, n.id, args.nombre));
        const guardados = informe.listar(root, n.id);
        return texto(`${informe.redactar(root, n.id, { dias: args.dias })}\n---\nInformes guardados de ${n.nombre}: ${guardados.join(", ") || "ninguno"}`);
      } catch (e) {
        if (e instanceof cartera.CarteraError) throw new Fallo(e.message);
        throw e;
      }
    }
    if (nombre === "pm_raid" || nombre === "pm_raid_guardar") {
      try {
        const n = args.nodo ? nodoDe(arbol, args.nodo) : null;
        if (nombre === "pm_raid") {
          const avisos = [];
          const e = raid.listar(root, n?.id, { avisos }).filter((x) => (!args.tipo || x.tipo === args.tipo) && (args.incluirCerrados || x.estado !== "cerrado"));
          const ojo = avisos.map((a) => `\nOJO, falta ${a.proyecto}: ${a.aviso}`).join("");
          return e.length ? json(`Registro de ${n?.nombre ?? "toda la cartera"} (${e.length})${ojo}`, e.slice(0, 80)) : texto(`No hay entradas abiertas en ${n?.nombre ?? "la cartera"}.${ojo}`);
        }
        const { nodo: _n, id, confirmado, estado, ...datos } = args;
        if (id && confirmado !== true) return error("Para cambiar o cerrar una entrada existente, enséñale al PM el cambio y repite con confirmado: true.");
        const r = raid.guardar(root, n.id, { ...datos, ...(id ? (estado ? { estado } : {}) : { estado: confirmado === true ? estado || "abierto" : "propuesto" }) }, { entrada: id, origen: "claude" });
        return json(r.estado === "propuesto" ? `Propuesto en ${n.nombre}: el PM lo acepta o descarta en la app (Riesgos)` : `Guardado en ${n.nombre}`, r);
      } catch (e) {
        if (e instanceof cartera.CarteraError) throw new Fallo(e.message);
        throw e;
      }
    }
    if (nombre === "pm_acta" || nombre === "pm_acta_guardar") {
      try {
        const n = nodoDe(arbol, args.nodo);
        if (nombre === "pm_acta_guardar") {
          const r = actas.guardar(root, n.id, args);
          const acciones = actas.extraer(root, n.id, r.nombre);
          return json(`Acta guardada en ${n.nombre}; ${acciones.length} acción(es) marcadas quedan propuestas`, { acta: r.nombre, propuestas: acciones.map((x) => ({ id: x.id, titulo: x.titulo })) });
        }
        if (args.nombre) {
          const todo = actas.leer(root, n.id, args.nombre);
          const TAM = 40000;
          const partes = Math.max(1, Math.ceil(todo.length / TAM));
          const parte = Math.min(partes, Math.max(1, Number(args.parte) || 1));
          return texto(partes === 1 ? todo : `[Parte ${parte} de ${partes}${parte < partes ? `: lee también la ${parte + 1} antes de sacar conclusiones` : ""}]\n\n${todo.slice((parte - 1) * TAM, parte * TAM)}`);
        }
        const l = actas.listar(root, n.id);
        return l.length ? json(`Actas de ${n.nombre}`, l) : texto(`No hay actas en ${n.nombre}.`);
      } catch (e) {
        if (e instanceof cartera.CarteraError) throw new Fallo(e.message);
        throw e;
      }
    }
    if (nombre === "pm_documentos") {
      if (!args.ruta) {
        const d = documentos.listar(root);
        return d.length ? json(`Documentos (${d.length})`, d.slice(0, 200)) : texto("No hay documentos copiados. El PM puede añadirlos desde la pantalla de OneDrive («Añadir a Atalaya»).");
      }
      const t = documentos.leer(args.ruta, root);
      return t === null ? error(`No puedo leer «${args.ruta}» como texto: usa la lista de pm_documentos; los binarios se leen desde la pestaña Code.`) : texto(t);
    }
    if (nombre === "pm_cambios" || nombre === "pm_cambio_estado") {
      try {
        if (nombre === "pm_cambio_estado" && !["in_progress", "review"].includes(args.estado)) throw new Fallo("Entregar o cancelar un cambio lo decide el PM en la app");
        if (nombre === "pm_cambio_estado") return json("Estado actualizado", cambios.setState(args.id, args.estado, root));
        if (!args.id) return json("Cambios", cambios.listChanges(root).slice(0, 50).map(({ id, title, state, issues }) => ({ id, title, state, issues })));
        const c = cambios.readChange(args.id, root);
        return json(`Cambio ${c.id}`, { ...c, peticion: cambios.leer(c.id, "request.md", root), propuestas: cambios.isDoc(c) ? cambiosDoc.listProposals(c.id, root).map(({ key, status, summary }) => ({ key, status, summary })) : [] });
      } catch (e) {
        throw new Fallo(e.message);
      }
    }
    if (nombre === "pm_contexto") {
      const c = cartera.leerContexto(root);
      if (!c?.nodo || !arbol.nodos.has(c.nodo)) return texto("El PM no tiene ningún grupo o proyecto abierto en la app. Pregúntale a cuál se refiere o usa pm_cartera.");
      return json(`Abierto en la app desde ${c.at}`, fichaNodo(arbol, c.nodo));
    }
    if (nombre === "pm_conexiones") {
      const info = await conexionesInfo(args.comprobar === true);
      if (!info.conexiones.length) return json("No hay conexiones con sistemas de gestión. El PM puede añadirlas en Atalaya → Plugins → Conexiones.", info);
      return json(`Conexiones con sistemas de gestión (${info.conexiones.length})`, info);
    }
    if (nombre.startsWith("pm_trabajo_")) return trabajo(nombre, args, arbol);
    if (nombre === "pm_campos") {
      let conexion = args.conexion || null;
      let contenedor = args.contenedor || null;
      if (args.nodo) {
        const a = cartera.ambitoTrabajo(arbol, nodoDe(arbol, args.nodo).id);
        conexion = conexion || a.conexion;
        contenedor = contenedor || a.contenedor;
      }
      const hay = campos.lista(root);
      if (!contenedor) return error(`Indica el nodo o el contenedor. Catálogos: ${hay.map((c) => `${c.contenedor} (${c.conexion})`).join(", ") || "ninguno"}.`);
      const cat = campos.cargar(root, { conexion, contenedor });
      if (!cat) {
        return error(`No hay catálogo de campos para «${contenedor}»${conexion ? ` en ${conexion}` : ""}${hay.length ? ` (hay: ${hay.map((c) => `${c.contenedor} en ${c.conexion}`).join(", ")})` : ""}. Sin catálogo no inventes ids: pide al PM los valores, o consulta los metadatos del sistema y propón crearlo en ${campos.rutaPara(conexion || "<conexión>", contenedor)}.`);
      }
      const r = campos.resolver(cat, args);
      if (r.tipo === "error") return error(r.error);
      const titulo = {
        catalogo: `Catálogo de campos de ${cat.contenedor} (${cat.sistema}, ${cat.conexion}; actualizado ${cat.actualizado}). pm_trabajo_crear y pm_trabajo_actualizar aceptan los campos por nombre y los traducen solos.`,
        campo: `Opciones de ${r.campo?.nombre} (${r.campo?.id}).`,
        opcion: `${r.campo?.nombre} = ${r.opcion?.valor ?? args.valor}. Campo nativo listo para enviar (en Jira, dentro de customFields):`,
        ambiguo: `Varias opciones de ${r.campo?.nombre} encajan con «${args.valor}»: pregunta al PM cuál es.`,
        busqueda: `«${args.valor}» aparece en estos campos: usa el que corresponda a lo que pide el PM.`,
      }[r.tipo];
      return json(`${titulo}${cat.avisos?.length && r.tipo !== "catalogo" ? `\nAvisos del catálogo: ${cat.avisos.join(" · ")}` : ""}`, r);
    }
    if (nombre === "pm_abrir_app") {
      const url = urlApp(root);
      let destinoUrl = url;
      if (args.nodo) destinoUrl = `${url}/#/nodo/${encodeURIComponent(nodoDe(arbol, args.nodo).id)}`;
      let arrancada = false;
      if (!(await d.viva(url))) {
        d.arrancar(root);
        arrancada = true;
        let lista = false;
        for (let i = 0; i < d.intentos && !lista; i++) { await esperar(d.esperaMs); lista = await d.viva(url); }
        if (!lista) return error(`No se ha podido arrancar la app Atalaya en ${url}. El PM puede abrirla con el acceso «Atalaya» del Escritorio o con: node "${path.join(root, "bin", "pm")}" app --abrir`);
      }
      d.abrir(destinoUrl);
      return texto(`${arrancada ? "He arrancado la app Atalaya (en segundo plano; se para al cerrar Claude Desktop) y la he abierto" : "He abierto la app Atalaya"} en el navegador: ${destinoUrl}`);
    }
    if (nombre === "pm_actividad") {
      const limite = Math.min(100, Math.max(1, Number(args.limite) || 20));
      return json(`Últimos ${limite} eventos`, eventos.leer(root, { limite }));
    }
    return error(`Herramienta no implementada: ${nombre}`);
  }

  return { herramientas: HERRAMIENTAS, llamar };
}
