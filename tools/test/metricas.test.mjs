import { test } from "node:test";
import assert from "node:assert/strict";
import { calcular } from "../metricas.mjs";

const ahora = Date.parse("2026-12-08T12:00:00Z");
const texto = (r) => r.content.map((c) => c.text).join("\n");
const e = (clave, estado, estadoNativo, extra = {}) => ({ clave, tipo: "historia", titulo: clave, estado, estadoNativo, actualizado: "2026-12-07T00:00:00Z", creado: "2026-01-01T00:00:00Z", etiquetas: [], ...extra });

test("métricas de grupo: avance sin épicas ni descartadas, bloqueadas, paradas, ritmo y épicas", () => {
  const padre = { clave: "E-1", titulo: "Épica", tipo: "epica" };
  const m = calcular([
    { id: "a", nombre: "A", sincronizado: "x", elementos: [
      e("E-1", "en-curso", "En curso", { tipo: "epica" }),
      e("A-1", "hecho", "Finalizada", { padre, resuelto: "2026-12-01T10:00:00Z", estimacion: 3 }),
      e("A-2", "por-hacer", "Blocked", { padre, estimacion: 5, actualizado: "2026-11-01T00:00:00Z" }),
      e("A-3", "en-curso", "En revisión", { actualizado: "2026-11-01T00:00:00Z", creado: "2026-12-02T00:00:00Z" }),
      e("A-4", "cancelado", "Descartado"),
    ] },
    { id: "b", nombre: "B", sincronizado: null, elementos: [] },
  ], ahora);
  const a = m.proyectos[0];
  assert.deepEqual([a.total, a.hechas, a.avance, a.bloqueadas, a.enRevision, a.paradas, a.cerradas28, a.nuevas28, a.puntos, a.puntosHechos, a.avancePuntos], [3, 1, 33, 1, 1, 1, 1, 1, 8, 3, 38]);
  assert.deepEqual([a.bloqueadasLargas, a.paradasLargas], [1, 1]);
  const b = calcular([{ id: "c", nombre: "C", sincronizado: "x", elementos: [e("C-1", "por-hacer", "Blocked"), e("C-2", "en-curso", "En curso", { actualizado: "2026-11-20T00:00:00Z" })] }], ahora).proyectos[0];
  assert.deepEqual([b.bloqueadas, b.bloqueadasLargas, b.paradas, b.paradasLargas], [1, 0, 1, 0], "reciente: cuenta, pero no se marca");
  const estricta = calcular([{ id: "c", nombre: "C", sincronizado: "x", elementos: [e("C-1", "por-hacer", "Blocked"), e("C-2", "en-curso", "En curso", { actualizado: "2026-11-20T00:00:00Z" })] }], ahora, { bloqueada: 1, parada: 14 });
  assert.deepEqual([estricta.total.bloqueadasLargas, estricta.proyectos[0].paradasLargas, estricta.diasColor.bloqueada], [1, 1, 1], "con los días de los ajustes");
  assert.deepEqual(m.sinFoto, ["B"]);
  assert.deepEqual(m.atencion.map((x) => [x.clave, x.motivo, x.dias]), [["A-2", "bloqueada", 37], ["A-3", "parada", 37]]);
  assert.equal(m.ritmo.length, 12);
  assert.deepEqual(m.ritmo.at(-2), { semana: "2026-11-30", creadas: 1, cerradas: 1 });
  assert.deepEqual(m.epicas.map((x) => [x.clave, x.total, x.hechas, x.avance, x.bloqueadas]), [["E-1", 2, 1, 50, 1]]);
});

test("mi semana: novedades de 7 días, avisos y sin contar la cartera de ejemplo", async () => {
  const fs = await import("node:fs"), os = await import("node:os"), path = await import("node:path");
  const cartera = await import("../cartera.mjs");
  const { miSemana } = await import("../semana.mjs");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "atalaya-semana-"));
  cartera.crearEjemplo(root);
  const p = cartera.crearNodo(root, { tipo: "proyecto", nombre: "Real", trabajo: { contenedor: "X" } });
  const d = path.join(cartera.carteraDir(root), p.ruta, "espejo");
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, "elementos.json"), JSON.stringify([
    e("X-1", "hecho", "Finalizada", { resuelto: "2026-12-05T00:00:00Z" }),
    e("X-2", "hecho", "Finalizada", { resuelto: "2026-11-01T00:00:00Z" }),
    e("X-3", "por-hacer", "Blocked", { creado: "2026-12-06T00:00:00Z" }),
  ]));
  fs.writeFileSync(path.join(d, "estado.json"), JSON.stringify({ sincronizado: "2026-12-06T00:00:00Z", error: null, novedades: [
    { cuando: "2026-12-06T00:00:00Z", clave: "X-3", titulo: "t", que: "En curso → Blocked" },
    { cuando: "2026-12-06T00:00:00Z", clave: "X-1", titulo: "t", que: "En curso → Finalizada" },
    { cuando: "2026-11-01T00:00:00Z", clave: "X-2", titulo: "t", que: "En curso → Finalizada" },
  ] }));
  const s = miSemana(root, ahora);
  assert.deepEqual(s.proyectos.map((x) => [x.nombre, x.cerradas, x.nuevas, x.bloqueadas]), [["Real", 1, 1, 1]]);
  assert.deepEqual([s.bloqueosNuevos.map((x) => x.clave), s.cambiosEstado.map((x) => x.clave), s.cerradas.map((x) => x.clave)], [["X-3"], ["X-1"], ["X-1"]]);
  assert.match(s.avisos.find((x) => x.proyecto === "Real").aviso, /sesión|conexión|24 horas|ámbito/i);
});

test("evolución e historial: se guarda por día, compara con hace una semana y el borrado definitivo no deja rastro", async () => {
  const fs = await import("node:fs"), os = await import("node:os"), path = await import("node:path");
  const cartera = await import("../cartera.mjs");
  const espejo = await import("../espejo.mjs");
  const memoria = await import("../memoria.mjs");
  const cambios = await import("../cambios.mjs");
  const borrado = await import("../borrado.mjs");
  const conexiones = await import("../conexiones.mjs");
  const { evolucion } = await import("../metricas.mjs");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "atalaya-hist-"));
  conexiones.guardar(root, "j", { sistema: "jira", nombre: "J" });
  fs.mkdirSync(path.join(root, "plugins", "jira"), { recursive: true });
  fs.writeFileSync(path.join(root, "plugins", "jira", "atalaya-plugin.json"), JSON.stringify({ manifestVersion: 1, id: "jira", name: "Jira", version: "1.0.0", mcp: { command: "node", args: [] }, gestion: { contrato: 1, sistema: "jira" } }));
  fs.writeFileSync(path.join(root, "plugins", "jira", "config.json"), JSON.stringify({ enabled: true, values: {} }));
  const g = cartera.crearNodo(root, { tipo: "grupo", nombre: "G" });
  const p = cartera.crearNodo(root, { padre: g.id, tipo: "proyecto", nombre: "P", trabajo: { contenedor: "X" } });
  const otro = cartera.crearNodo(root, { tipo: "proyecto", nombre: "Otro", trabajo: { contenedor: "Y" } });
  let elementos = [e("XY-1", "por-hacer", "Blocked")];
  const llamar = async (_r, _p, h) => (h.endsWith("sesion") ? { valida: true } : { elementos });
  const en = (iso) => ({ llamar, ahora: () => new Date(iso) });
  assert.equal((await espejo.sincronizar(root, p.id, en("2026-12-01T10:00:00Z"))).error, null);
  elementos = [e("XY-1", "hecho", "Finalizada", { resuelto: "2026-12-07T00:00:00Z" }), e("XY-2", "por-hacer", "Blocked"), e("XY-3", "por-hacer", "Blocked")];
  await espejo.sincronizar(root, p.id, en("2026-12-08T09:00:00Z"));
  await espejo.sincronizar(root, p.id, en("2026-12-08T11:00:00Z"));
  const fotos = espejo.fotos(root, cartera.cargar(root), g.id);
  assert.deepEqual(fotos[0].historico.map((h) => [h.dia, h.bloqueadas, h.hechas]), [["2026-12-01", 1, 0], ["2026-12-08", 2, 1]]);
  const ev = evolucion(fotos, ahora);
  assert.deepEqual(ev.cambioTotal, { hechas: 1, total: 2, bloqueadas: 1, enRevision: 0, paradas: 0, puntosHechos: 0 });
  assert.deepEqual([ev.semanas.at(-1).bloqueadas, ev.semanas.at(-2).bloqueadas, ev.semanas[0].bloqueadas], [2, 1, null]);

  memoria.guardar(root, p, { titulo: "n", texto: "t" });
  const c = cambios.newDocChange({ issues: ["XY-2"], prompt: "algo" }, root);
  const ajeno = cambios.newDocChange({ issues: ["YZ-1"], prompt: "otro" }, root);
  const prev = borrado.previsualizar(root, g.id);
  assert.deepEqual([prev.proyectos, prev.notas, prev.issuesEnEspejo, prev.cambios], [["P"], 1, 3, 1]);
  assert.throws(() => borrado.definitivo(root, g.id), (x) => x.status === 409);
  borrado.definitivo(root, g.id, { conHijos: true });
  assert.deepEqual([...cartera.cargar(root).nodos.keys()], [otro.id]);
  assert.ok(!fs.existsSync(path.join(cartera.carteraDir(root), g.ruta)), "sin carpeta");
  assert.equal(cartera.listarPapelera(root).length, 0, "no pasa por la papelera");
  assert.deepEqual(cambios.listChanges(root).map((x) => x.id), [ajeno.id], "solo se van sus cambios");
  assert.ok(c.id !== ajeno.id);
  const t = cartera.eliminarNodo(root, otro.id);
  borrado.dePapelera(root, t.entrada);
  assert.equal(cartera.listarPapelera(root).length, 0);
  assert.throws(() => borrado.dePapelera(root, "../.."), (x) => x.status === 404);
});

test("informe de grupo: cifras, completado, bloqueos y memoria; se guarda sin pisar y se edita", async () => {
  const fs = await import("node:fs"), os = await import("node:os"), path = await import("node:path");
  const cartera = await import("../cartera.mjs");
  const memoria = await import("../memoria.mjs");
  const informe = await import("../informe.mjs");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "atalaya-informe-"));
  const g = cartera.crearNodo(root, { tipo: "grupo", nombre: "G", cliente: "ACME" });
  const p = cartera.crearNodo(root, { padre: g.id, tipo: "proyecto", nombre: "P" });
  assert.throws(() => informe.redactar(root, g.id, { ahora }), (x) => x.status === 409);
  const d = path.join(cartera.carteraDir(root), p.ruta, "espejo");
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, "estado.json"), JSON.stringify({ sincronizado: "2026-12-08T08:00:00Z", novedades: [] }));
  fs.writeFileSync(path.join(d, "elementos.json"), JSON.stringify([
    e("XY-1", "hecho", "Finalizada", { resuelto: "2026-12-05T00:00:00Z", titulo: "Alta | baja", url: "https://x/XY-1" }),
    e("XY-2", "por-hacer", "Blocked", { actualizado: "2026-11-01T00:00:00Z" }),
  ]));
  memoria.guardar(root, p, { titulo: "Riesgo de fecha", texto: "El cliente no confirma" }, new Date(ahora));
  const t = informe.redactar(root, g.id, { ahora });
  for (const x of [/# Informe de estado · G/, /Cliente: ACME/, /Avance: \*\*50 %\*\*/, /\| P \| 50 % \(1\/2\)/, /\[XY-1\]\(https:\/\/x\/XY-1\) Alta \\\| baja/, /## Bloqueos \(1\)/, /Riesgo de fecha/, /pendiente de valorar/]) assert.match(t, x);
  const a = informe.guardar(root, g.id, t, { ahora });
  const b = informe.guardar(root, g.id, t, { ahora });
  assert.deepEqual([a.nombre, b.nombre], ["2026-12-08-informe.md", "2026-12-08-informe-2.md"]);
  informe.guardar(root, g.id, "# Mío", { nombre: a.nombre });
  assert.equal(informe.leer(root, g.id, a.nombre), "# Mío\n");
  assert.deepEqual(informe.listar(root, g.id), [b.nombre, a.nombre]);
  informe.borrar(root, g.id, b.nombre);
  assert.deepEqual(informe.listar(root, g.id), [a.nombre]);
  assert.throws(() => informe.leer(root, g.id, "../_nodo.json"), (x) => x.status === 400);
});

test("RAID: ids por tipo, vencidas y sin acción, propuestas de Claude, y llega a mi semana y al informe", async () => {
  const fs = await import("node:fs"), os = await import("node:os"), path = await import("node:path");
  const cartera = await import("../cartera.mjs");
  const raid = await import("../raid.mjs");
  const { miSemana } = await import("../semana.mjs");
  const informe = await import("../informe.mjs");
  const { crearPmCore } = await import("../../gateway/pm-core.mjs");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "atalaya-raid-"));
  const g = cartera.crearNodo(root, { tipo: "grupo", nombre: "G" });
  const p = cartera.crearNodo(root, { padre: g.id, tipo: "proyecto", nombre: "P" });
  const opt = { ahora };
  const r = raid.guardar(root, p.id, { tipo: "riesgo", titulo: "Retraso del cliente", probabilidad: 3, impacto: 2 }, opt);
  assert.deepEqual([r.id, r.severidad, r.sinAccion, r.vencida, r.estado], ["R-1", 6, true, false, "abierto"]);
  raid.guardar(root, p.id, { tipo: "incidencia", titulo: "Entorno caído", fechaLimite: "2026-12-01", accion: "Escalar" }, opt);
  raid.guardar(root, g.id, { tipo: "decision", titulo: "Entregar en marzo", descripcion: "Acordado en comité" }, opt);
  assert.deepEqual(raid.listar(root, g.id, opt).map((e) => [e.id, e.de]), [["I-1", "P"], ["R-1", "P"], ["DE-1", "G"]]);
  assert.equal(raid.guardar(root, p.id, { accion: "Reunión semanal" }, { entrada: "R-1", ahora }).titulo, "Retraso del cliente");
  assert.throws(() => raid.guardar(root, p.id, { tipo: "riesgo", titulo: "x", impacto: 5 }), /1 \(bajo\)/);
  assert.throws(() => raid.guardar(root, p.id, { tipo: "raro", titulo: "x" }), /tipo/);

  const pm = crearPmCore({ root });
  const prop = texto(await pm.llamar("pm_raid_guardar", { nodo: "P", tipo: "riesgo", titulo: "Propuesto por la IA" }));
  assert.match(prop, /"estado": "propuesto"/);
  assert.equal((await pm.llamar("pm_raid_guardar", { nodo: "P", id: "R-1", estado: "cerrado" })).isError, true, "sin confirmar no se cierra");
  assert.ok(!(await pm.llamar("pm_raid_guardar", { nodo: "P", id: "R-1", estado: "cerrado", confirmado: true })).isError);
  assert.match(texto(await pm.llamar("pm_raid", { nodo: "G" })), /Entorno caído/);

  const s = miSemana(root, ahora);
  assert.deepEqual([s.riesgos.propuestos, s.riesgos.vencidas.map((x) => x.id)], [1, ["I-1"]]);

  const d = path.join(cartera.carteraDir(root), p.ruta, "espejo");
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, "estado.json"), JSON.stringify({ sincronizado: "2026-12-08T08:00:00Z", novedades: [] }));
  fs.writeFileSync(path.join(d, "elementos.json"), "[]");
  const t = informe.redactar(root, g.id, { ahora });
  assert.match(t, /I-1 Entorno caído[\s\S]*\(vencido\)[\s\S]*Acción: Escalar/);
  assert.match(t, /## Decisiones del periodo[\s\S]*Entregar en marzo/);
  assert.doesNotMatch(t, /Propuesto por la IA/, "lo no aceptado no sale en el informe");
});

test("sesiones por sistema: solo lo que usa la cartera, distingue caducada de sin red y comprueba una vez por plugin", async () => {
  const fs = await import("node:fs"), os = await import("node:os"), path = await import("node:path");
  const cartera = await import("../cartera.mjs");
  const conexiones = await import("../conexiones.mjs");
  const { comprobar } = await import("../autenticacion.mjs");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "atalaya-aut-"));
  conexiones.guardar(root, "a", { sistema: "jira", nombre: "Jira A" });
  conexiones.guardar(root, "sin-uso", { sistema: "gitlab", nombre: "GitLab" });
  conexiones.guardar(root, "ado", { sistema: "azure-devops", nombre: "ADO" });
  fs.mkdirSync(path.join(root, "plugins", "jira"), { recursive: true });
  fs.writeFileSync(path.join(root, "plugins", "jira", "atalaya-plugin.json"), JSON.stringify({ manifestVersion: 1, id: "jira", name: "Jira", version: "1.0.0", mcp: { command: "node", args: [] }, gestion: { contrato: 1, sistema: "jira" } }));
  fs.writeFileSync(path.join(root, "plugins", "jira", "config.json"), JSON.stringify({ enabled: true, values: {} }));
  cartera.crearNodo(root, { tipo: "proyecto", nombre: "Uno", trabajo: { conexion: "a", contenedor: "X" } });
  cartera.crearNodo(root, { tipo: "proyecto", nombre: "Dos", trabajo: { conexion: "a", contenedor: "Y" } });
  cartera.crearNodo(root, { tipo: "proyecto", nombre: "Tres", trabajo: { conexion: "ado", contenedor: "Z" } });
  let veces = 0;
  const con = (r) => comprobar(root, { llamar: async () => { veces++; return r; } });
  let s = await con({ valida: false });
  assert.deepEqual(s.map((x) => [x.conexion, x.estado, x.usadaEn.length]).sort(), [["a", "caducada", 2], ["ado", "sin-plugin", 1]]);
  assert.equal(veces, 1);
  s = await con({ valida: true });
  assert.equal(s.find((x) => x.conexion === "a").estado, "ok");
  s = await con({ valida: false, sinConexion: true, mensaje: "VPN" });
  assert.equal(s.find((x) => x.conexion === "a").estado, "sin-conexion");
  s = await comprobar(root, { llamar: async () => { throw new Error("se cayó"); } });
  assert.equal(s.find((x) => x.conexion === "a").estado, "sin-conexion");
});

test("actas: detecta acciones con responsable y fecha, las propone una sola vez y salen en el informe al aceptarlas", async () => {
  const fs = await import("node:fs"), os = await import("node:os"), path = await import("node:path");
  const cartera = await import("../cartera.mjs");
  const actas = await import("../actas.mjs");
  const raid = await import("../raid.mjs");
  const d = actas.detectar("Notas\n- Acción: enviar plan @Ana 15/01\n- [ ] Revisar entorno (Luis Gómez)\nTODO: cerrar contrato 2027-02-01\nSe habló de la acción comercial\n- [x] ya hecho", "2026-12-08");
  assert.deepEqual(d.map((x) => [x.responsable, x.fechaLimite]), [["Ana", "2027-01-15"], ["Luis Gómez", ""], ["", "2027-02-01"]]);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "atalaya-actas-"));
  const p = cartera.crearNodo(root, { tipo: "proyecto", nombre: "P" });
  const a = actas.guardar(root, p.id, { titulo: "Seguimiento", fecha: "2026-12-08", texto: "Acción: enviar plan @Ana 15/01" });
  assert.equal(actas.guardar(root, p.id, { titulo: "Seguimiento", fecha: "2026-12-08", texto: "otra" }).nombre, "2026-12-08-seguimiento-2.md");
  const n = actas.extraer(root, p.id, a.nombre);
  assert.deepEqual(n.map((x) => [x.id, x.estado, x.responsable, x.acta]), [["A-1", "propuesto", "Ana", a.nombre]]);
  assert.equal(actas.extraer(root, p.id, a.nombre).length, 0, "no duplica");
  assert.equal(raid.guardar(root, p.id, { estado: "abierto" }, { entrada: "A-1" }).sinAccion, false);
  assert.equal(actas.listar(root, p.id).length, 2);
  assert.throws(() => actas.leer(root, p.id, "../_nodo.json"), (x) => x.status === 400);
});

test("transcripciones: .vtt de Teams, .docx y .srt quedan sin tiempos y agrupadas por persona", async () => {
  const zlib = await import("node:zlib");
  const { convertir } = await import("../transcripcion.mjs");
  const vtt = "WEBVTT\n\nabc-1\n00:00:01.000 --> 00:00:03.000\n<v Ana Pérez>Buenos días,</v>\n\nabc-2\n00:00:03.000 --> 00:00:05.000\n<v Ana Pérez>empezamos.</v>\n\n3\n00:00:06.000 --> 00:00:08.000\n<v Luis>Yo reviso el entorno &amp; aviso.</v>\n";
  const r = convertir("reunion.vtt", Buffer.from(vtt));
  assert.deepEqual(r.participantes, ["Ana Pérez", "Luis"]);
  assert.equal(r.texto, "Participantes: Ana Pérez, Luis\n\n**Ana Pérez:** Buenos días, empezamos.\n\n**Luis:** Yo reviso el entorno & aviso.");
  const srt = "1\n00:00:01,000 --> 00:00:02,000\nAna: hola\n\n2\n00:00:03,000 --> 00:00:04,000\ntexto sin nombre\n";
  assert.match(convertir("a.srt", Buffer.from(srt)).texto, /\*\*Ana:\*\* hola\n\ntexto sin nombre/);
  assert.equal(convertir("notas.txt", Buffer.from("Acción: enviar plan\nAsunto: nada")).texto, "Acción: enviar plan\nAsunto: nada", "unas notas no se tocan");

  // .docx mínimo: un zip con word/document.xml comprimido
  const xml = Buffer.from('<w:document><w:body><w:p><w:r><w:t>Ana Pérez   0:03</w:t></w:r></w:p><w:p><w:r><w:t>Cerramos el alcance.</w:t></w:r></w:p></w:body></w:document>');
  const datos = zlib.deflateRawSync(xml), nombre = Buffer.from("word/document.xml");
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(datos.length, 18); local.writeUInt16LE(nombre.length, 26);
  const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(8, 10); central.writeUInt32LE(datos.length, 20); central.writeUInt16LE(nombre.length, 28);
  const fin = Buffer.alloc(22); fin.writeUInt32LE(0x06054b50, 0); fin.writeUInt16LE(1, 10); fin.writeUInt32LE(30 + nombre.length + datos.length, 16);
  const docx = Buffer.concat([local, nombre, datos, central, nombre, fin]);
  assert.match(convertir("t.docx", docx).texto, /\*\*Ana Pérez:\*\* Cerramos el alcance\./);
  assert.throws(() => convertir("t.docx", Buffer.from("no es zip")), /docx/);
  assert.throws(() => convertir("t.exe", Buffer.from("x")), /Formato no admitido/);
});
