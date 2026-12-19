// Colores de Atalaya: la app envía su tema a esta pantalla (va en un iframe de otro origen). Abierta suelta, sigue al equipo.
(() => {
  const VARS = {
    bg: ["bg", "side"], "surface-solid": ["panel"], text: ["text"], muted: ["dim"], accent: ["accent"], "accent-ink": ["accent-ink"], err: ["danger"],
  };
  const COLOR = /^#[0-9a-f]{6}$/i;
  addEventListener("message", (e) => {
    const d = e.data;
    if (e.source !== parent || e.source === window || !d || d.type !== "atalaya:theme" || !["light", "dark"].includes(d.mode)) return;
    const raiz = document.documentElement.style;
    raiz.colorScheme = d.mode;
    for (const [color, destinos] of Object.entries(VARS)) {
      const v = d.colores && d.colores[color];
      if (COLOR.test(v)) for (const x of destinos) raiz.setProperty("--" + x, v);
    }
  });
})();
