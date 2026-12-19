// El icono de Atalaya: una torre de vigía con su luz y dos haces, sobre un cuadrado azul noche con los colores de la
// app. Node puro y sin dependencias (el codificador PNG/ICO viene del generador de iconos de Atalaya).
// Una sola geometría (FORMAS, en un lienzo de 64×64) produce:
//   installer/icon/atalaya.ico       acceso directo de Windows (PNG de 16, 24, 32, 48, 64, 128 y 256)
//   installer/icon/atalaya-256.png   para documentación
//   extension/icon.png               icono de la extensión de Claude Desktop (512, el tamaño recomendado)
//   app/web/public/atalaya.svg       favicon y logo de la barra lateral de la app
// La salida es la misma en cada pasada, byte a byte.
//
//   node installer/icon/generate-icon.mjs
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(AQUI, "..", "..");
const LIENZO = 64;
const RADIO = 14;
const SUPERSAMPLE = 6;
const TAMANOS_ICO = [16, 24, 32, 48, 64, 128, 256];

// ---------- colores ----------
const C = {
  fondo: [["#2a3a66", 0], ["#121a2e", 0.55], ["#1d2848", 1]],
  colina: "#26355a",
  torre: [["#d5defa", 0], ["#8fb0ff", 1]],
  hueco: "#121a2e",
  luz: "#73daca",
};

// ---------- geometría (unidades del lienzo de 64) ----------
const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const arco = (cx, cy, rx, ry, desde, hasta, n = 24) => Array.from({ length: n + 1 }, (_, i) => {
  const a = desde + ((hasta - desde) * i) / n;
  return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)];
});
const LUZ = [32, 12.5];

// Capas de abajo arriba. relleno: color sólido, degradado lineal {de, a, paradas} o haz {desde, largo, alfa}.
const FORMAS = [
  // haces de luz que salen del farol hacia los lados (se desvanecen con la distancia)
  { tipo: "poli", puntos: [LUZ, [3, 3], [3, 22]], relleno: { haz: true, desde: LUZ, largo: 29, alfa: 0.5 } },
  { tipo: "poli", puntos: [LUZ, [61, 3], [61, 22]], relleno: { haz: true, desde: LUZ, largo: 29, alfa: 0.5 } },
  // colina
  { tipo: "poli", puntos: [...arco(32, 66, 40, 15, Math.PI, 2 * Math.PI), [72, 70], [-8, 70]], relleno: C.colina },
  // torre: cuerpo troncocónico, plataforma y almenas
  { tipo: "poli", puntos: [[24.5, 54], [39.5, 54], [36.8, 27], [27.2, 27]], relleno: { de: [32, 18], a: [32, 54], paradas: C.torre } },
  { tipo: "poli", puntos: rect(23.5, 21.5, 40.5, 27.5), relleno: { de: [32, 18], a: [32, 54], paradas: C.torre } },
  { tipo: "poli", puntos: rect(23.5, 18, 27, 21.6), relleno: { de: [32, 18], a: [32, 54], paradas: C.torre } },
  { tipo: "poli", puntos: rect(30.25, 18, 33.75, 21.6), relleno: { de: [32, 18], a: [32, 54], paradas: C.torre } },
  { tipo: "poli", puntos: rect(37, 18, 40.5, 21.6), relleno: { de: [32, 18], a: [32, 54], paradas: C.torre } },
  // ventana y puerta
  { tipo: "poli", puntos: rect(30.8, 33, 33.2, 39), relleno: C.hueco },
  { tipo: "poli", puntos: [[29.4, 54], [34.6, 54], ...arco(32, 47.5, 2.6, 2.6, 0, -Math.PI)], relleno: C.hueco },
  // farol: halo y luz
  { tipo: "circulo", c: LUZ, r: 5.6, relleno: C.luz, alfa: 0.22 },
  { tipo: "circulo", c: LUZ, r: 3.1, relleno: C.luz },
];

// ---------- rasterizado ----------
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const paradas = (ps) => ps.map(([color, at]) => ({ at, rgb: rgb(color) }));
function colorEn(stops, t) {
  t = Math.max(0, Math.min(1, t));
  let i = 1;
  while (i < stops.length - 1 && t > stops[i].at) i++;
  const a = stops[i - 1], b = stops[i];
  const f = b.at === a.at ? 0 : Math.max(0, Math.min(1, (t - a.at) / (b.at - a.at)));
  return [0, 1, 2].map((c) => a.rgb[c] + (b.rgb[c] - a.rgb[c]) * f);
}
const FONDO = paradas(C.fondo);
const compiladas = FORMAS.map((f) => ({ ...f, stops: f.relleno?.paradas ? paradas(f.relleno.paradas) : null, solido: typeof f.relleno === "string" ? rgb(f.relleno) : null, haz: f.relleno?.haz ? rgb(C.luz) : null }));

function dentroPoli(x, y, pts) {
  let dentro = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) dentro = !dentro;
  }
  return dentro;
}
function dentroRedondeado(x, y, size, r) {
  if (x < 0 || y < 0 || x > size || y > size) return false;
  const dx = x < r ? r - x : x > size - r ? x - (size - r) : 0;
  const dy = y < r ? r - y : y > size - r ? y - (size - r) : 0;
  return dx * dx + dy * dy <= r * r;
}

/** Color [r, g, b, a] (a en 0..1) de un punto del lienzo de 64. */
function muestra(u, v) {
  if (!dentroRedondeado(u, v, LIENZO, RADIO)) return null;
  let col = colorEn(FONDO, (u + v) / (2 * LIENZO));
  if (!dentroRedondeado(u, v - 1.2, LIENZO, RADIO)) col = col.map((c) => c + (255 - c) * 0.14); // brillo de arriba
  for (const f of compiladas) {
    const dentro = f.tipo === "circulo" ? (u - f.c[0]) ** 2 + (v - f.c[1]) ** 2 <= f.r * f.r : dentroPoli(u, v, f.puntos);
    if (!dentro) continue;
    let c, a = f.alfa ?? 1;
    if (f.solido) c = f.solido;
    else if (f.stops) {
      const [x0, y0] = f.relleno.de, [x1, y1] = f.relleno.a;
      const dx = x1 - x0, dy = y1 - y0;
      c = colorEn(f.stops, ((u - x0) * dx + (v - y0) * dy) / (dx * dx + dy * dy));
    } else if (f.haz) {
      const d = Math.hypot(u - f.relleno.desde[0], v - f.relleno.desde[1]);
      c = f.haz;
      a = f.relleno.alfa * Math.max(0, 1 - d / f.relleno.largo) ** 1.4;
    }
    col = col.map((x, i) => x + (c[i] - x) * a);
  }
  return col;
}

function render(size) {
  const k = LIENZO / size;
  const px = Buffer.alloc(size * size * 4);
  const n = SUPERSAMPLE * SUPERSAMPLE;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const acc = [0, 0, 0];
      let cubre = 0;
      for (let j = 0; j < SUPERSAMPLE; j++) {
        for (let i = 0; i < SUPERSAMPLE; i++) {
          const c = muestra((x + (i + 0.5) / SUPERSAMPLE) * k, (y + (j + 0.5) / SUPERSAMPLE) * k);
          if (!c) continue;
          for (let q = 0; q < 3; q++) acc[q] += c[q];
          cubre++;
        }
      }
      if (!cubre) continue;
      const o = (y * size + x) * 4;
      for (let q = 0; q < 3; q++) px[o + q] = Math.round(acc[q] / cubre);
      px[o + 3] = Math.round((cubre / n) * 255);
    }
  }
  return px;
}

// ---------- PNG e ICO (como en el generador de Atalaya) ----------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(tipo, datos) {
  const h = Buffer.alloc(8); h.writeUInt32BE(datos.length, 0); h.write(tipo, 4, "ascii");
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([h.subarray(4), datos])), 0);
  return Buffer.concat([h, datos, crc]);
}
function png(size, pixels) {
  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y++) pixels.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}
function ico(imagenes) {
  const dir = Buffer.alloc(6 + 16 * imagenes.length);
  dir.writeUInt16LE(0, 0); dir.writeUInt16LE(1, 2); dir.writeUInt16LE(imagenes.length, 4);
  let off = dir.length;
  imagenes.forEach(({ size, png: p }, i) => {
    const e = 6 + 16 * i;
    dir[e] = size >= 256 ? 0 : size; dir[e + 1] = size >= 256 ? 0 : size;
    dir.writeUInt16LE(1, e + 4); dir.writeUInt16LE(32, e + 6); dir.writeUInt32LE(p.length, e + 8); dir.writeUInt32LE(off, e + 12);
    off += p.length;
  });
  return Buffer.concat([dir, ...imagenes.map((x) => x.png)]);
}

// ---------- SVG con la misma geometría ----------
function svg() {
  const n = (v) => Number(v.toFixed(2));
  const pts = (p) => p.map(([x, y]) => `${n(x)},${n(y)}`).join(" ");
  const grad = (id, de, a, ps) => `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${de[0]}" y1="${de[1]}" x2="${a[0]}" y2="${a[1]}">${ps.map(([c, at]) => `<stop offset="${at}" stop-color="${c}"/>`).join("")}</linearGradient>`;
  const defs = [
    grad("fondo", [0, 0], [64, 64], C.fondo),
    grad("torre", [32, 18], [32, 54], C.torre),
    `<radialGradient id="haz" gradientUnits="userSpaceOnUse" cx="${LUZ[0]}" cy="${LUZ[1]}" r="29"><stop offset="0" stop-color="${C.luz}" stop-opacity="0.5"/><stop offset="1" stop-color="${C.luz}" stop-opacity="0"/></radialGradient>`,
    `<clipPath id="marco"><rect width="64" height="64" rx="${RADIO}"/></clipPath>`,
  ];
  const capas = FORMAS.map((f) => {
    const fill = typeof f.relleno === "string" ? f.relleno : f.relleno?.haz ? "url(#haz)" : "url(#torre)";
    const op = f.alfa !== undefined ? ` fill-opacity="${f.alfa}"` : "";
    return f.tipo === "circulo" ? `<circle cx="${f.c[0]}" cy="${f.c[1]}" r="${f.r}" fill="${fill}"${op}/>` : `<polygon points="${pts(f.puntos)}" fill="${fill}"${op}/>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs>${defs.join("")}</defs><g clip-path="url(#marco)"><rect width="64" height="64" fill="url(#fondo)"/>${capas.join("")}</g></svg>\n`;
}

const imagenes = TAMANOS_ICO.map((size) => ({ size, png: png(size, render(size)) }));
fs.writeFileSync(path.join(AQUI, "atalaya.ico"), ico(imagenes));
fs.writeFileSync(path.join(AQUI, "atalaya-256.png"), imagenes.find((x) => x.size === 256).png);
fs.writeFileSync(path.join(RAIZ, "extension", "icon.png"), png(512, render(512)));
fs.mkdirSync(path.join(RAIZ, "app", "web", "public"), { recursive: true });
fs.writeFileSync(path.join(RAIZ, "app", "web", "public", "atalaya.svg"), svg());
console.log("Icono de Atalaya generado: installer/icon/atalaya.ico, atalaya-256.png, extension/icon.png (512) y app/web/public/atalaya.svg");
