# Atalaya

Copiloto de gestión de proyectos para los PM, sobre **Claude Desktop** con la licencia **Claude Enterprise**,
sin API key. Toma el concepto de Atalaya (plugins MCP, pantallas propias, actividad de la IA), pero el motor es Claude
Desktop y el dominio es la cartera de proyectos, no el código.

- **Usuarios:** lee el [manual](docs/MANUAL.md). Para instalar, doble clic en **`Instalar Atalaya.cmd`**.
- **Diseño y hoja de ruta:** [SPEC.md](SPEC.md).

## Cómo funciona (resumen)

```
Claude Desktop (chat · Cowork · pestaña Code)
  └─ MCP en su configuración (por defecto) o extensión «Atalaya» (.mcpb) ─┐
  └─ pestaña Code: .mcp.json ─────┼─ pasarela MCP (gateway/) ── pm-core (cartera) + plugins activos (market → plugins/)
     + hooks (.claude/) ──────────┼─ registro de eventos (.pm/eventos)
                                  │
App Atalaya (app/, http://127.0.0.1:4810) ── Inicio · Cartera · Riesgos · Memoria · Cambios · Actividad · Plugins · Ayuda
```

| Pieza | Dónde | Qué hace |
|---|---|---|
| Pasarela MCP | `gateway/` | Un único servidor MCP por stdio: `pm-core` más los MCP de los plugins activos. Vigila `plugins/` y avisa con `tools/list_changed`, sin reinicios. Registra cada llamada en `.pm/eventos` |
| pm-core | `gateway/pm-*.mjs` | Además de las de memoria, espejo, métricas, Mi semana, informes, RAID, actas, cambios y documentos: `pm_cartera`, `pm_nodo` (ficha con herencia y ámbito de trabajo), `pm_contexto`, `pm_conexiones`, `pm_trabajo_*` (buscar, detalle, crear, actualizar, comentar, estados, cambiar_estado, iteraciones: comunes a cualquier sistema de gestión), `pm_campos` (nombres → ids nativos), `pm_actividad` y `pm_abrir_app` |
| Capa común de gestión | `docs/contrato-gestion.md`, `tools/gestion.mjs`, `tools/conexiones.mjs`, `config/conexiones.json` | Contrato v1 que implementa el plugin de cada sistema (Jira: `jira_trabajo_*`), conexiones del equipo sin secretos. El núcleo no sabe de Jira (SPEC §14) |
| Catálogos de campos | `config/sistemas/<conexión>/<contenedor>.json`, `tools/campos.mjs`, `.claude/skills/campos-personalizados` | Campos personalizados, opciones e ids por contenedor (ejemplo en `config/ejemplo/`) |
| Seguimiento | `tools/espejo.mjs`, `metricas.mjs`, `semana.mjs`, `informe.mjs`, `raid.mjs`, `actas.mjs`, `memoria.mjs` | Foto local de cada proyecto, cifras, informes, registro RAID, actas y memoria |
| Cartera | `tools/cartera.mjs`, `cartera/**/_nodo.json` | Árbol de grupos y proyectos: herencia, ámbito de trabajo (`trabajo`: conexión, contenedor y qué parte es suya), crear, editar y mover |
| Plugins | `market/`, `tools/plugins*.mjs` | Los 7 plugins de Atalaya (Jira, OneDrive, Notas, Excalidraw, Figma, Jenkins, Playwright) y su ciclo de vida (copiado de Atalaya) |
| Hooks | `.claude/settings.json`, `tools/hook.mjs` | En la pestaña Code, cada evento de sesión va al registro de eventos |
| App | `app/server` (rutas por área en `rutas/`), `app/web` | API local y web en React |
| Conexión con Claude Desktop | `tools/claude-desktop.mjs`, `bin/pm claude` | Forma A (por defecto): registra la pasarela en `claude_desktop_config.json` con copia de seguridad. Ver SPEC §13 y MANUAL §4 |
| Extensión | `extension/` | Manifest MCPB y lanzador mínimo que carga la pasarela de la carpeta configurada. `npm run ext:pack` genera `dist/atalaya.mcpb` |
| Instalador | `Instalar Atalaya.cmd`, `installer/windows/` | Doble clic: Node (winget, solo para el usuario), copia conservando datos, dependencias, plugins, extensión, accesos y apertura |

## Desarrollo

```bash
npm install                      # dependencias (SDK MCP, CLI de MCPB)
npm run web:install && npm run web:build
node bin/pm cartera ejemplo      # cartera de ejemplo (PROGRAMA ALFA + INDEPENDIENTE)
node bin/pm plugin install jira  # instala un plugin del market
node bin/pm app                  # http://127.0.0.1:4810  (npm run web:dev para desarrollar la web con recarga)
npm run ext:pack                 # dist/atalaya.mcpb   (-- --org: paquete para que el admin la publique a toda la organización)
node bin/pm claude estado        # conexión con Claude Desktop por su configuración (registrar | quitar)
npm test                         # pruebas del núcleo y la pasarela
npm run comprobar                # todo: pruebas, tipos y compilación de la web y plugins instalados
```

CLI: `node bin/pm help` (en Windows también `bin\pm.cmd`).

## Estructura

```text
app/server/   API local (Node, sin framework): index.mjs, rutas/ por área y pantallas de plugin (plugin-ui.mjs)
app/web/      React + Vite
gateway/      pasarela MCP (index.mjs) y pm-core (pm-*.mjs)
tools/        cartera, seguimiento, escritura segura (ficheros.mjs), núcleo de plugins, secretos y skills
market/       código fuente de los plugins (de Atalaya)
plugins/      plugins instalados (no se versionan)
cartera/      la cartera del PM (no se versiona)
extension/    extensión de Claude Desktop (MCPB)
installer/    instalador de Windows
docs/         manual, contrato de gestión, plan de revisión y hallazgos
.claude/ .mcp.json CLAUDE.md   configuración de la pestaña Code (nivel 2)
```
