// Colores de Atalaya: la app envía su tema a esta pantalla (va en un iframe de otro origen). Abierta suelta, sigue al equipo.
(() => {
  const VARS = {
    text: ["fg", "nx-text"], "text-2": ["nx-text-2"], muted: ["muted", "nx-muted"],
    accent: ["accent", "nx-accent"], "accent-ink": ["accent-fg", "nx-on-accent"], ok: ["nx-ok"], warn: ["warn", "nx-warn"], err: ["err", "nx-err"],
  };
  const COLOR = /^#[0-9a-f]{6}$/i;
  addEventListener("message", (e) => {
    const d = e.data;
    if (e.source !== parent || e.source === window || !d || d.type !== "atalaya:theme" || !["light", "dark"].includes(d.mode)) return;
    // En claro la página es la superficie y los paneles el fondo; en oscuro, al revés: los paneles destacan por ser más claros
    VARS.bg = [d.mode === "dark" ? "bg" : "bg2"];
    VARS["surface-solid"] = [d.mode === "dark" ? "bg2" : "bg", "nx-surface-solid"];
    const raiz = document.documentElement.style;
    raiz.colorScheme = d.mode;
    for (const [color, destinos] of Object.entries(VARS)) {
      const v = d.colores && d.colores[color];
      if (COLOR.test(v)) for (const x of destinos) raiz.setProperty("--" + x, v);
    }
  });
})();
