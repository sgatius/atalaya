import * as plugins from "../../../tools/plugins.mjs";
import * as catalog from "../../../tools/plugin-catalog.mjs";
import { cerrarAdaptador } from "../../../tools/llamar-adaptador.mjs";

export function rutasPlugins({ ruta, root, ui }) {
  // ---------- plugins (mismo ciclo de vida que Atalaya) ----------
  ruta("GET", "/api/plugins", () => plugins.list(root, { catalog: catalog.catalogForUpdates(root) }));
  ruta("GET", "/api/plugins/market", () => catalog.getCatalog(root));
  ruta("GET", "/api/plugins/market/:id", ({ p }) => catalog.getCatalogDetail(root, p.id));
  ruta("POST", "/api/plugins/install", async ({ body }) => catalog.install(root, { id: String(body.id || "") }));
  ruta("GET", "/api/plugins/:id", ({ p }) => plugins.getPlugin(root, p.id, { withManual: true, catalog: catalog.catalogForUpdates(root) }));
  // La pantalla y el proceso del plugin leen la configuración al arrancar: se paran para que la siguiente vez la lean
  ruta("PUT", "/api/plugins/:id/config", async ({ p, body }) => {
    const r = plugins.setConfig(root, p.id, { values: body.values || {}, secrets: body.secrets || {}, unsetSecrets: body.unsetSecrets || [] });
    ui.stop(p.id);
    await cerrarAdaptador(root, p.id);
    return r;
  });
  ruta("POST", "/api/plugins/:id/enable", ({ p }) => plugins.enable(root, p.id));
  ruta("POST", "/api/plugins/:id/disable", async ({ p }) => { ui.stop(p.id); await cerrarAdaptador(root, p.id); return plugins.disable(root, p.id); });
  ruta("POST", "/api/plugins/:id/test", ({ p }) => plugins.test(root, p.id));
  ruta("POST", "/api/plugins/:id/update", async ({ p }) => { ui.stop(p.id); await cerrarAdaptador(root, p.id); return catalog.update(root, p.id); });
  ruta("DELETE", "/api/plugins/:id", async ({ p }) => { ui.stop(p.id); await cerrarAdaptador(root, p.id); return catalog.remove(root, p.id); });
  ruta("POST", "/api/plugins/:id/ui", async ({ p }) => ui.ensure(p.id));
}
