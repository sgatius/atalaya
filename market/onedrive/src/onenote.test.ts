import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pagina, recientes, type Arbol } from "./onenote.js";

const GUION = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "scripts", "onenote.ps1");
const XML = `<?xml version="1.0"?>
<one:Page xmlns:one="http://schemas.microsoft.com/office/onenote/2013/onenote" ID="x" name="Seguimiento" lastModifiedTime="2026-12-19T10:00:00.000Z">
  <one:TagDef index="0" name="Tarea pendiente" symbol="3"/><one:TagDef index="1" name="Importante" symbol="13"/>
  <one:Title><one:OE><one:T><![CDATA[Comité <b>de diciembre</b>]]></one:T></one:OE></one:Title>
  <one:Outline><one:OEChildren>
    <one:OE><one:T><![CDATA[Asistentes: Ana &amp; Luis]]></one:T></one:OE>
    <one:OE><one:Tag index="0" completed="false"/><one:T><![CDATA[Enviar el plan @Ana 15/01]]></one:T>
      <one:OEChildren><one:OE><one:List><one:Bullet/></one:List><one:T><![CDATA[con los adjuntos]]></one:T></one:OE></one:OEChildren></one:OE>
    <one:OE><one:Tag index="0" completed="true"/><one:T><![CDATA[Cerrar el alcance]]></one:T></one:OE>
    <one:OE><one:Tag index="1"/><one:T><![CDATA[Fecha límite en marzo]]></one:T></one:OE>
    <one:OE><one:Table><one:Row><one:Cell><one:OEChildren><one:OE><one:T><![CDATA[Fase]]></one:T></one:OE></one:OEChildren></one:Cell><one:Cell><one:OEChildren><one:OE><one:T><![CDATA[Estado]]></one:T></one:OE></one:OEChildren></one:Cell></one:Row>
      <one:Row><one:Cell><one:OEChildren><one:OE><one:T><![CDATA[Diseño]]></one:T></one:OE></one:OEChildren></one:Cell><one:Cell><one:OEChildren><one:OE><one:T><![CDATA[Hecho]]></one:T></one:OE></one:OEChildren></one:Cell></one:Row></one:Table></one:OE>
  </one:OEChildren></one:Outline>
</one:Page>`;

test("convierte una página: título, casillas, listas, etiquetas, tabla y acentos", { skip: process.platform !== "win32" }, (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "onenote-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const f = path.join(dir, "p.xml");
  fs.writeFileSync(f, XML, "utf8");
  const p = JSON.parse(execFileSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", GUION, "-Accion", "convertir", "-Fichero", f], { encoding: "utf8" }));
  assert.equal(p.titulo, "Comité de diciembre");
  assert.equal(p.texto, ["Asistentes: Ana & Luis", "- [ ] Enviar el plan @Ana 15/01", "  - con los adjuntos", "- [x] Cerrar el alcance", "Fecha límite en marzo [Importante]", "| Fase | Estado |", "| --- | --- |", "| Diseño | Hecho |"].join("\n"));
});

test("un identificador raro no llega a PowerShell", async () => {
  await assert.rejects(pagina('x"; Remove-Item C:\\'), /no válido/);
});

test("páginas recientes, con dónde están", () => {
  const a: Arbol = { limitado: [], cuadernos: [{ tipo: "cuaderno", id: "c", nombre: "C", hijos: [{ tipo: "seccion", id: "s", nombre: "S", hijos: [
    { tipo: "pagina", id: "vieja", nombre: "v", modificada: "2026-11-01T00:00:00Z" }, { tipo: "pagina", id: "nueva", nombre: "n", modificada: "2026-12-18T00:00:00Z" }] }] }] };
  assert.deepEqual(recientes(a, 7, Date.parse("2026-12-19T00:00:00Z")).map((x) => [x.id, x.donde]), [["nueva", "C › S"]]);
});
