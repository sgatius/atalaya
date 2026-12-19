// Render SVG mínimo de una escena Excalidraw en Node (sin DOM): formas, flechas, líneas, trazos libres y textos.
// No reproduce el trazo "a mano" de Excalidraw; sirve para incrustar el diagrama en specs. Cuando el diagrama se
// guarda desde el editor web se usa su exportación SVG real (sidecar .svg), que tiene prioridad.

type El = Record<string, any>;

const esc = (s: unknown) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const FONTS: Record<number, string> = {
  1: "Virgil, 'Comic Sans MS', cursive",
  2: "Helvetica, Arial, sans-serif",
  3: "Cascadia, Menlo, monospace",
  5: "Excalifont, 'Comic Sans MS', cursive",
  6: "Nunito, Helvetica, Arial, sans-serif",
  8: "'Comic Shanns', Menlo, monospace",
};

function rotated(e: El, body: string): string {
  if (!e.angle) return body;
  const cx = e.x + (e.width || 0) / 2;
  const cy = e.y + (e.height || 0) / 2;
  return `<g transform="rotate(${(e.angle * 180) / Math.PI} ${cx} ${cy})">${body}</g>`;
}

function style(e: El): string {
  const fill = e.backgroundColor && e.backgroundColor !== "transparent" ? e.backgroundColor : "none";
  const dash = e.strokeStyle === "dashed" ? ` stroke-dasharray="8 6"` : e.strokeStyle === "dotted" ? ` stroke-dasharray="2 5"` : "";
  const op = e.opacity != null && e.opacity !== 100 ? ` opacity="${e.opacity / 100}"` : "";
  return `fill="${esc(fill)}"${fill !== "none" && e.fillStyle && e.fillStyle !== "solid" ? ` fill-opacity="0.45"` : ""} stroke="${esc(e.strokeColor || "#1e1e1e")}" stroke-width="${e.strokeWidth ?? 2}"${dash}${op}`;
}

function arrowhead(x: number, y: number, fromX: number, fromY: number, e: El, kind: string): string {
  const ang = Math.atan2(y - fromY, x - fromX);
  const len = 14 + (e.strokeWidth || 2) * 2;
  const a1 = ang + Math.PI - 0.45;
  const a2 = ang + Math.PI + 0.45;
  const p1 = `${x + len * Math.cos(a1)},${y + len * Math.sin(a1)}`;
  const p2 = `${x + len * Math.cos(a2)},${y + len * Math.sin(a2)}`;
  const s = esc(e.strokeColor || "#1e1e1e");
  if (kind === "triangle") return `<polygon points="${x},${y} ${p1} ${p2}" fill="${s}" stroke="${s}"/>`;
  if (kind === "dot" || kind === "circle") return `<circle cx="${x}" cy="${y}" r="5" fill="${s}"/>`;
  if (kind === "bar") {
    const b1 = `${x + 8 * Math.cos(ang + Math.PI / 2)},${y + 8 * Math.sin(ang + Math.PI / 2)}`;
    const b2 = `${x + 8 * Math.cos(ang - Math.PI / 2)},${y + 8 * Math.sin(ang - Math.PI / 2)}`;
    return `<polyline points="${b1} ${b2}" fill="none" stroke="${s}" stroke-width="${e.strokeWidth ?? 2}"/>`;
  }
  return `<polyline points="${p1} ${x},${y} ${p2}" fill="none" stroke="${s}" stroke-width="${e.strokeWidth ?? 2}" stroke-linecap="round" stroke-linejoin="round"/>`;
}

function renderEl(e: El): string {
  const w = e.width || 0;
  const h = e.height || 0;
  switch (e.type) {
    case "rectangle": {
      const r = e.roundness ? Math.min(w, h) * 0.12 : 0;
      return rotated(e, `<rect x="${e.x}" y="${e.y}" width="${w}" height="${h}" rx="${r}" ${style(e)}/>`);
    }
    case "ellipse":
      return rotated(e, `<ellipse cx="${e.x + w / 2}" cy="${e.y + h / 2}" rx="${w / 2}" ry="${h / 2}" ${style(e)}/>`);
    case "diamond":
      return rotated(e, `<polygon points="${e.x + w / 2},${e.y} ${e.x + w},${e.y + h / 2} ${e.x + w / 2},${e.y + h} ${e.x},${e.y + h / 2}" ${style(e)}/>`);
    case "line":
    case "arrow":
    case "freedraw": {
      const pts: [number, number][] = (e.points || []).map((p: number[]) => [e.x + p[0], e.y + p[1]]);
      if (pts.length < 2) return "";
      const closed = e.type === "line" && e.polygon;
      let out = `<${closed ? "polygon" : "polyline"} points="${pts.map((p) => p.join(",")).join(" ")}" ${style({ ...e, backgroundColor: closed ? e.backgroundColor : "transparent" })} stroke-linecap="round" stroke-linejoin="round"/>`;
      if (e.type === "arrow") {
        const [a, b] = [pts[pts.length - 2], pts[pts.length - 1]];
        const end = e.endArrowhead === undefined ? "arrow" : e.endArrowhead;
        if (end) out += arrowhead(b[0], b[1], a[0], a[1], e, end);
        if (e.startArrowhead) out += arrowhead(pts[0][0], pts[0][1], pts[1][0], pts[1][1], e, e.startArrowhead);
      }
      return rotated(e, out);
    }
    case "text": {
      const size = e.fontSize || 20;
      const lh = size * (e.lineHeight || 1.25);
      const lines = String(e.text ?? "").split("\n");
      const anchor = e.textAlign === "center" ? "middle" : e.textAlign === "right" ? "end" : "start";
      const tx = anchor === "middle" ? e.x + w / 2 : anchor === "end" ? e.x + w : e.x;
      const total = lh * lines.length;
      const top = e.y + (h ? (h - total) / 2 : 0);
      const tspans = lines.map((l, i) => `<tspan x="${tx}" y="${top + lh * i + lh / 2}">${esc(l) || " "}</tspan>`).join("");
      return rotated(e, `<text font-family="${esc(FONTS[e.fontFamily] || FONTS[5])}" font-size="${size}" fill="${esc(e.strokeColor || "#1e1e1e")}" text-anchor="${anchor}" dominant-baseline="central"${e.opacity != null && e.opacity !== 100 ? ` opacity="${e.opacity / 100}"` : ""}>${tspans}</text>`);
    }
    case "frame":
      return `<rect x="${e.x}" y="${e.y}" width="${w}" height="${h}" fill="none" stroke="#bbb" stroke-dasharray="4 4"/>` +
        (e.name ? `<text x="${e.x}" y="${e.y - 6}" font-size="14" fill="#888" font-family="${FONTS[2]}">${esc(e.name)}</text>` : "");
    default:
      return "";
  }
}

function bounds(els: El[]): [number, number, number, number] {
  let [x1, y1, x2, y2] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const e of els) {
    const pts: number[][] = e.points?.length ? e.points.map((p: number[]) => [e.x + p[0], e.y + p[1]]) : [[e.x, e.y], [e.x + (e.width || 0), e.y + (e.height || 0)]];
    for (const [x, y] of pts) {
      x1 = Math.min(x1, x); y1 = Math.min(y1, y); x2 = Math.max(x2, x); y2 = Math.max(y2, y);
    }
  }
  return isFinite(x1) ? [x1, y1, x2, y2] : [0, 0, 100, 100];
}

export function sceneToSvg(scene: { elements?: El[]; appState?: Record<string, any> }, padding = 20): string {
  const els = (scene.elements || []).filter((e) => !e.isDeleted);
  const [x1, y1, x2, y2] = bounds(els);
  const W = Math.ceil(x2 - x1 + padding * 2);
  const H = Math.ceil(y2 - y1 + padding * 2);
  const bg = scene.appState?.viewBackgroundColor || "#ffffff";
  const ordered = [...els.filter((e) => e.type === "frame"), ...els.filter((e) => e.type !== "frame")];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="${x1 - padding} ${y1 - padding} ${W} ${H}">` +
    `<rect x="${x1 - padding}" y="${y1 - padding}" width="${W}" height="${H}" fill="${esc(bg)}"/>` +
    ordered.map(renderEl).join("") + `</svg>`;
}
