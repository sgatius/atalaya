# plugins/: plugins MCP instalados

Cada subcarpeta es un plugin instalado desde el market (`market/<id>`). **Nada de esta carpeta se versiona**, salvo
este README.

```
plugins/
  <id>/
    atalaya-plugin.json   # manifest (contrato plugin-manifest v1 de Atalaya)
    dist/ …            # código compilado por el `build` del manifest
    config.json        # { enabled, values }: solo valores NO sensibles
  .staging/            # instalaciones y actualizaciones en curso (se limpia sola)
```

## Ciclo de vida

| Paso | CLI | App |
|---|---|---|
| Ver el market | `node bin/pm plugin market` | Plugins → Market |
| Instalar | `node bin/pm plugin install <id>` | Market → Instalar |
| Instalar o actualizar varios | `node bin/pm plugin ensure <id> …` (lo usa el instalador) | — |
| Configurar | `node bin/pm plugin config <id> --set CLAVE=valor --secret CLAVE` (el secreto se lee de stdin) | Configurar |
| Probar | `node bin/pm plugin test <id>` | Configurar → Probar conexión |
| Activar o desactivar | `node bin/pm plugin enable\|disable <id>` | Activar / Desactivar |
| Actualizar | `node bin/pm plugin update <id>` | Actualizar |
| Desinstalar | `node bin/pm plugin remove <id> [--purge-secrets]` | Papelera (con el plugin desactivado) |

Estados: `unconfigured` (faltan campos obligatorios) → `inactive` → `active`. Pasa a `error` si falta el código
compilado o el manifest no es válido.

## Cómo llegan a Claude

La **pasarela MCP** (`gateway/`) arranca, como procesos hijos, los MCP de los plugins **activos**:
- cada uno recibe un entorno mínimo más **solo** sus propias claves (`childEnv`);
- la pasarela reexpone sus herramientas en un único servidor MCP, el que carga la extensión de Claude Desktop o el
  `.mcp.json` de la pestaña Code;
- vigila esta carpeta: al activar, desactivar o reconfigurar un plugin, arranca o para su proceso y avisa a Claude con
  `tools/list_changed`, **sin reinicios**.

Las skills de los plugins activos se copian a `.claude/skills/plugin-<id>-<skill>/` para la pestaña Code. Los agentes
de plugin (`agents/*.md`) se validan y se listan, pero no se instalan.

## Secretos

Todos están en **`<carpeta de Atalaya>/.env`** (ignorado por git), con clave `PLUGIN_<ID>_<CLAVE>`. Solo
`tools/secrets.mjs` lee y escribe ese fichero. Ni la API de la app ni la CLI devuelven sus valores.
