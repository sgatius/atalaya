// Convierte el fichero de transcripción de una reunión (.vtt o .docx de Teams, .srt, .txt) en texto legible: sin marcas
// de tiempo y con las intervenciones agrupadas por persona. Sin dependencias ni red.
import zlib from "node:zlib";

export const EXTENSIONES = [".vtt", ".srt", ".docx", ".txt", ".md"];
const MAX_DESCOMPRIMIDO = 30 * 1024 * 1024;

export class TranscripcionError extends Error {
  constructor(message) { super(message); this.status = 400; }
}

/** El fichero `nombre` de un zip (el índice central dice dónde está y cuánto ocupa). */
function deZip(buf, nombre) {
  let fin = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { fin = i; break; }
  if (fin < 0) throw new TranscripcionError("El fichero no es un .docx válido");
  const total = buf.readUInt16LE(fin + 10);
  let p = buf.readUInt32LE(fin + 16);
  for (let n = 0; n < total && p + 46 <= buf.length; n++) {
    const metodo = buf.readUInt16LE(p + 10), comprimido = buf.readUInt32LE(p + 20);
    const lNombre = buf.readUInt16LE(p + 28), lExtra = buf.readUInt16LE(p + 30), lComentario = buf.readUInt16LE(p + 32), local = buf.readUInt32LE(p + 42);
    if (buf.toString("utf8", p + 46, p + 46 + lNombre) === nombre) {
      const inicio = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const datos = buf.subarray(inicio, inicio + comprimido);
      return metodo === 0 ? datos : zlib.inflateRawSync(datos, { maxOutputLength: MAX_DESCOMPRIMIDO });
    }
    p += 46 + lNombre + lExtra + lComentario;
  }
  throw new TranscripcionError("El .docx no tiene contenido de documento");
}

const entidades = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, "&");

function textoDocx(buf) {
  const xml = deZip(buf, "word/document.xml").toString("utf8");
  return entidades(xml.replace(/<w:tab\/>/g, "\t").replace(/<w:br\s*\/>/g, "\n").replace(/<\/w:p>/g, "\n").replace(/<[^>]+>/g, ""));
}

const TIEMPO = /^\s*\d{1,2}:\d{1,2}(:\d{1,2})?([.,]\d+)?\s*-->/;
/** «Ana Pérez   0:03» o «Ana Pérez 00:12:05»: cabecera de intervención de las transcripciones en Word. */
const CABECERA = /^\s*([\p{Lu}][\p{L}.'’\- ]{1,60}?)(?:\s{2,}|\t)\s*\d{1,2}:\d{2}(?::\d{2})?\s*$/u;

/** [{ quien, texto }] a partir del texto con marcas de tiempo o cabeceras. */
function intervenciones(texto) {
  const lineas = texto.replace(/\r\n?/g, "\n").split("\n");
  const conTiempos = lineas.some((l) => TIEMPO.test(l));
  const out = [];
  let quien = "";
  const decir = (q, t) => {
    const limpio = entidades(t.replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();
    if (!limpio) return;
    const ultima = out.at(-1);
    if (ultima && ultima.quien === q) ultima.texto += ` ${limpio}`;
    else out.push({ quien: q, texto: limpio });
  };
  for (let i = 0; i < lineas.length; i++) {
    const l = lineas[i];
    if (!l.trim() || TIEMPO.test(l) || /^(WEBVTT|NOTE\b|STYLE\b)/.test(l)) { if (conTiempos && !l.trim()) quien = ""; continue; }
    // El identificador de un bloque (número o código) va justo antes de su marca de tiempo
    if (conTiempos && TIEMPO.test(lineas[i + 1] ?? "")) continue;
    const voz = /<v(?:\.[^ >]*)?\s+([^>]+)>/.exec(l);
    if (voz) { quien = voz[1].trim(); decir(quien, l); continue; }
    const cab = CABECERA.exec(l);
    if (cab) { quien = cab[1].trim(); continue; }
    const dos = /^\s*([\p{Lu}][\p{L}.'’\- ]{1,40}):\s+(.+)$/u.exec(l);
    if (dos && conTiempos) { quien = dos[1].trim(); decir(quien, dos[2]); continue; }
    decir(quien, l);
  }
  return out;
}

/**
 * { texto, intervenciones, participantes }. Un .txt o .md sin marcas de tiempo ni cabeceras se deja tal cual (son notas,
 * no una transcripción).
 */
export function convertir(nombre, buf) {
  const ext = String(nombre).toLowerCase().match(/\.[a-z0-9]+$/)?.[0] ?? "";
  if (!EXTENSIONES.includes(ext)) throw new TranscripcionError(`Formato no admitido: usa ${EXTENSIONES.join(", ")}`);
  const crudo = (ext === ".docx" ? textoDocx(buf) : buf.toString("utf8")).replace(/^﻿/, "");
  const lineas = crudo.split(/\r?\n/);
  const esTranscripcion = [".vtt", ".srt"].includes(ext) || lineas.some((l) => TIEMPO.test(l) || CABECERA.test(l));
  if (!esTranscripcion) {
    if (!crudo.trim()) throw new TranscripcionError("El fichero está vacío");
    return { texto: crudo.replace(/\n{3,}/g, "\n\n").trim(), intervenciones: 0, participantes: [] };
  }
  const xs = intervenciones(crudo);
  if (!xs.length) throw new TranscripcionError("No se ha encontrado texto en la transcripción");
  const participantes = [...new Set(xs.map((x) => x.quien).filter(Boolean))];
  const cuerpo = xs.map((x) => (x.quien ? `**${x.quien}:** ${x.texto}` : x.texto)).join("\n\n");
  return { texto: `${participantes.length ? `Participantes: ${participantes.join(", ")}\n\n` : ""}${cuerpo}`, intervenciones: xs.length, participantes };
}
