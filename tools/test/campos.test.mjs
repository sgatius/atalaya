// Catálogos de campos por conexión y contenedor (config/sistemas/<conexión>/<contenedor>.json) con un catálogo
// inventado, otros sistemas con otras formas de escribir un valor, el catálogo antiguo de config/jira y pm_campos.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as campos from "../campos.mjs";
import * as conexiones from "../conexiones.mjs";
import * as cartera from "../cartera.mjs";
import { crearPmCore } from "../../gateway/pm-core.mjs";

// Catálogo inventado: el real de cada equipo no va en el repositorio
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "catalogo");
const cat = campos.cargar(RAIZ, { contenedor: "PRJA" });
const texto = (r) => r.content.map((c) => c.text).join("\n");
const raiz = () => fs.mkdtempSync(path.join(os.tmpdir(), "atalaya-campos-"));
const escribir = (root, rel, v) => { const f = path.join(root, ...rel.split("/")); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(v)); };

test("catálogo de PRJA: de la conexión jira-equipo, cinco campos de selección por id y prioridades", () => {
  assert.ok(cat, "existe config/sistemas/jira-equipo/PRJA.json");
  assert.deepEqual([cat.conexion, cat.sistema, cat.contenedor, cat.fichero], ["jira-equipo", "jira", "PRJA", "config/sistemas/jira-equipo/PRJA.json"]);
  assert.ok(campos.lista(RAIZ).some((c) => c.conexion === "jira-equipo" && c.contenedor === "PRJA"));
  assert.equal(campos.cargar(RAIZ, { contenedor: "../x" }), null);
  assert.equal(campos.cargar(RAIZ, { conexion: "otra", contenedor: "PRJA" }), null);
  const r = campos.resolver(cat, {});
  assert.equal(r.tipo, "catalogo");
  assert.deepEqual(r.campos.map((c) => c.id).sort(), ["customfield_10577", "customfield_10718", "customfield_10760", "customfield_10964", "customfield_11021"]);
  assert.ok(r.campos.every((c) => c.escritura === "opcion-id"));
  assert.equal(r.campos.find((c) => c.nombre === "Producto").enTipos.Historia, "obligatorio");
  assert.equal(r.prioridades.porDefecto, "2");
  assert.ok(r.tipos.some((t) => t.nombre === "Historia de Soporte"));
});

test("traduce nombres a ids sin importar tildes ni mayúsculas, por nombre o alias", () => {
  const casos = [
    ["Producto", "ALFA Generales", "customfield_10964", "19635"],
    ["producto", "generales", "customfield_10964", "19635"],
    ["país", "este", "customfield_11021", "19670"],
    ["Pais / Entidad", "Norte", "customfield_11021", "74656"],
    ["aplicación", "portal web", "customfield_10577", "87729"],
    ["Aplicacion", "A0001", "customfield_10577", "87729"],
    ["equipo", "equipo uno", "customfield_10718", "87728"],
    ["Id proyecto", "Norte", "customfield_10760", "25458"],
    ["Id proyecto", "sur", "customfield_10760", "27734"],
    ["Id proyecto", "Honduras", "customfield_10760", "21249"],
    ["customfield_10760", "28028", "customfield_10760", "28028"],
  ];
  for (const [campo, valor, idCampo, idOpcion] of casos) {
    const r = campos.resolver(cat, { campo, valor });
    assert.equal(r.tipo, "opcion", `${campo} / ${valor}: ${JSON.stringify(r)}`);
    assert.deepEqual(r.campos, { [idCampo]: { id: idOpcion } }, `${campo} / ${valor}`);
  }
});

test("valor sin campo, ambiguo, inexistente y no disponible en el tipo", () => {
  const b = campos.resolver(cat, { valor: "Norte" });
  assert.equal(b.tipo, "busqueda");
  assert.deepEqual(b.resultados.filter((x) => x.opcion).map((x) => [x.campo.id, x.opcion.id]).sort(), [["customfield_10760", "25458"], ["customfield_11021", "74656"]]);
  const amb = campos.resolver(cat, { campo: "Producto", valor: "ALFA" });
  assert.equal(amb.tipo, "ambiguo");
  assert.equal(amb.candidatos.length, 6);
  const sv = campos.resolver(cat, { campo: "País", valor: "Sur" });
  assert.equal(sv.tipo, "error", "País / Entidad no tiene Sur");
  assert.match(sv.error, /no es una opción de País \/ Entidad/);
  assert.equal(campos.resolver(cat, { campo: "Color", valor: "rojo" }).tipo, "error");
  assert.equal(campos.resolver(cat, { campo: "Aplicación", valor: "plataforma", tipo: "Épica" }).alCrear, "no está en la pantalla de crear");
  assert.equal(campos.resolver(cat, { campo: "Producto", valor: "salud", tipo: "historia" }).alCrear, "obligatorio");
});

test("traducir un objeto de campos: por nombre, ya nativos, sin catálogo y con errores", () => {
  const t = campos.traducir(cat, { Producto: "generales", "país": "Norte", customfield_10718: { id: "87728" }, labels_extra: "x" });
  assert.deepEqual(t.campos, { customfield_10964: { id: "19635" }, customfield_11021: { id: "74656" }, customfield_10718: { id: "87728" }, labels_extra: "x" });
  assert.deepEqual(t.sinCatalogo, ["labels_extra"]);
  assert.deepEqual(t.errores, []);
  const mal = campos.traducir(cat, { Producto: "ALFA", "País": "Sur" });
  assert.equal(mal.errores.length, 2);
  assert.match(mal.errores[0], /ambiguo/);
  assert.deepEqual(campos.traducir(null, { "System.Tags": "a" }).campos, { "System.Tags": "a" }, "sin catálogo todo va tal cual");
});

test("otros sistemas: escritura por valor u opción-valor; el catálogo antiguo de config/jira sigue sirviendo", () => {
  const root = raiz();
  conexiones.guardar(root, "cliente-ado", { sistema: "azure-devops", nombre: "ADO del cliente" });
  conexiones.guardar(root, "jira-x", { sistema: "jira", nombre: "Jira X" });
  escribir(root, "config/sistemas/cliente-ado/Seguros Digitales.json", { contenedor: "Seguros Digitales", actualizado: "2026-12-06", campos: [
    { id: "Custom.Producto", nombre: "Producto", escritura: "valor", opciones: [{ valor: "Autos" }, { valor: "Hogar", alias: ["casa"] }] },
    { id: "Custom.Referencia", nombre: "Referencia" },
  ] });
  escribir(root, "config/jira/ABC.json", { proyecto: "ABC", campos: [{ id: "customfield_1", nombre: "Canal", escritura: "opcion-valor", opciones: [{ id: "9", valor: "Web" }] }] });
  const ado = campos.cargar(root, { contenedor: "seguros digitales" });
  assert.deepEqual([ado.sistema, ado.conexion], ["azure-devops", "cliente-ado"]);
  assert.deepEqual(campos.traducir(ado, { producto: "casa", Referencia: "R-1" }).campos, { "Custom.Producto": "Hogar", "Custom.Referencia": "R-1" });
  assert.deepEqual(campos.resolver(ado, { campo: "Referencia", valor: "R-2" }).campos, { "Custom.Referencia": "R-2" }, "campo libre: el valor tal cual");
  const viejo = campos.cargar(root, { conexion: "jira-x", contenedor: "abc" });
  assert.equal(viejo.fichero, "config/jira/ABC.json");
  assert.deepEqual(campos.resolver(viejo, { campo: "canal", valor: "web" }).campos, { customfield_1: { value: "Web" } });
  assert.equal(campos.rutaPara("cliente-ado", "Seguros/Vida"), "config/sistemas/cliente-ado/Seguros_Vida.json");
});

test("pm_campos en pm-core: por nodo o por contenedor, con avisos, y sin catálogo no inventa", async () => {
  const pm = crearPmCore({ root: RAIZ });
  const ok = await pm.llamar("pm_campos", { contenedor: "PRJA", campo: "Producto", valor: "ALFA Generales" });
  assert.ok(!ok.isError);
  assert.match(texto(ok), /"customfield_10964": \{\s*"id": "19635"/);
  assert.match(texto(ok), /no tiene opción para Sur/i);
  const sin = await pm.llamar("pm_campos", { contenedor: "OTRO" });
  assert.equal(sin.isError, true);
  assert.match(texto(sin), /No hay catálogo de campos para «OTRO».*PRJA en jira-equipo/);
  const root = raiz();
  fs.cpSync(path.join(RAIZ, "config"), path.join(root, "config"), { recursive: true });
  cartera.crearNodo(root, { tipo: "proyecto", nombre: "Norte", trabajo: { contenedor: "PRJA", por: "epicas", valores: "PRJA-1" } });
  const porNodo = await crearPmCore({ root }).llamar("pm_campos", { nodo: "norte", valor: "Norte" });
  assert.match(texto(porNodo), /aparece en estos campos/);
  const sinTrabajo = await crearPmCore({ root }).llamar("pm_trabajo_buscar", { nodo: "norte" });
  assert.equal(sinTrabajo.isError, true);
  assert.match(texto(sinTrabajo), /No hay ningún plugin instalado para «jira»/);
});
