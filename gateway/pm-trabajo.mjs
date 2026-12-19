// Capa común de trabajo (pm_trabajo_*): de un nodo a su sistema, su ámbito y la herramienta del plugin que lo atiende.
// No sabe de Jira ni de ningún sistema (docs/contrato-gestion.md).
import * as cartera from "../tools/cartera.mjs";
import * as campos from "../tools/campos.mjs";
import * as conexiones from "../tools/conexiones.mjs";
import * as gestion from "../tools/gestion.mjs";
import { urlApp } from "../tools/app-auto.mjs";
import { texto, json, error, jsonDe, quitarVacios, Fallo } from "./pm-ayudas.mjs";

export function crearTrabajo({ root, llamarHerramienta, nodoDe, adaptadorDe }) {
  function destino(arbol, args, { exigirAmbito = false } = {}) {
    let conexion = null;
    let ambito = null;
    let nodo = null;
    if (args.nodo) {
      nodo = nodoDe(arbol, args.nodo);
      ambito = cartera.ambitoTrabajo(arbol, nodo.id);
      if (ambito.incompleto && (exigirAmbito || !ambito.conexion || !ambito.sistema)) {
        throw new Fallo(`«${nodo.nombre}» no tiene completo su ámbito de trabajo: ${ambito.incompleto}. El PM puede completarlo en la app (${urlApp(root)}/#/nodo/${encodeURIComponent(nodo.id)} → Editar).`);
      }
      conexion = conexiones.obtener(root, ambito.conexion);
    } else if (args.conexion) {
      conexion = conexiones.obtener(root, args.conexion);
      if (!conexion) throw new Fallo(`No existe la conexión «${args.conexion}». Conexiones: ${conexiones.lista(root).map((c) => c.id).join(", ") || "ninguna"}.`);
    } else {
      const todas = conexiones.lista(root);
      if (todas.length !== 1) throw new Fallo(todas.length ? `Hay varias conexiones (${todas.map((c) => `${c.id}: ${c.nombre}`).join("; ")}): indica el nodo o la conexión.` : "No hay ninguna conexión con un sistema de gestión. El PM puede añadirla en Atalaya → Plugins → Conexiones.");
      conexion = todas[0];
    }
    const ad = adaptadorDe(conexion.sistema);
    if (ad.aviso) throw new Fallo(ad.aviso);
    return { conexion, sistema: conexion.sistema, adaptador: ad, ambito, nodo, contenedor: args.contenedor || ambito?.contenedor || null };
  }

  /** Llama a <prefijo><acción> del adaptador. */
  async function contrato(dest, accion, args) {
    if (!llamarHerramienta) throw new Fallo("Las herramientas de trabajo solo funcionan a través de la pasarela MCP de Atalaya.");
    return llamarHerramienta(`${dest.adaptador.prefijo}${accion}`, quitarVacios(args));
  }

  /** Respuesta del adaptador con una cabecera de contexto (los errores pasan tal cual, con la cabecera). */
  const conCabecera = (cab, res) => ({ ...res, content: [{ type: "text", text: `${cab}\n\n${res.content.map((c) => c.text || "").join("\n")}` }] });
  const dondeTxt = (dest) => `${dest.conexion.nombre}${dest.contenedor ? ` · ${dest.contenedor}` : ""}`;

  /** Campos por nombre → nativos con el catálogo de la conexión y contenedor. */
  function traducirCampos(dest, entrada) {
    if (!entrada || !Object.keys(entrada).length) return { campos: undefined, nota: "" };
    const cat = dest.contenedor ? campos.cargar(root, { conexion: dest.conexion.id, contenedor: dest.contenedor }) : null;
    const t = campos.traducir(cat, entrada);
    if (t.errores.length) throw new Fallo(`No se ha enviado nada. Campos sin traducir: ${t.errores.join(" · ")}`);
    const nota = [
      t.traducidos.length ? `Campos traducidos con el catálogo: ${t.traducidos.map((x) => `${x.nombre} = ${x.valor}${x.opcion ? ` (${x.opcion})` : ""}`).join(" · ")}` : "",
      t.sinCatalogo.length ? `Sin catálogo, se envían tal cual: ${t.sinCatalogo.join(", ")}${cat ? "" : ` (no hay catálogo de ${dest.contenedor || "este contenedor"}: ${campos.rutaPara(dest.conexion.id, dest.contenedor)})`}` : "",
      cat?.avisos?.length ? `Avisos del catálogo: ${cat.avisos.join(" · ")}` : "",
    ].filter(Boolean).join("\n");
    return { campos: t.campos, nota };
  }

  const SIMULACION = "SIMULACIÓN: no se ha escrito nada. Enséñale al PM lo que se enviaría y, solo si lo confirma en esta conversación, repite la llamada con confirmado: true.";

  async function trabajo(nombre, args, arbol) {
    const accion = nombre.slice("pm_trabajo_".length);
    if (accion === "buscar" || accion === "iteraciones") {
      const buscarEn = async (dest) => {
        const a = dest.ambito;
        if (accion === "iteraciones") return contrato(dest, "iteraciones", { contenedor: a.contenedor, tablero: args.tablero });
        const ambito = quitarVacios({ contenedor: a.contenedor, por: a.por, valores: a.valores, consulta: a.consulta });
        return contrato(dest, "buscar", { ambito, texto: args.texto, estado: args.estado, tipo: args.tipo, max: args.max });
      };
      const nodo = nodoDe(arbol, args.nodo);
      const que = accion === "buscar" ? "Trabajo" : "Iteraciones";
      if (nodo.tipo !== "grupo") {
        const dest = destino(arbol, args, { exigirAmbito: true });
        return conCabecera(`${que} de ${dest.nodo.nombre}: ${dest.ambito.descripcion}${dest.nodo.ejemplo ? " (nodo DE EJEMPLO)" : ""}`, await buscarEn(dest));
      }
      const grupo = cartera.ambitoTrabajo(arbol, nodo.id);
      if (grupo.incompleto) throw new Fallo(`No se puede consultar «${nodo.nombre}»: ${grupo.incompleto}.`);
      const proyectos = [];
      for (const p of grupo.proyectos) {
        if (p.incompleto) { proyectos.push({ proyecto: p.nombre, sinConsultar: p.incompleto }); continue; }
        try {
          const res = await buscarEn(destino(arbol, { ...args, nodo: p.id }, { exigirAmbito: true }));
          const r = jsonDe(res);
          proyectos.push({ proyecto: p.nombre, ambito: p.descripcion, ...(res.isError || !r ? { error: res.content.map((c) => c.text || "").join(" ") } : r) });
        } catch (e) {
          if (!(e instanceof Fallo)) throw e;
          proyectos.push({ proyecto: p.nombre, ambito: p.descripcion, error: e.message });
        }
      }
      return json(`${que} del grupo ${nodo.nombre}, proyecto a proyecto. Di de qué proyecto sale cada cosa y avisa de los que no se han podido consultar.`, { proyectos });
    }
    const dest = destino(arbol, args);
    if (accion === "detalle") return contrato(dest, "detalle", { clave: args.clave, comentarios: args.comentarios ?? true });
    if (accion === "estados") return contrato(dest, "estados", { clave: args.clave });
    const real = args.confirmado === true;
    if (accion === "crear") {
      if (!dest.contenedor) throw new Fallo("Falta el contenedor donde crear (p. ej. el proyecto de Jira): indica un nodo con ámbito o «contenedor».");
      const t = traducirCampos(dest, args.campos);
      const envio = { contenedor: dest.contenedor, tipo: args.tipo, titulo: args.titulo, descripcion: args.descripcion, padre: args.padre, etiquetas: args.etiquetas, prioridad: args.prioridad, responsable: args.responsable, campos: t.campos };
      const res = await contrato(dest, "crear", { ...envio, dryRun: !real });
      return conCabecera([real ? `Creado en ${dondeTxt(dest)}.` : `${SIMULACION}\nDestino: ${dondeTxt(dest)}.`, t.nota].filter(Boolean).join("\n"), res);
    }
    if (accion === "actualizar") {
      const t = traducirCampos(dest, args.campos);
      const res = await contrato(dest, "actualizar", { clave: args.clave, titulo: args.titulo, descripcion: args.descripcion, etiquetas: args.etiquetas, prioridad: args.prioridad, campos: t.campos, dryRun: !real });
      return conCabecera([real ? `${args.clave} actualizado.` : SIMULACION, t.nota].filter(Boolean).join("\n"), res);
    }
    if (accion === "comentar") {
      if (!String(args.texto || "").trim()) throw new Fallo("El comentario está vacío.");
      if (!real) return json(`${SIMULACION}\nDestino: ${args.clave} en ${dest.conexion.nombre}.`, { simulacion: true, envio: { clave: args.clave, texto: args.texto } });
      return contrato(dest, "comentar", { clave: args.clave, texto: args.texto });
    }
    if (accion === "cambiar_estado") {
      if (real) return contrato(dest, "cambiar_estado", { clave: args.clave, transicion: args.transicion });
      // Simulación: se comprueba que la transición existe sin cambiar nada
      const res = await contrato(dest, "estados", { clave: args.clave });
      const e = jsonDe(res);
      if (res.isError || !e) return res;
      const q = campos.norm(args.transicion);
      const t = (e.transiciones || []).find((x) => String(x.id) === String(args.transicion) || campos.norm(x.nombre) === q || campos.norm(x.destino) === q);
      if (!t) throw new Fallo(`${args.clave} (${e.estadoNativo}) no puede pasar por «${args.transicion}». Transiciones posibles: ${(e.transiciones || []).map((x) => `${x.nombre} → ${x.destino}`).join(" · ") || "ninguna"}.`);
      return json(`${SIMULACION}`, { simulacion: true, clave: args.clave, desde: e.estadoNativo, transicion: t });
    }
    throw new Fallo(`Acción de trabajo desconocida: ${accion}`);
  }

  async function conexionesInfo(comprobar) {
    const cats = campos.lista(root);
    const out = [];
    for (const c of conexiones.lista(root)) {
      const ad = adaptadorDe(c.sistema);
      const fila = { ...c, plugin: ad.plugin || null, estado: ad.aviso ? ad.aviso : "listo", catalogos: cats.filter((x) => x.conexion === c.id).map((x) => ({ contenedor: x.contenedor, fichero: x.fichero })) };
      if (comprobar && !ad.aviso && llamarHerramienta) {
        const r = await llamarHerramienta(`${ad.prefijo}sesion`, {});
        const s = jsonDe(r);
        fila.sesion = r.isError || !s ? { valida: false, mensaje: r.content.map((x) => x.text).join(" ").slice(0, 400) } : s;
        const base = (u) => String(u || "").replace(/\/+$/, "").toLowerCase();
        if (s?.url && c.url && base(s.url) !== base(c.url)) fila.aviso = `El plugin apunta a ${s.url} y la conexión a ${c.url}: revisa cuál es la buena.`;
      }
      out.push(fila);
    }
    return { conexiones: out, adaptadores: gestion.adaptadores(root).map(({ plugin, nombre, sistema, estado }) => ({ plugin, nombre, sistema, estado: gestion.ESTADO_PLUGIN[estado] || estado })) };
  }

  return { trabajo, conexionesInfo };
}
