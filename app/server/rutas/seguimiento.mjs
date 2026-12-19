import { diasColor } from "../../../tools/app-auto.mjs";
import fs from "node:fs";
import path from "node:path";
import * as cartera from "../../../tools/cartera.mjs";
import * as memoria from "../../../tools/memoria.mjs";
import * as espejo from "../../../tools/espejo.mjs";
import * as metricas from "../../../tools/metricas.mjs";
import { miSemana } from "../../../tools/semana.mjs";
import * as informe from "../../../tools/informe.mjs";
import * as raid from "../../../tools/raid.mjs";
import * as actas from "../../../tools/actas.mjs";
import * as transcripcion from "../../../tools/transcripcion.mjs";
import * as autenticacion from "../../../tools/autenticacion.mjs";
import { HttpError } from "../errores.mjs";

export function rutasSeguimiento({ ruta, root, memo }) {
  // ---------- espejo de solo lectura por proyecto ----------
  const nodoDe = (arbol, id) => { const n = arbol.nodos.get(id); if (!n) throw new HttpError(404, `No existe el nodo ${id}`); return n; };
  ruta("PUT", "/api/espejo", ({ body }) => espejo.guardarAjustes(root, body));
  ruta("GET", "/api/nodo/:id/espejo", ({ p }) => {
    const arbol = cartera.cargar(root);
    const n = nodoDe(arbol, p.id);
    if (n.tipo === "proyecto") {
      const foto = espejo.leer(root, n);
      // Las descripciones son lo que más pesa: se piden al desplegar cada issue
      return { ajustes: espejo.ajustes(root), intervalos: espejo.INTERVALOS, estado: foto.estado, elementos: foto.elementos.map(({ descripcion, ...x }) => ({ ...x, conDescripcion: !!descripcion })) };
    }
    const proyectos = cartera.descendientes(arbol, n.id).map((h) => arbol.nodos.get(h)).filter((h) => h.tipo === "proyecto").map((h) => {
      const m = espejo.leer(root, h);
      return { id: h.id, nombre: h.nombre, estado: m.estado, cuenta: espejo.contar(m.elementos) };
    });
    return { ajustes: espejo.ajustes(root), intervalos: espejo.INTERVALOS, proyectos };
  });
  ruta("GET", "/api/nodo/:id/metricas", ({ p }) => {
    const arbol = cartera.cargar(root);
    nodoDe(arbol, p.id);
    return memo(`metricas:${p.id}`, () => {
      const fotos = espejo.fotos(root, arbol, p.id);
      return { ...metricas.recortar(metricas.calcular(fotos, Date.now(), diasColor(root))), evolucion: metricas.evolucion(fotos) };
    });
  });
  ruta("GET", "/api/nodo/:id/espejo/:clave", ({ p }) => {
    const x = espejo.leer(root, nodoDe(cartera.cargar(root), p.id)).elementos.find((el) => el.clave === p.clave);
    if (!x) throw new HttpError(404, `${p.clave} no está en la foto`);
    return { descripcion: x.descripcion ?? "" };
  });
  ruta("POST", "/api/nodo/:id/espejo", ({ p }) => espejo.sincronizar(root, p.id, { completa: true }));

  // ---------- memoria de toda la cartera ----------
  ruta("GET", "/api/nodo/:id/informes", ({ p }) => ({ informes: informe.listar(root, p.id), periodos: informe.PERIODOS }));
  ruta("POST", "/api/nodo/:id/informes", ({ p, body }) => informe.guardar(root, p.id, informe.redactar(root, p.id, { dias: body.dias })));
  ruta("GET", "/api/nodo/:id/informes/:nombre", ({ p }) => ({ nombre: p.nombre, texto: informe.leer(root, p.id, p.nombre) }));
  ruta("PUT", "/api/nodo/:id/informes/:nombre", ({ p, body }) => informe.guardar(root, p.id, body.texto, { nombre: p.nombre }));
  ruta("DELETE", "/api/nodo/:id/informes/:nombre", ({ p }) => informe.borrar(root, p.id, p.nombre));
  // Una comprobación por minuto como mucho, haya las pestañas que haya
  let sesionCache = null;
  ruta("GET", "/api/autenticacion", async ({ q }) => {
    if (q.get("ya") === "1" || !sesionCache || Date.now() - sesionCache.cuando > 60000) sesionCache = { cuando: Date.now(), sistemas: autenticacion.comprobar(root) };
    return { sistemas: await sesionCache.sistemas.catch((e) => { sesionCache = null; throw e; }) };
  });
  // Tras iniciar sesión: ponerse al día si la sincronización automática está activada
  ruta("POST", "/api/autenticacion/al-dia", async () => {
    if (!espejo.ajustes(root).activo) return { sincronizados: 0, errores: [] };
    const arbol = cartera.cargar(root);
    const ids = [...arbol.nodos.values()].filter((n) => n.tipo === "proyecto" && !n.ejemplo && !cartera.ambitoTrabajo(arbol, n.id).incompleto).map((n) => n.id);
    // Se espera a que terminen: así la pantalla se refresca con las fotos ya puestas al día
    const errores = [];
    let sincronizados = 0;
    for (const id of ids) {
      const r = await espejo.sincronizar(root, id).catch((e) => ({ error: e.message }));
      if (r.error) errores.push(`${arbol.nodos.get(id).nombre}: ${r.error}`); else sincronizados++;
    }
    return { sincronizados, errores };
  });
  ruta("POST", "/api/transcripcion", ({ body }) => transcripcion.convertir(body.nombre, Buffer.from(String(body.base64 || ""), "base64")));
  ruta("GET", "/api/nodo/:id/actas", ({ p }) => ({ actas: actas.listar(root, p.id) }));
  ruta("POST", "/api/nodo/:id/actas", ({ p, body }) => { const r = actas.guardar(root, p.id, body); return { ...r, acciones: actas.extraer(root, p.id, r.nombre).length }; });
  ruta("GET", "/api/nodo/:id/actas/:nombre", ({ p }) => ({ nombre: p.nombre, texto: actas.leer(root, p.id, p.nombre) }));
  ruta("DELETE", "/api/nodo/:id/actas/:nombre", ({ p }) => actas.borrar(root, p.id, p.nombre));
  ruta("GET", "/api/raid", ({ q }) => { const avisos = []; return { entradas: raid.listar(root, q.get("nodo") || undefined, { avisos }), avisos }; });
  ruta("POST", "/api/nodo/:id/raid", ({ p, body }) => raid.guardar(root, p.id, body));
  ruta("PUT", "/api/nodo/:id/raid/:entrada", ({ p, body }) => raid.guardar(root, p.id, body, { entrada: p.entrada }));
  ruta("DELETE", "/api/nodo/:id/raid/:entrada", ({ p }) => raid.borrar(root, p.id, p.entrada));
  ruta("GET", "/api/semana", () => memo("semana", () => {
    const s = miSemana(root);
    // Se envía lo que la pantalla enseña, con los totales
    const de = (motivo) => s.atencion.filter((x) => x.motivo === motivo);
    const totales = { bloqueadas: de("bloqueada").length, atencion: s.atencion.length, bloqueosNuevos: s.bloqueosNuevos.length, cambiosEstado: s.cambiosEstado.length, cerradas: s.cerradas.length, nuevas: s.nuevas.length };
    return { ...s, totales, atencion: [...de("bloqueada").slice(0, 100), ...de("parada").slice(0, 100)], bloqueosNuevos: s.bloqueosNuevos.slice(0, 30), cambiosEstado: s.cambiosEstado.slice(0, 30), cerradas: s.cerradas.slice(0, 30), nuevas: s.nuevas.slice(0, 30) };
  }));
  ruta("GET", "/api/memoria", () => {
    const arbol = cartera.cargar(root);
    const fila = (id, nivel) => { const n = arbol.nodos.get(id); return [{ id, nombre: n.nombre, tipo: n.tipo, nivel, notas: memoria.listar(root, n) }, ...n.hijos.flatMap((h) => fila(h, nivel + 1))]; };
    return { nodos: arbol.raiz.flatMap((id) => fila(id, 0)) };
  });

  ruta("GET", "/api/ayuda/manual", () => {
    try { return { manual: fs.readFileSync(path.join(root, "docs", "MANUAL.md"), "utf8") }; } catch { throw new HttpError(404, "No se encuentra docs/MANUAL.md"); }
  });
}
