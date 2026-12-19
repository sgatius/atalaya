# Plantilla mcp-node

Plantilla de plugin MCP (Node/TypeScript) del market de Atalaya. Lo normal es no copiarla a mano: usa
**Plugins → Crear plugin** en el dashboard (agente `core-plugin-author`, skill `core-plugin-authoring`).

A mano:

1. `cp -R market/_template/mcp-node market/<id>` y cambia `id` (= nombre de carpeta), `name`, `description`, `author`,
   `config`, `env` y `tools` en `atalaya-plugin.json`; renombra el agente y la skill (`agents/<id>.md`, `skills/<id>-usage`).
2. Renombra el paquete en `package.json` y las variables `MI_PLUGIN_*` en `src/index.ts`.
3. Escribe `PROMPT.md` (receta para recrear el plugin).
4. `node bin/atalaya plugin validate <id> --strict` y `cd market/<id> && npm install && npm run build`; borra después
   `node_modules/` y `dist/` (no se versionan).
5. Aparece en Plugins → Market como «Del equipo»: instálalo, configúralo y pruébalo.
