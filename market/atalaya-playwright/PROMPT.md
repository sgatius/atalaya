# Playwright (Atalaya) (atalaya-playwright)

## Objetivo
Tener el MCP de Playwright como plugin de Atalaya (en vez de configurado a mano en opencode) para que los agentes puedan
abrir el frontal a testear **en una pestaña nueva del navegador en curso del usuario**, reutilizando sus credenciales,
cookies y sesiones (SSO), y automatizar pruebas/inspección.

## Sistema y API
- Servidor oficial Microsoft **Playwright MCP**: npm `@playwright/mcp` **0.0.84** (fijado), CLI `cli.js`.
  Docs: https://github.com/microsoft/playwright-mcp
- El plugin es un *lanzador*: `dist/index.js` traduce la configuración de Atalaya a argumentos del CLI y lo ejecuta como
  proceso hijo con `stdio: "inherit"` (el hijo habla MCP directamente por stdin/stdout; el padre solo reenvía señales y
  el código de salida).
- Flags usados: `--extension` (+ `--browser chrome|msedge`, `--profile-dir-name`), `--cdp-endpoint`, `--browser`,
  `--headless`, `--user-data-dir` / `--isolated`, `--caps`, `--output-dir`, `--allowed-origins`.
- Variable del hijo: `PLAYWRIGHT_MCP_EXTENSION_TOKEN` (desde el secreto `EXTENSION_TOKEN`).

## Autenticación
No hay credenciales del plugin: la autenticación en las aplicaciones es la del propio navegador del usuario.
- `EXTENSION_TOKEN` (secreto, opcional): token que muestra la extensión Playwright MCP Bridge para no tener que aprobar
  cada conexión. Se guarda en `.env` como `PLUGIN_PLAYWRIGHT_ATALAYA_EXTENSION_TOKEN`.

## Configuración
| key | tipo | def. | env del MCP | uso |
|---|---|---|---|---|
| MODE | select launch/extension/cdp (req.) | launch | PLAYWRIGHT_ATALAYA_MODE | cómo se conecta |
| BROWSER | select chrome/msedge/firefox/webkit | chrome | PLAYWRIGHT_ATALAYA_BROWSER | navegador (extension: solo chrome/msedge) |
| EXTENSION_TOKEN | string **secret** | — | PLAYWRIGHT_ATALAYA_EXTENSION_TOKEN | token de la extensión |
| PROFILE_DIR_NAME | string | — | PLAYWRIGHT_ATALAYA_PROFILE_DIR_NAME | perfil (extension) |
| CDP_ENDPOINT | url | — | PLAYWRIGHT_ATALAYA_CDP_ENDPOINT | obligatorio en modo cdp |
| HEADLESS | boolean | false | PLAYWRIGHT_ATALAYA_HEADLESS | launch |
| USER_DATA_DIR | string | ~/.atalaya/atalaya-playwright-profile | PLAYWRIGHT_ATALAYA_USER_DATA_DIR | launch; perfil persistente |
| ISOLATED | boolean | false | PLAYWRIGHT_ATALAYA_ISOLATED | launch; `--isolated` (perfil en memoria) |
| CAPS | string | — | PLAYWRIGHT_ATALAYA_CAPS | vision,pdf,devtools |
| OUTPUT_DIR | string | — | PLAYWRIGHT_ATALAYA_OUTPUT_DIR | capturas/ficheros |
| ALLOWED_ORIGINS | string | — | PLAYWRIGHT_ATALAYA_ALLOWED_ORIGINS | lista `;` |

`--test-connection`: valida modo y presencia de `@playwright/mcp`; en `cdp` hace `GET <endpoint>/json/version`;
en `extension`/`launch` informa de lo que hará (no abre el navegador). Sale 0/1 con una línea.

## Tools
Son las de `@playwright/mcp` 0.0.84 con sus nombres originales (`browser_*`), listadas en el manifest:
- Lectura (no modifican): `browser_snapshot`, `browser_find`, `browser_take_screenshot`, `browser_console_messages`,
  `browser_network_requests`, `browser_network_request`, `browser_wait_for`.
- Navegación/pestañas: `browser_tabs` (list/new/close/select), `browser_navigate`, `browser_navigate_back`,
  `browser_resize`, `browser_emulate_media`, `browser_close`.
- Interacción (pueden modificar la aplicación): `browser_click`, `browser_type`, `browser_fill_form`,
  `browser_select_option`, `browser_press_key`, `browser_hover`, `browser_drag`, `browser_drop`,
  `browser_file_upload`, `browser_handle_dialog`, `browser_evaluate`, `browser_run_code_unsafe` (RCE-equivalente).
Entradas/salidas: las del upstream (snapshot con `ref` de elementos; acciones por `ref`).

## Pantalla
No.

## Agente y skill
- `agents/atalaya-playwright.md`: abre siempre pestaña nueva, no toca pestañas del usuario, confirma acciones con efecto
  y `browser_run_code_unsafe`, deja evidencias en `changes/<id>/atalaya-playwright/`, no copia cookies/tokens.
- `skills/atalaya-playwright-usage`: modos, receta «probar un frontal», tabla de tools, artefactos.

## Decisiones
- **Lanzar el CLI oficial como hijo** en vez de reimplementar tools: se obtienen todos los modos (extension, CDP,
  launch) y las tools exactas del upstream. Descartado usar `createConnection` programático (no soporta `--extension`).
- **Nombres `browser_*` sin prefijo `<id>_`**: se mantienen los del upstream para compatibilidad con prompts/skills
  existentes; opencode los prefija con el nombre del servidor MCP, así que no chocan con el MCP Playwright global.
- **Modo por defecto `launch` con perfil persistente** (desde 0.1.2, decisión del usuario): funciona sin instalar nada,
  como el MCP de opencode. La ficha recomienda explícitamente instalar la extensión y usar `extension` (pestaña nueva
  en el navegador en curso con cookies/sesiones del usuario). `cdp` como alternativa sin extensión. Antes (0.1.0–0.1.1)
  el defecto era `extension`.
- Versión de `@playwright/mcp` fijada; al subirla, regenerar la lista de tools con `tools/list` y subir `version`.

- **Por qué la extensión** (documentado para el usuario en README): el MCP de opencode sin flags abre un Chrome propio
  con perfil persistente en la caché de Playwright, no el navegador del usuario. Para usar el navegador en curso hace
  falta un puente: extensión Playwright MCP Bridge (`extension`) o depuración remota (`cdp`). `launch` no requiere
  nada pero usa perfil aislado salvo `USER_DATA_DIR`.

## Pruebas
- `node bin/atalaya plugin validate atalaya-playwright --strict`.
- `npm install --ignore-scripts` + `npm run build`.
- stdio con `PLAYWRIGHT_ATALAYA_MODE=launch`: `initialize` (serverInfo Playwright) + `tools/list` = 25 tools del manifest.
- `--test-connection` en modo extension (OK) y cdp sin endpoint (ERROR esperado).

## Historial
- 0.1.0 — Creación (CHG-20261106-plugin-atalaya-playwright): wrapper de `@playwright/mcp` 0.0.84 con modos
  extension/cdp/launch, agente y skill de uso.
- 0.1.1 — Documentación: por qué hace falta la extensión, diferencia con el MCP de opencode y tabla de modos
  (README, ayuda de MODE y descripción).
- 0.1.2 — Modo por defecto `launch` con perfil persistente (`~/.atalaya/atalaya-playwright-profile`), nuevo `ISOLATED`;
  la ficha recomienda instalar la extensión Playwright MCP Bridge (`MODE=extension`) por comodidad.
