# Figma (figma)

## Objetivo
Que los agentes de Atalaya usen Figma como fuente del desarrollo: entender pantallas y componentes, traer el diseño a un
cambio (`changes/<id>/figma/`) para escribir specs e implementar, extraer el design system (tokens, componentes),
detectar deriva entre diseño y código y enterarse de cambios de diseño durante un cambio en curso.

## Sistema y API
- Figma REST API v1/v2 — https://www.figma.com/developers/api (base `https://api.figma.com`, cabecera `X-Figma-Token`).
- Endpoints: `GET /v1/me`; `GET /v1/files/:key?depth=n`; `GET /v1/files/:key/nodes?ids=&depth=`;
  `GET /v1/images/:key?ids=&format=&scale=`; `GET /v1/files/:key/variables/local`; `GET /v1/files/:key/styles`;
  `GET /v1/files/:key/components`; `GET /v1/files/:key/component_sets`; `GET /v1/files/:key/comments`;
  `GET /v1/files/:key/versions`; `GET /v2/webhooks?context=file&context_id=`, `GET /v2/teams/:id/webhooks`,
  `POST /v2/webhooks`, `DELETE /v2/webhooks/:id`.
- Rate limit: reintentos en 429/5xx respetando `Retry-After` (máx. `MAX_RETRIES`, espera ≤ 60 s).

## Autenticación
Personal Access Token (secreto `TOKEN` → `.env` `PLUGIN_FIGMA_TOKEN` → env `FIGMA_TOKEN`). Se crea en Figma →
Settings → Security → Personal access tokens. Scopes: `file_content:read`, `file_comments:read`,
`file_versions:read`, `library_content:read`, `file_variables:read` (Enterprise), `webhooks:write` (opcional).
Nunca se devuelve ni se registra.

## Configuración
| key | type | required | default | secret | env |
|---|---|---|---|---|---|
| TOKEN | string | sí | — | sí | FIGMA_TOKEN |
| TIMEOUT_MS | number | no | 30000 | no | FIGMA_TIMEOUT_MS |
| MAX_RETRIES | number | no | 3 | no | FIGMA_MAX_RETRIES |

Argumentos: `--atalaya-root ${atalayaRoot}` (raíz para `changes/` y `.atalaya/figma/`), `--test-connection` (llama a `/v1/me`,
imprime `OK — Figma conectado como <handle>` o `ERROR — …`), `--ui` (pantalla, puerto `ATALAYA_UI_PORT`).

## Tools
Entrada común `file`: URL de Figma (`/design|file|proto|board/<key>/…`, ramas `/branch/<key>`, `?node-id=1-2`) o fileKey.
`node_ids`: `1:2` o `1-2`; por defecto el node-id de la URL.

| Tool | Entradas | Salida | Modifica |
|---|---|---|---|
| figma_me | — | id, handle, email | no |
| figma_open | url | fileKey, nodeId, kind, name, versión, lastModified | no |
| figma_file_outline | file, depth 1-4 (2) | páginas → frames (id, nombre, tipo) | no |
| figma_node | file, node_ids, depth 1-12 (4), format markdown/json | resumen: tamaño, auto-layout (modo, gap, padding, alineación), sizing, fills/strokes en hex, radio, sombras, texto y fuente, componente de la instancia y props, variables enlazadas | no |
| figma_render | file, node_ids, format png/jpg/svg/pdf, scale (2), change_id? | rutas de fichero (`changes/<id>/figma/renders/` o `.atalaya/figma/renders/<key>/`) | ficheros locales |
| figma_dump_to_change | change_id, file, node_ids?, renders (true), depth (6) | `changes/<id>/figma/`: `frames/<slug>-<id>.md` (componentes, colores, tipografías, textos, estructura), `.json`, `renders/*.png`, `index.json`, `README.md` índice. Sin nodos: frames de primer nivel (máx 20). Re-volcar sobrescribe | ficheros del cambio |
| figma_tokens | file, format json/css/tailwind, change_id? | Variables API (modos, alias → `{nombre}`/`var(--nombre)`); si 403/404 o vacía, estilos publicados (FILL→color, TEXT→font-*, EFFECT→shadow). CSS: `:root` + `[data-theme=modo]`. Tailwind: `theme.extend` | ficheros del cambio (opcional) |
| figma_components | file, change_id? | sets (variantes, props VARIANT con opciones) y componentes sueltos; publicados o, si no hay, locales recorriendo `depth=4`; `components.md` | ficheros del cambio (opcional) |
| figma_drift | file, code_dir (dentro de la raíz) | componentes en Figma sin fichero de código (por nombre normalizado) y viceversa, emparejados, tokens sin CSS var, hex hardcodeados que no son tokens | no |
| figma_comments | file, include_resolved | id, parent, autor, fecha, nodo, mensaje | no |
| figma_versions | file, limit (20) | id, fecha, etiqueta, descripción, autor | no |
| figma_links | action list/add/remove, file, asset | `.atalaya/figma/links.json` | fichero local |
| figma_watch | action list/add/remove/check, file, change_id | `.atalaya/figma/watch.json`; check compara `version`, lista versiones nuevas y anota en `changes/<id>/figma/design-changes.md` | ficheros locales |
| figma_webhooks | action list/create/delete, file / team_id, event_type, endpoint https, passcode, webhook_id, confirm | create/delete sin `confirm` devuelven previsualización | **sí, Figma** (con confirm) |

Salidas de texto recortadas a 60 000 caracteres con aviso.

## Pantalla
`ui.screens[figma]` («Figma»). Servidor HTTP en `127.0.0.1:$ATALAYA_UI_PORT`, HTML/JS autocontenido (sin CDN, CSP
restrictiva), rechaza `Host` no local y `Origin` ajeno. API: `GET /api/me`, `GET|POST|DELETE /api/links`,
`GET /api/outline`, `GET /api/thumb` (PNG escala 0.5 cacheado en `.atalaya/figma/thumbs/`), `GET /api/changes` (cambios
no entregados ni cancelados), `POST /api/dump`, `POST /api/change` (crea `CHG-<fecha>-<slug>` con
`node bin/atalaya change new <id> --title`, vuelca el frame y añade «Fuentes» al `request.md`), `GET /api/watch`,
`POST /api/watch/check`. UI: barra lateral (usuario, enlazar URL+activo, archivos, vigilancia), selector de página y
cambio, rejilla de frames con miniatura seleccionable, botones «Traer al cambio» y «Crear cambio desde frame» (título
en un input, sin `prompt()`).

## Agente y skill
- `agents/figma.md` (subagent): consulta, vuelca, deriva → `atalaya_incident` deuda, memoria `<asset>/frontend` topic
  `figma/*`, webhooks solo tras `question`. Sin `agentTools: own` (escribe en `changes/` y crea cambios).
- `skills/figma-usage/SKILL.md`: tabla petición → tool, formato del volcado, degradación por plan, seguridad, memoria.

## Decisiones
- PAT en vez de OAuth (más sencillo; OAuth para el futuro).
- Plan de Figma desconocido → degradación: Variables API → estilos publicados; componentes publicados → locales;
  webhooks → `figma_watch` por sondeo (no requiere endpoint público ni plan concreto).
- Resúmenes en lugar del JSON bruto de Figma (enorme) para no saturar el contexto de los agentes.
- Enlaces archivo↔activo y vigilancia en `.atalaya/figma/` (personal); lo compartible se guarda en memoria.
- Sin dependencias más allá de `@modelcontextprotocol/sdk` y `zod` (fetch nativo de Node ≥ 20).
- Descartado: lectura de Code Connect / Dev Mode (fase 2), responder comentarios (no pedido).

## Pruebas
`node bin/atalaya plugin validate figma --strict`; `npm install` + `npm run build`; `initialize` + `tools/list` por stdio
devuelve las 14 tools del manifest; `--test-connection` sin token devuelve `ERROR — Falta el token…` (exit 1).

## Historial
- 0.1.0 — CHG-20261124-plugin-figma: versión inicial (lectura, volcado, tokens, componentes, deriva, comentarios,
  versiones, enlaces, vigilancia, webhooks y pantalla).
