// Pruebas de la cartera (grupos y proyectos), el registro de eventos y el hook de la pestaña Code.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as cartera from "../cartera.mjs";
import * as conexiones from "../conexiones.mjs";
import * as eventos from "../eventos.mjs";
import { eventoDeHook, ultimaRespuesta } from "../hook.mjs";

const raiz = () => fs.mkdtempSync(path.join(os.tmpdir(), "atalaya-cartera-"));

test("ejemplo: árbol, el grupo solo transmite cliente y conexión, y búsqueda por nombre, alias o sin tildes", () => {
  const root = raiz();
  assert.equal(cartera.crearEjemplo(root).length, 5);
  assert.equal(cartera.crearEjemplo(root).length, 0, "no pisa lo existente");
  const a = cartera.cargar(root);
  assert.deepEqual(a.raiz.sort(), ["alfa", "independiente"]);
  const e = cartera.efectivo(a, "alfa-norte");
  assert.deepEqual([e.cliente, e.origen.cliente, e.trabajo.contenedor, e.contrato], ["ALFA", "alfa", "ALFA", "T&M"]);
  assert.equal(cartera.buscar(a, "Nor").nodo.id, "alfa-norte");
  assert.equal(cartera.buscar(a, "oriente").nodo.id, "alfa-este", "sin tilde encuentra «oriénte»");
  assert.ok(cartera.buscar(a, "r").candidatos.length > 1, "ambiguo → candidatos");
});

const conJira = (root) => conexiones.guardar(root, "jira-equipo", { sistema: "jira", nombre: "Jira del cliente", url: "https://ejemplo.atlassian.net/" });

test("cada proyecto tiene su espacio; el grupo es la suma de sus proyectos", () => {
  const root = raiz();
  cartera.crearEjemplo(root);
  conJira(root);
  cartera.actualizarNodo(root, "alfa-norte", { trabajo: { contenedor: "PRJA", valores: "PRJA-1, PRJA-2" } });
  cartera.actualizarNodo(root, "alfa-sur", { trabajo: { contenedor: "PRJB", por: null, valores: null } });
  const a = cartera.cargar(root);
  const gt = cartera.ambitoTrabajo(a, "alfa-norte");
  assert.deepEqual([gt.contenedor, gt.por, gt.valores], ["PRJA", "epicas", ["PRJA-1", "PRJA-2"]]);
  const sv = cartera.ambitoTrabajo(a, "alfa-sur");
  assert.deepEqual([sv.contenedor, sv.por, sv.descripcion], ["PRJB", "todo", "Todo PRJB (Jira del cliente)"], "sin «por»: todo el espacio");
  const g = cartera.ambitoTrabajo(a, "alfa");
  assert.deepEqual([g.por, g.contenedor, g.conexion], ["proyectos", null, "jira-equipo"]);
  assert.match(g.descripcion, /NORTE/);
  assert.match(g.proyectos.find((p) => p.id === "alfa-este").incompleto, /épicas/);
  assert.match(cartera.ambitoTrabajo(a, "independiente").incompleto, /espacio/);
  // Con dos conexiones, el grupo dice cuál y sus proyectos la heredan
  conexiones.guardar(root, "cliente-ado", { sistema: "azure-devops", nombre: "ADO" });
  cartera.actualizarNodo(root, "alfa", { trabajo: { conexion: "cliente-ado", contenedor: "X", por: "consulta", consulta: "q" }, contrato: "T&M", cliente: "CLIENTE" });
  const n = JSON.parse(fs.readFileSync(path.join(root, "cartera", "programa-alfa", "_nodo.json"), "utf8"));
  assert.deepEqual([n.trabajo, n.contrato, n.estado, n.cliente], [{ conexion: "cliente-ado" }, undefined, undefined, "CLIENTE"], "un grupo no guarda espacio, filtro ni contrato");
  const e = cartera.efectivo(cartera.cargar(root), "alfa-norte");
  assert.deepEqual([e.trabajo.conexion, e.cliente, e.trabajo.contenedor], ["cliente-ado", "CLIENTE", "PRJA"]);
});

test("compatibilidad: el antiguo «jira» se lee como «trabajo» y se reescribe al editar", () => {
  const root = raiz();
  conJira(root);
  const d = path.join(root, "cartera", "gt");
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, "_nodo.json"), JSON.stringify({ id: "gt", tipo: "proyecto", nombre: "GT", jira: { proyecto: "ALFA", epicas: ["ALFA-1"] } }));
  const amb = cartera.ambitoTrabajo(cartera.cargar(root), "gt");
  assert.deepEqual([amb.conexion, amb.contenedor, amb.valores], ["jira-equipo", "ALFA", ["ALFA-1"]]);
  cartera.actualizarNodo(root, "gt", { estado: "activo" });
  const n = JSON.parse(fs.readFileSync(path.join(d, "_nodo.json"), "utf8"));
  assert.deepEqual([n.jira, n.trabajo], [undefined, { contenedor: "ALFA", por: "epicas", valores: ["ALFA-1"] }]);
});

test("editar: null borra, trabajo se combina y los valores inválidos se rechazan", () => {
  const root = raiz();
  cartera.crearEjemplo(root);
  cartera.actualizarNodo(root, "alfa-norte", { contrato: null, estado: "activo", trabajo: { valores: "ALFA-1 ALFA-2" } });
  const leer = () => JSON.parse(fs.readFileSync(path.join(root, "cartera", "programa-alfa", "norte", "_nodo.json"), "utf8"));
  assert.equal(leer().contrato, undefined);
  assert.deepEqual(leer().trabajo, { contenedor: "ALFA", por: "epicas", valores: ["ALFA-1", "ALFA-2"] });
  cartera.actualizarNodo(root, "alfa-norte", { trabajo: null });
  assert.equal(leer().trabajo, undefined);
  assert.throws(() => cartera.actualizarNodo(root, "alfa-norte", { trabajo: { por: "raro" } }), /trabajo\.por/);
  assert.throws(() => cartera.actualizarNodo(root, "alfa-norte", { trabajo: { por: "consulta" } }), /consulta obligatoria/);
  assert.throws(() => cartera.actualizarNodo(root, "alfa-norte", { estado: "raro" }), /estado/);
  assert.throws(() => cartera.actualizarNodo(root, "alfa", { tipo: "proyecto" }), /hijos/);
});

test("crear y mover: ids únicos, solo dentro de grupos, sin ciclos y llevándose las carpetas", () => {
  const root = raiz();
  cartera.crearEjemplo(root);
  const cr = cartera.crearNodo(root, { padre: "alfa", tipo: "proyecto", nombre: "Costa Rica", trabajo: { por: "epicas", valores: "ALFA-70" } });
  assert.equal(cr.id, "alfa-costa-rica");
  assert.equal(cr.ruta, "programa-alfa/costa-rica");
  assert.equal(cartera.crearNodo(root, { padre: "alfa", tipo: "proyecto", nombre: "Costa Rica" }).id, "alfa-costa-rica-2");
  assert.throws(() => cartera.crearNodo(root, { padre: "independiente", tipo: "proyecto", nombre: "X" }), /conviértelo en grupo/);
  assert.throws(() => cartera.crearNodo(root, { tipo: "proyecto", nombre: " " }), /nombre/);
  const lat = cartera.crearNodo(root, { tipo: "grupo", nombre: "LATAM" });
  cartera.moverNodo(root, "alfa", lat.id);
  const a = cartera.cargar(root);
  assert.equal(a.nodos.get("alfa").padre, "latam");
  assert.equal(a.nodos.get("alfa-norte").ruta, "latam/programa-alfa/norte");
  assert.equal(cartera.efectivo(a, "alfa-norte").cliente, "ALFA", "la herencia sigue tras mover");
  assert.throws(() => cartera.moverNodo(root, "latam", "alfa"), /dentro de sí mismo/);
  cartera.moverNodo(root, "alfa", null);
  assert.equal(cartera.cargar(root).nodos.get("alfa").padre, null);
});

test("cargar informa de errores sin romper el resto: JSON malo, id duplicado, hijo de un proyecto", () => {
  const root = raiz();
  cartera.crearEjemplo(root);
  const base = path.join(root, "cartera");
  fs.mkdirSync(path.join(base, "roto")); fs.writeFileSync(path.join(base, "roto", "_nodo.json"), "{no es json");
  // Se recorre por orden alfabético: el duplicado va en «zz-dup» para que sea el segundo en aparecer.
  fs.mkdirSync(path.join(base, "zz-dup")); fs.writeFileSync(path.join(base, "zz-dup", "_nodo.json"), JSON.stringify({ id: "independiente", tipo: "proyecto", nombre: "Otro" }));
  fs.mkdirSync(path.join(base, "independiente", "hijo")); fs.writeFileSync(path.join(base, "independiente", "hijo", "_nodo.json"), JSON.stringify({ id: "hijo", tipo: "proyecto", nombre: "Hijo" }));
  const a = cartera.cargar(root);
  assert.equal(a.nodos.size, 5);
  assert.equal(a.errores.length, 3);
  assert.ok(a.errores.some((e) => /JSON no válido/.test(e)) && a.errores.some((e) => /duplicado/.test(e)) && a.errores.some((e) => /conviértelo en grupo/.test(e)));
});

test("eventos: resumen sin secretos, lectura inversa con filtros y sesiones de la pestaña Code", () => {
  const root = raiz();
  const r = eventos.resumir({ nodo: "ALFA", token: "abc", texto: "x".repeat(400), lista: Array.from({ length: 12 }, (_, i) => i), anidado: { cookie: "c", a: { b: { c: { d: 1 } } } } });
  assert.equal(r.token, "***");
  assert.equal(r.anidado.cookie, "***");
  assert.match(r.texto, /… \(400 car\.\)$/);
  assert.equal(r.lista.length, 11);
  eventos.registrar({ fuente: "pasarela", tipo: "tool", tool: "pm_nodo" }, root);
  for (const e of [
    { hook_event_name: "SessionStart", session_id: "s1", source: "startup" },
    { hook_event_name: "UserPromptSubmit", session_id: "s1", prompt: "¿Cómo va ALFA?" },
    { hook_event_name: "PostToolUse", session_id: "s1", tool_name: "mcp__atalaya__pm_nodo", tool_input: { nodo: "ALFA", password: "p" }, tool_response: { isError: true } },
    { hook_event_name: "Stop", session_id: "s1", last_assistant_message: "Ámbar por SUR" },
  ]) eventos.registrar(eventoDeHook(e), root);
  const todos = eventos.leer(root);
  assert.equal(todos.length, 5);
  assert.equal(todos[0].tipo, "Stop", "del más reciente al más antiguo");
  assert.equal(eventos.leer(root, { fuente: "pasarela" }).length, 1);
  const tool = eventos.leer(root, { sesion: "s1" }).find((e) => e.tipo === "PostToolUse");
  assert.equal(tool.ok, false);
  assert.equal(tool.args.password, "***");
  const [s] = eventos.sesiones(root);
  assert.deepEqual([s.id, s.peticiones, s.herramientas, s.errores, s.primeraPeticion, s.ultimaRespuesta, s.abierta], ["s1", 1, 1, 1, "¿Cómo va ALFA?", "Ámbar por SUR", true]);
  assert.equal(eventoDeHook({ hook_event_name: "Notification" }), null);
  assert.equal(eventoDeHook("x"), null);
});

test("hook Stop: última respuesta del asistente leyendo el final de la transcripción", () => {
  const root = raiz();
  const t = path.join(root, "t.jsonl");
  fs.writeFileSync(t, [
    JSON.stringify({ type: "user", message: { content: [{ type: "text", text: "hola" }] } }),
    JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "primera" }] } }),
    "{roto",
    JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use" }, { type: "text", text: "última" }] } }),
    JSON.stringify({ type: "system" }),
  ].join("\n"));
  assert.equal(ultimaRespuesta(t), "última");
  assert.equal(ultimaRespuesta(path.join(root, "no-existe.jsonl")), null);
});

test("eliminar: va a la papelera (no se borra), un grupo con contenido exige confirmación y se restaura donde estaba", () => {
  const root = raiz();
  cartera.crearEjemplo(root);
  cartera.guardarContexto(root, "alfa-sur");
  const r = cartera.eliminarNodo(root, "alfa-sur");
  assert.equal(r.padreNombre, "PROGRAMA ALFA");
  assert.ok(!cartera.cargar(root).nodos.has("alfa-sur"));
  assert.ok(fs.existsSync(path.join(cartera.papeleraDir(root), r.entrada, "_nodo.json")), "la carpeta sigue en la papelera");
  assert.equal(cartera.leerContexto(root).nodo, null, "si era el nodo abierto para Claude, se suelta");
  assert.equal(cartera.listarPapelera(root)[0].nombre, "SUR");
  const vuelta = cartera.restaurarNodo(root, r.entrada);
  assert.deepEqual([vuelta.id, vuelta.padre, vuelta.aLaRaiz], ["alfa-sur", "alfa", false]);
  assert.equal(cartera.cargar(root).nodos.get("alfa-sur").ruta, "programa-alfa/sur");
  assert.equal(cartera.listarPapelera(root).length, 0);
  assert.throws(() => cartera.eliminarNodo(root, "alfa"), (e) => e.status === 409 && /3 grupo/.test(e.message));
  const g = cartera.eliminarNodo(root, "alfa", { conHijos: true });
  assert.deepEqual(g.contenido.sort(), ["ESTE", "NORTE", "SUR"]);
  assert.deepEqual([...cartera.cargar(root).nodos.keys()], ["independiente"]);
  assert.throws(() => cartera.restaurarNodo(root, "../fuera"), /no válida/);
  assert.throws(() => cartera.restaurarNodo(root, "no-existe"), (e) => e.status === 404);
});

test("restaurar: si su grupo ya no existe va a la raíz; si su id ya está en la cartera, no duplica", () => {
  const root = raiz();
  cartera.crearEjemplo(root);
  const p = cartera.eliminarNodo(root, "alfa-este");
  cartera.eliminarNodo(root, "alfa", { conHijos: true });
  const r = cartera.restaurarNodo(root, p.entrada);
  assert.equal(r.aLaRaiz, true);
  assert.equal(cartera.cargar(root).nodos.get("alfa-este").padre, null);
  const otra = cartera.eliminarNodo(root, "alfa-este");
  cartera.crearNodo(root, { tipo: "proyecto", nombre: "Este", id: "alfa-este" });
  assert.throws(() => cartera.restaurarNodo(root, otra.entrada), (e) => e.status === 409 && /alfa-este/.test(e.message));
});

test("vaciar ejemplo: quita solo lo marcado y conserva un grupo de ejemplo que contenga algo del PM", () => {
  const root = raiz();
  cartera.crearEjemplo(root);
  assert.equal(cartera.arbolPlano(cartera.cargar(root)).ejemplos, 5);
  cartera.crearNodo(root, { padre: "alfa", tipo: "proyecto", nombre: "COSTA RICA" });
  cartera.crearNodo(root, { tipo: "proyecto", nombre: "OTRO CLIENTE" });
  cartera.actualizarNodo(root, "alfa-norte", { trabajo: { valores: "ALFA-1" } });
  const r = cartera.vaciarEjemplo(root);
  assert.deepEqual(r.eliminados.sort(), ["ESTE", "INDEPENDIENTE", "NORTE", "SUR"], "editar un ejemplo no le quita la marca");
  assert.equal(r.conservados.length, 1);
  assert.match(r.conservados[0].motivo, /COSTA RICA/);
  assert.deepEqual([...cartera.cargar(root).nodos.keys()].sort(), ["alfa", "alfa-costa-rica", "otro-cliente"]);
  assert.equal(cartera.arbolPlano(cartera.cargar(root)).ejemplos, 1);
  assert.deepEqual(cartera.vaciarEjemplo(root).eliminados, [], "repetirlo no quita nada más");
});

test("crear el ejemplo no pisa una cartera real con los mismos ids", () => {
  const root = raiz();
  cartera.crearNodo(root, { tipo: "grupo", nombre: "Alfa real", id: "alfa" });
  const creados = cartera.crearEjemplo(root);
  assert.deepEqual(creados, ["independiente"], "se salta ALFA y sus países");
  const a = cartera.cargar(root);
  assert.equal(a.errores.length, 0);
  assert.equal(a.nodos.get("alfa").nombre, "Alfa real");
  assert.ok(!a.nodos.get("alfa").ejemplo);
});
