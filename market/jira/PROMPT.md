# Jira (jira)

> Receta para recrear el plugin. Mantenla al pedir cambios.

## Objetivo

Servidor MCP (stdio) para que los agentes de Atalaya trabajen con cualquier Jira Cloud (agnóstico de cliente: la URL la
configura cada usuario) usando la cookie
de sesión `tenant.session.token` (SSO), sin API tokens de Atlassian: leer, buscar, crear, comentar, asignar y
transicionar issues. Desde la 2.0.0, además, **pantalla integrada en Atalaya** para gestionar el backlog sin entrar en Jira:
**espejo Markdown** local de épicas/historias/subtareas, editable por secciones y sincronizable (bajar / subir con
previsualización y detección de conflictos), **backlog** filtrable y **tablero** del sprint activo.

Origen: un MCP de Jira interno (v1.2.0), empaquetado como plugin Atalaya.

## Sistema y API

- Jira Cloud REST v3 (`https://developer.atlassian.com/cloud/jira/platform/rest/v3/`) y Jira Software Agile 1.0.
- Endpoints: `GET /rest/api/3/myself` (sesión), `GET /rest/api/3/search/jql` (JQL con `nextPageToken`, `fields`),
  `GET|PUT /rest/api/3/issue/{key}`, `POST /rest/api/3/issue`, `GET|POST /rest/api/3/issue/{key}/transitions`,
  `GET|POST /rest/api/3/issue/{key}/comment`, `PUT /rest/api/3/issue/{key}/assignee`, `GET /rest/api/3/user/search`,
  `GET /rest/api/3/project/search?orderBy=name&query=` (proyectos visibles, paginado `startAt`/`isLast`, máx. 1000),
  `GET /rest/api/3/field` (ids de campos por nombre), `GET /rest/api/3/issue/createmeta/{project}/issuetypes` (tipo de
  subtarea), `GET /rest/agile/1.0/board[?projectKeyOrId]`, `GET /rest/agile/1.0/board/{id}/sprint?state=active`,
  `GET /rest/agile/1.0/sprint/{id}/issue`, adjuntos (`content` URL).
- Relación épica→historia→subtarea por el campo `parent` (Jira Cloud moderno; JQL `parent = X` / `parent in (…)`).
  Épica = `issuetype.hierarchyLevel === 1` (o nombre Epic/Épica).
- Texto enriquecido en ADF; Markdown→ADF con `marked` (`src/markdown-to-adf.ts`), ADF→Markdown propio
  (`src/adf-to-markdown.ts`).
- Dependencias de runtime: `@modelcontextprotocol/sdk@^1.32.2`, `dotenv@^17.4.2`, `marked@^18.1.2`, `playwright@^1.64.1`
  (login SSO), `zod@^4.6.7`. La pantalla no añade dependencias (HTTP con `node:http`, web estática sin build ni CDN).
- Requisitos: Node.js ≥ 20; Chrome o Edge para el SSO (o `npx playwright install chromium`); acceso a la instancia de Jira configurada.

## Autenticación

Dos formas de conectarse (documentadas paso a paso en el `help` de `SESSION_TOKEN` y en el README):
(A) **login SSO**: la tool `jira_login` o el botón «Iniciar sesión (SSO)» de la pantalla abre el SSO con Playwright
(Chrome/Edge) y guarda la cookie en `<atalayaRoot>/.atalaya/jira/.session.json` (0600, ignorada por git; tiene prioridad). Migración (2.14.0):
si no existe y sí `~/.config/atalaya-jira/session.json` o la de la carpeta usada hasta 2.12.0 (`~/.config/mcp-<cliente>-jira/`),
se copia a la nueva y se borran las antiguas; si no se puede copiar, se lee la antigua;
(B) **cookie copiada**: DevTools (F12) → Application/Almacenamiento → Cookies → URL de tu Jira → valor de
`tenant.session.token` pegado en el campo secreto `SESSION_TOKEN`. La sesión se valida contra `/myself` (una cookie
caducada puede comportarse como anónima). Nunca se devuelve la cookie en tools, API HTTP ni ficheros.

## Configuración

Manifest con `author.name` genérico «Equipo Atalaya» (el validador lo exige; sin nombre personal). `description` y README «venden» el plugin (gestionar Jira desde Atalaya: conexión, Markdown,
edición y sincronización, backlog y tablero).

| key | tipo | obligatorio | secreto | descripción |
|---|---|---|---|---|
| `BASE_URL` | url | **sí** | no | URL de Jira, sin `default` (p.ej. `https://<tu-instancia>.atlassian.net`). Se normaliza sin barra final. Sin ella el servidor arranca (initialize/tools/list) pero cada tool, `jira_login` y el test de conexión fallan con «Falta la URL de Jira: configúrala en Plugins → Jira…» (`requireBaseUrl` en `src/config.ts`) |
| `SESSION_TOKEN` | string | no | sí | Cookie `tenant.session.token` (forma B de conexión; help con el paso a paso) |
| `STORY_POINTS_FIELD` | string | no | no | Id del campo de story points (def. `customfield_10016`) |
| `ACCEPTANCE_FIELD` | string | no | no | Campo de criterios (id o nombre). Vacío = sección «Criterios de aceptación» dentro de la descripción |

`env`: `JIRA_BASE_URL`, `JIRA_SESSION_TOKEN`, `JIRA_STORY_POINTS_FIELD`, `JIRA_ACCEPTANCE_FIELD` ← la
key homónima. MCP y pantalla reciben `--atalaya-root ${atalayaRoot}`.

Sin configuración (fijo en código, `src/mirror/index.ts`):
- Espejo en `<atalayaRoot>/.atalaya/jira` (`MIRROR_DIR`, ignorado por git + `.gitignore` con `*`).
- Adjuntos por defecto en `<atalayaRoot>/.atalaya/jira/_adjuntos/<ISSUE>/` (`attachmentsDir()`); `jira_attachment_contents`
  mantiene `outputDir?` para volcar a `changes/<id>/jira/…`.
- Campos funcionales: solo `DEFAULT_FUNCTIONAL_FIELDS` de `jira-client.ts` (el espejo no añade secciones extra).
- Proyectos: no se configuran; el selector de la pantalla y `jira_list_projects` los piden a Jira. Las tools del espejo
  exigen `project` (sin valor por defecto).
- Estado local de la pantalla en `.atalaya/jira/.ui-config.json`: `{project, boards: {PROYECTO: boardId}, favorites: []}`
  (último proyecto, último board por proyecto, favoritos). Lee también el formato 2.1.0 (`board` suelto).

## Tools

| Tool | Qué hace | Entradas | Modifica |
|---|---|---|---|
| `jira_login` | Comprueba sesión y abre el SSO si hace falta | — | no |
| `jira_list_projects` | Proyectos visibles (clave y nombre, por nombre) | `query?` | no |
| `jira_list_boards` | Lista boards | `name?`, `project?` | no |
| `jira_board_issues` | Issues de un board (excluye Done/In Review) | `boardId`, `excludeStatuses?`, `epicKeys?`, `maxResults?` | no |
| `jira_issue_detail` | Detalle de un issue | `issueKey`, `includeSubtaskDetails?` | no |
| `jira_subtasks` | Subtareas con detalle | `issueKey` | no |
| `jira_comments` | Comentarios | `issueKey` | no |
| `jira_attachments` | Lista adjuntos | `issueKey` | no |
| `jira_attachment_contents` | Descarga adjuntos a disco | `issueKey`, `attachmentIds?`, `outputDir?`, `maxSizeMB?` | no (disco local) |
| `jira_search` | Búsqueda JQL | `jql`, `maxResults?` | no |
| `jira_issue_context` | Contexto completo para implementar | `issueKey` | no |
| `jira_active_sprint` | Sprint activo de un board | `boardId` | no |
| `jira_list_transitions` | Transiciones disponibles | `issueKey` | no |
| `jira_transition_issue` | Aplica una transición | `issueKey`, `transition`, `fields?` | **sí** |
| `jira_create_issue` | Crea un issue (Markdown→ADF) | `projectKey`, `issueType`, `summary`, … `dryRun?` | **sí** |
| `jira_add_comment` | Comenta | `issueKey`, `bodyMarkdown` | **sí** |
| `jira_update_issue` | Actualiza campos | `issueKey`, `summary?`, `descriptionMarkdown?`, `markdownFields?`, `customFields?` | **sí** |
| `jira_search_users` | Busca usuarios (accountId) | `query`, `maxResults?` | no |
| `jira_assign_issue` | Asigna/desasigna | `issueKey`, `accountId|null` | **sí** |
| `jira_mirror_pull` | Baja un proyecto (obligatorio, nunca todos) o solo un tablero suyo / épica (+historias) / historia (+subtareas) al espejo | `project` (+`board` opcional) o `key` | no (escribe disco local) |
| `jira_mirror_tree` | Árbol del espejo con pendientes/conflictos | `project` | no |
| `jira_mirror_read` | Lee un fichero del espejo | `path?` o `key?` | no |
| `jira_mirror_push_preview` | Plan de subida campo a campo + conflictos + avisos; devuelve `planId` (10 min) | `project` (o `paths`) | no |
| `jira_mirror_push_apply` | Ejecuta un plan confirmado (actualiza campos, crea subtareas `NUEVA`) | `planId` | **sí** |
| `jira_create_atalaya_change` | Crea cambio de Atalaya (`atalaya change new`) + request.md + volcado `changes/<id>/jira/` | `issueKey`, `changeId?`, `title?`, `notes?`, `attachments?` | no (escribe `changes/<id>/`) |
| `jira_linked_changes` | Cambios de Atalaya vinculados a una issue | `issueKey` | no |
| `jira_add_remote_link` | Enlace web en la issue | `issueKey`, `url`, `title`, `globalId?` | **sí** |
| `jira_edit_fields` | Prioridad/etiquetas/SP/componentes/fix versions validados con editmeta | `issueKey`, `priority?`, `labels?`, `storyPoints?`, `components?`, `fixVersions?` | **sí** |
| `jira_board_sprints` | Sprints activos y futuros | `boardId` | no |
| `jira_move_to_sprint` | Mueve a sprint o backlog | `issueKeys`, `sprintId?` (null = backlog) | **sí** |
| `jira_rank_issues` | Rank antes/después de otra | `issueKeys`, `before?`/`after?` | **sí** |
| `jira_favourite_filters` | Filtros favoritos con JQL | — | no |
| `jira_issue_links` | Enlaces + tipos | `issueKey` | no |
| `jira_link_issues` | Crea enlace | `issueKey`, `targetKey`, `type`, `direction?` | **sí** |
| `jira_delete_issue_link` | Borra enlace | `linkId` | **sí** |
| `jira_add_attachment` | Sube un fichero de la raíz de Atalaya | `issueKey`, `filePath` | **sí** |
| `jira_recent_changes` | Issues mías/vigiladas/vinculadas actualizadas desde una fecha | `since?`, `max?` | no |

`jira_active_sprint` con board kanban (o «does not support sprints») devuelve las issues por columnas configuradas.

## Formato del espejo

Contrato: `changes/CHG-20261108-quiero-que-ampliemos-el-plugin-d/contracts/jira-markdown-format.md`.
- Rutas: `<PROJECT>/<EPIC> <slug>.md` (épica), `<PROJECT>/<EPIC> <slug>/<STORY> <slug>.md` (historia con sus subtareas
  dentro), `<PROJECT>/_sin-epica/…`. Slug = título sin `/\:*?"<>|`, máx. 60. Renombrar en Jira mueve el fichero (si no
  hay cambios locales) y borra carpetas vacías. En disco la épica vive junto a su carpeta; `Mirror.tree` (pantalla y
  `jira_mirror_tree`) la presenta **dentro** de su carpeta como primer hijo (`epic: true`, carpeta `virtual` si no tiene
  historias). Decisión 2.5.0: solo presentación, sin migrar el disco (cero riesgo para cambios locales y `.sync.json`).
- Front-matter: `key, type, status, assignee: Nombre (accountId), storyPoints, sprint, labels: [a, b], priority, parent,
  updated`. Cuerpo: `# KEY · Título`, `## Descripción`, `## Criterios de aceptación`, `## <campo funcional>`, `## Tareas`
  (no en épicas) con `### KEY · título [estado] @Nombre` + descripción; `### NUEVA: título [@Nombre]` crea subtarea.
- Los encabezados del contenido se desplazan +2 niveles (+3 en tareas) para no chocar con `##`/`###`; al subir se deshace.
- Editables: summary, descripción, criterios, campos funcionales, assignee, storyPoints, labels, priority; tareas: título,
  descripción, asignado. Solo lectura (aviso si se tocan): status, sprint, type, parent, updated, key.
- Contenido ADF sin equivalente (media, panel, expand, menciones, fechas, status, colores, celdas combinadas, taskList)
  → el campo se marca `<!-- jira: solo lectura … -->` y no se sube (para no perder contenido).
- `.sync.json` por proyecto: por issue `{file, remoteUpdated, base: {campo: sha1}, fileHash, parent?, conflict?, lossy?}`.
  Hash sobre la forma canónica (Markdown → ADF → Markdown, `normalizeMarkdown`) para evitar falsos cambios.
- Pendiente = hash del fichero ≠ `fileHash`. Conflicto = `updated` remoto ≠ `remoteUpdated` y algún campo cambiado en
  local también cambió en remoto (en la bajada: fichero modificado y el issue o sus subtareas cambiaron en Jira).
- Bajar nunca sobrescribe ficheros pendientes. Resolver: `local` (base := remoto; la próxima subida pisa Jira) o
  `remote` (sobrescribe el fichero).
- `preview` no escribe en Jira pero sí actualiza las marcas `conflict` de `.sync.json`. El plan guarda el hash de cada
  fichero, el `updated` remoto de cada issue y los ficheros con avisos («no se sube»).
- `apply` relee `updated` de los issues antes de escribir y omite (como conflicto) los que cambiaron tras el preview.
  Solo regenera el `.md` desde Jira (cabeceras `NUEVA` → clave) si todo se aplicó, el fichero no cambió desde el
  preview y no tenía contenido que no se sube; si no, solo actualiza `.sync.json` de las claves subidas y reescribe las
  cabeceras `NUEVA` creadas: nunca se pierde contenido local. Si la sesión caduca a mitad, el resto se omite (parcial).

## Pantalla

`ui.args = [dist/index.js, --ui, --atalaya-root, ${atalayaRoot}]`, pantalla `jira` (icono `kanban`, `/`). HTTP en
`127.0.0.1:$ATALAYA_UI_PORT` (`src/http.ts`), rechaza `Host` no local y `Origin` ajeno, CSP `script-src 'self'`; web en
`web/` (HTML/CSS/JS sin build ni CDN). En `--ui` la sesión caducada no abre el navegador sola: botón «Iniciar sesión (SSO)».
API (contrato `contracts/jira-ui-api.md`): `GET /api/session`, `POST /api/login`, `GET|PUT /api/config`
(estado local, ver Configuración), `GET /api/projects?q=`, `GET /api/boards?project=`, `GET /api/tree` (+ `empty`,
`pulling`), `GET|PUT /api/file`, `POST /api/pull` (`{async:true}` → `{jobId}`; `GET /api/pull/:jobId` → `{state:
running|done|error, progress:{phase:search|write, done, total}, result|error}`; una bajada por proyecto a la vez), `POST /api/push/preview`, `POST /api/push/apply {planId}`, `GET /api/diff?key=`, `POST /api/resolve`,
`GET /api/backlog`, `GET /api/board/:id/sprint`, `GET /api/issue/:key[/transitions|/comments]`, `POST /api/issue`,
`PUT /api/issue/:key`, `POST /api/issue/:key/{transition,assign,comment}`, `GET /api/users?q=`. Desviaciones del
contrato: `GET /api/boards?project=` extra (lo usa el selector de board); `GET /api/backlog` ignora `board` (filtra por
`project`, `sprint` y JQL); `push/preview` acepta `project` sin `paths` (todos los pendientes). Errores
`{error, code}` (`SESSION_EXPIRED` 401, `JIRA_ERROR` 502, `PLAN_EXPIRED` 409, `NOT_FOUND`, `BAD_*`).
Cabecera: botón de proyecto → modal con buscador (Enter elige el primero), favoritos ☆ arriba y lista de Jira; ☆ junto
al botón. Sin proyecto guardado se abre el selector al entrar. Tablero: boards de `?project=`, auto-selección si hay
uno, se recuerda por proyecto. Espejo vacío: estado explicativo con «Bajar» (proyecto o tablero elegido; sin bajada
automática desde 2.7.0) asíncrona con barra de progreso (polling 1 s).
Vistas (2.5.0, estilo del dashboard): Espejo (árbol a ancho completo con búsqueda, iconos y chips de pendiente/conflicto;
la épica se muestra dentro de su carpeta como primer elemento; click → modal de fichero en modo vista, «Editar» → editor por bloques
(2.8.0, ver historial) o, con el conmutador «Markdown», textarea + vista previa + sección; bajar/subir/diff dentro del modal; modal de previsualización y de diff LCS con 3 opciones);
Backlog (filtros + JQL, tabla con agrupación por sprint/épica/estado, rank arrastrando, click → modal de issue); Tablero
(columnas, tarjetas con avatar/tipo/prioridad/SP, arrastrar = transición confirmada, click → modal de issue). Modal de
issue: cabecera, descripción renderizada, subtareas, enlaces, adjuntos, comentarios y lateral con campos editables
inline, transición, asignar, sprint, espejo, cambios de Atalaya y «Abrir en Jira». Confirmaciones en modales propios (no
`confirm()`), toasts, deep link por hash.

## Agente y skill

`agents/jira.md` (único con tools `jira_*`; pide confirmación explícita antes de escribir en Jira, incluido
`jira_mirror_push_apply`), `skills/jira-usage` (tabla de tools, espejo, volcado a `changes/<id>/jira/`). Artefactos en
`changes/<cambio>/jira/`.

## Decisiones

- Espejo fuera de git (`.atalaya/jira` + `.gitignore`), no en `changes/`: es estado de trabajo personal.
- Subida en dos pasos (`preview` → `apply` con `planId` de 10 min) para garantizar la confirmación también en tools.
- Campos con contenido no representable → solo lectura (descartado: subir con pérdida).
- Criterios de aceptación por defecto como sección de la descripción (configurable a campo propio).
- Conflicto por `updated` + hash por campo (descartado: bloqueo solo por `updated`, demasiados falsos positivos).
- «Mantener local» toma el fichero entero como verdad (no hay merge automático por campo).
- Proyectos desde Jira en vez de config (2.2.0): la lista configurada dejaba la pantalla vacía o desfasada.
- Bajada asíncrona con `jobId` + polling (descartado: SSE/streaming, más complejo para el iframe).
- Sin dependencias nuevas; ADF→MD propio para controlar la estabilidad de la ida y vuelta.
- Descartado en esta versión: borrar issues desde el espejo, crear/cerrar sprints, administración.
- 2.4.0: el cambio de Atalaya se crea con el CLI (`bin/atalaya change new`), no reimplementando `changes.mjs`, para respetar
  la convención; el vínculo vive en `changes/<id>/jira/links.json` (sin estado extra en Jira). Novedades por sondeo
  (descartado: webhooks, necesitan servidor accesible desde Jira).

## Pruebas

- `npm test` (node:test, 26 tests, `test/*.test.mjs`, cliente Jira simulado `test/mock-jira.mjs`, sin red): idempotencia ADF↔MD,
  render↔parse sin falsos cambios, CA1 estructura, CA2 subida de un solo campo, CA3 `NUEVA` → subtarea, CA4 conflicto +
  diff + resolución, avisos (sección desconocida, solo lectura, contenido no representable, tarea quitada), renombrado;
  apply sin pérdida de contenido local (edición tras preview, secciones/NUEVA ignoradas), reconfirmación de conflicto en
  apply, sesión caducada a mitad (parcial), path traversal (espejo y estático), escapes Markdown→ADF;
  smoke HTTP de todos los endpoints, Host/Origin, CSP; `client.test.mjs` (fetch simulado: paginación de
  `project/search`, búsqueda y límite, `projectKeyOrId` de boards); estado local (último proyecto/board por proyecto,
  favoritos), `/api/projects`, `/api/boards?project=`, bajada asíncrona con progreso y árbol vacío.
- `node bin/atalaya plugin validate jira --strict`, build, `initialize` + `tools/list` por stdio (38 tools), arranque `--ui`.
- 2.4.0: `test/gestion.test.mjs` (7 tests): editmeta y validación, sprints/mover/rank, filtros, enlaces y adjuntos,
  crear cambio de Atalaya (creador inyectado que imita `atalaya change new`), remote link, novedades. Total 35 tests.
- Pendiente manual: prueba guiada en Jira real (lectura libre; escritura solo sobre un issue de pruebas acordado).

## Historial

- 1.3.0: versión importada desde el repo atalaya-plugins (CHG-20261106-plugins-internos).
- 2.0.0: pantalla (`ui`) con espejo Markdown sincronizado (pull/preview/apply, conflictos y diff), backlog y tablero;
  tools `jira_mirror_*`; config `PROJECTS`, `BOARDS`, `MIRROR_DIR`, `ACCEPTANCE_FIELD`; el MCP recibe `--atalaya-root`;
  Markdown→ADF ahora quita las barras de escape (`\*` → `*`) (CHG-20261108-quiero-que-ampliemos-el-plugin-d).
- 2.1.0: ficha simplificada (CHG-20261108-plugin-jira-ficha): `author` genérico; description/README orientados a usuario;
  help de `SESSION_TOKEN` con las dos formas de conexión; eliminados `FUNCTIONAL_FIELDS`, `ATTACHMENTS_DIR`, `BOARDS` y
  `MIRROR_DIR` (espejo fijo `.atalaya/jira`, adjuntos en `.atalaya/jira/_adjuntos/<ISSUE>/`, board recordado en la pantalla).
- 2.2.0: proyectos desde Jira (CHG-20261108-plugin-jira-proyectos): eliminado `PROJECTS`; `GET /api/projects` y tool
  `jira_list_projects` (`/rest/api/3/project/search`); selector con buscador, favoritos y último proyecto recordado;
  boards filtrados por proyecto (auto-selección si hay uno, último por proyecto; `jira_list_boards` admite `project`);
  espejo vacío → estado explicativo + primera bajada automática asíncrona con progreso; tools del espejo exigen `project`.
- 2.3.0: tablero kanban y búsqueda (CHG-20261108-plugin-jira-kanban-jql): boards kanban (o que responden «does not support
  sprints») se muestran por las columnas de `/rest/agile/1.0/board/{id}/configuration` con las issues de
  `/board/{id}/issue`; scrum sin sprint activo → mensaje claro. Backlog: `ABC-123` → `key = ABC-123`; texto libre →
  `text ~ "…"` escapado + proyecto; JQL solo con casilla «JQL» o si la cadena tiene operadores/funciones JQL. Errores de
  Jira legibles (solo `errorMessages`/`errors`, sin URL ni cuerpo crudo; 400 de JQL → `JIRA_QUERY`).
- 2.4.0: gestión (CHG-20261108-plugin-jira-gestion): (1) vínculo issue ↔ cambio de Atalaya: «Crear cambio en Atalaya» y tool
  `jira_create_atalaya_change` (ejecuta `node <atalayaRoot>/bin/atalaya change new <id> --title … --json` sin shell; id
  `CHG-<yyyymmdd>-jira-<clave>[-n]`; escribe solo `changes/<id>/request.md` y `changes/<id>/jira/{README.md,<KEY>.md,
  links.json,adjuntos/}`), cambios vinculados (`links.json` o `jira/<KEY>.md`; `jira_linked_changes`), remote link
  (`POST /issue/{key}/remotelink`, `globalId atalaya:<id>`; `jira_add_remote_link`) o comentario; (2) edición de prioridad,
  etiquetas, story points, componentes y fix versions validada con `GET /issue/{key}/editmeta` (`jira_edit_fields`);
  (3) sprints activos+futuros y mover a sprint/backlog (`POST /agile/1.0/sprint/{id}/issue`, `/backlog/issue`;
  `jira_board_sprints`, `jira_move_to_sprint`); (4) rank arrastrando filas (`PUT /agile/1.0/issue/rank`;
  `jira_rank_issues`); (5) filtros favoritos (`GET /filter/favourite`; `jira_favourite_filters`) + locales en
  `.ui-config.json → filters`; (6) enlaces (`GET /issueLinkType`, `POST /issueLink`, `DELETE /issueLink/{id}`;
  `jira_issue_links`, `jira_link_issues`, `jira_delete_issue_link`); (7) subir adjuntos (multipart
  `POST /issue/{key}/attachments`; pantalla base64 ≤ 20 MB, tool `jira_add_attachment` solo rutas dentro de la raíz de
  Atalaya y nunca `.env`); (8) novedades por sondeo de `updated` (mías/vigiladas/informadas/vinculadas a cambios;
  `lastSeen` en `.ui-config.json`; `jira_recent_changes`); (9) `jira_active_sprint` admite boards kanban (columnas).
  Nuevas rutas UI: `GET /api/issue/:key/{editmeta,changes}`, `PUT /api/issue/:key/fields`,
  `POST /api/issue/:key/{atalaya-change,remotelink,link,attachment}`, `DELETE /api/link/:id`, `GET /api/linktypes`,
  `GET /api/board/:id/sprints`, `POST /api/sprint/move`, `POST /api/rank`, `GET|PUT /api/filters`,
  `GET /api/notifications`, `POST /api/notifications/seen`, `GET /api/changes`. 37 tools. Tests `test/gestion.test.mjs`.
- 2.5.0: UI moderna (CHG-20261108-plugin-jira-ui-moderna): `web/` rediseñado con los tokens del dashboard (Inter/mono,
  `--surface/--line/--accent`, glass, radios 14/9 px, chips, segmented control) y tema claro/oscuro (`?mode=&theme=`,
  `postMessage {type:"atalaya-theme", mode, theme}` o `prefers-color-scheme`). **Modal unificado** (cabecera + cerrar + Esc +
  overlay, apilable, tamaño `full` como DocsModal) para issues (tablero, backlog, novedades, enlaces) y ficheros del
  espejo (vista Markdown renderizada con tarjeta de front-matter por defecto; «Editar»/E → textarea + vista previa +
  sección, Guardar/Ctrl-S, Bajar, Subir, Diff; confirmación al cerrar con cambios). Deep link `#issue/KEY`,
  `#file/<ruta>`, `#mirror|backlog|board`. Árbol del espejo a ancho completo, nombres sin cortar. **Jerarquía solo de
  presentación** (`nestEpics` en `Mirror.tree`): el `.md` de la épica se muestra dentro de su carpeta como primer hijo
  (`epic: true`; épica sin historias → carpeta `virtual`); el disco y `.sync.json` no cambian (sin migración).
  Backlog: tabla con avatar/tipo/prioridad/SP y agrupación (sprint, épica, estado; `/api/backlog` devuelve `sprint`).
  Tablero: tarjetas con avatar de iniciales, tipo, prioridad, SP y épica; filtro. Toasts apilados, skeletons, estados
  vacíos, atajos (`/`, `j`/`k`, Enter, Esc, 1/2/3), responsive.
- 2.6.0: Cambios documentales con IA (CHG-20261108-jira-cambios-ia, contrato `contracts/doc-change.md`). Nuevo tipo de
  cambio `kind: doc` (`tools/changes.mjs` `newDocChange`, `tools/doc-changes.mjs`): sin spec, ramas, QA ni revisión;
  `in_progress → review → delivered|cancelled`. Tool `jira_propose` (`src/doc-tools.ts`) escribe
  `changes/<id>/proposals/<KEY>.json` (`baseHash` = sha256 del `.md` del espejo) sin tocar espejo ni Jira. Rutas UI:
  `POST /api/ai-change` (proxy a `POST ${ATALAYA_DASHBOARD_URL}/api/doc-changes`, baja antes las issues que falten),
  `GET /api/ai-change/:id`, `POST /api/ai-change/:id/(approve-all|reject-all)`, `GET /api/issue/:key/proposal`,
  `POST /api/issue/:key/proposal/(approve|reject)` (`{change, force?}`; 409 `{conflict:true}`), `GET /api/proposals`.
  Las lecturas van al disco; aprobar/rechazar pasa por el dashboard (que escribe el espejo, cierra y hace commit de solo
  `changes/<id>/` en `main`, sin push). `docChanges` en el detalle de issue. UI: prompt en el lateral del modal, banner de
  propuesta con diff (LCS), «Ver ejecución» (`parent.postMessage({type:"atalaya:navigate", hash})`), casillas + «Cambio con
  IA (N)» en Backlog/Tablero, modal del cambio con «Aprobar/Rechazar todas», insignia «IA». 38 tools. Tests
  `test/doc-tools.test.mjs`.
- 2.7.0: espejo por proyecto/tablero y filtros por persona (CHG-20261109-plugin-jira). La bajada del espejo es siempre de
  un proyecto (sin proyecto → 400 / error en la tool) y opcionalmente de un tablero: `POST /api/pull {project, board?}` y
  `jira_mirror_pull {project, board?}` → `Mirror.pull({project, board})` pide `/rest/agile/1.0/board/{id}/issue` con
  `jql=project = X` (JQL en `src/jql.ts`: `mirrorJql`, `personClause`) y baja esas historias/épicas, las épicas padre y
  las subtareas. Se elimina la primera bajada automática del espejo vacío (agotaba el límite de la API). Espejo: selector
  de tablero («Todo el proyecto» o un board del proyecto, misma fuente/caché que el Tablero, recordado por proyecto en
  localStorage) y filtros de informador, asignado (todos/sin asignar/persona) y estado sobre metadatos guardados en
  `.sync.json → meta` (y expuestos en los nodos del árbol). Backlog: `reporter` y `assignee` (accountId, `me`, `none`) se
  aplican en JQL; opciones = personas vistas en el proyecto. Tablero: filtros de informador/asignado en cliente.
  `/api/backlog` y el tablero devuelven `reporter`. Tests `test/jql.test.mjs`.
  Pertenencia a tablero: cada bajada por tablero guarda `boards: [id]` en la entrada de `.sync.json` (y la retira de lo
  que ya no está en el tablero; la bajada por proyecto la conserva). Con un tablero elegido el árbol oculta lo que no le
  pertenece; los ficheros sin dato se tratan como «no del tablero» y se muestra un aviso para rebajar. Personas de los
  filtros (Backlog, Tablero y Espejo): `GET /api/people?project=` → `/rest/api/3/user/assignable/search` paginado (máx.
  1000), caché de 30 min por proyecto en el servidor y una promesa por proyecto en la pantalla, combinadas con las
  personas presentes en los resultados.

- 2.8.0: editor por bloques del Espejo (CHG-20261109-plugin-jira-editor). `web/md-editor.js` (script clásico cargado
  antes de `app.js`, sin dependencias) contiene un bloque puro `// <md-core>` … `// </md-core>` (lo prueba
  `test/web-md-editor.test.mjs` extrayéndolo con regex) y el editor DOM. `mirrorParse(text)` parte el fichero en piezas
  `fm | raw | title | sec | task | body` cuyo `raw` concatenado (`mirrorText`) reproduce el texto exacto; las ediciones
  solo reescriben su pieza: `mirrorSetMeta` (una línea del frontmatter), título `# KEY · resumen`,
  `mirrorTaskHeading` (`### KEY · resumen [estado] @asignado`; nueva: `### NUEVA: resumen @asignado`, la sintaxis de
  `TASK_RE`/`sync.ts`), `mirrorSetBody` (conserva los saltos alrededor), `mirrorAddTask` (crea `## Tareas` si falta) y
  `mirrorRemove`. Markdown↔HTML propio: `mdBlocks` (bloques con su `src`), `mdParseInline`, `mdHtml` y, al guardar,
  `mdDomTree` → `mdBlocksToMd`, con las mismas reglas que `adf-to-markdown.ts` (escapeText, escapeLineStart, `- `/`N. `
  con sangría, `***`, tablas `| a | b |` + `| --- |`, fences ``` o ~~~~, `\` + salto = salto duro). Garantías: un editor
  sin tocar devuelve su Markdown original; un bloque sin tocar (mismo `outerHTML`) devuelve su `src`; un bloque que no
  vuelve idéntico al abrir se muestra como «Markdown conservado» de solo lectura; un cuerpo con el marcador de solo
  lectura se muestra renderizado. UI (`blockEditor` en `app.js`): `<details>` plegables por bloque (Campos, Título, cada
  `##`, cada subtarea; estado en localStorage `jira.fold:<ruta>`, subtareas plegadas por defecto), «Expandir todo» /
  «Plegar todo», campos editables (asignado con buscador, prioridad desde `editmeta`, story points, etiquetas) y de solo
  lectura (clave, tipo, estado, sprint, padre), resumen/asignado de subtareas, «Añadir subtarea» (modal) y «Quitar» en
  las nuevas. Barra del editor: tipo de párrafo (texto/título/subtítulo/código/cita), negrita, cursiva, tachado, código en
  línea, enlace, listas, sangría, cita, bloque de código, tabla (Tab avanza/añade fila), línea, deshacer/rehacer; atajos
  Ctrl/⌘ B, I, K (enlace), E (código), Shift+X (tachado), S (guardar). Pegar limpia el HTML. Sin lista de tareas: el
  subir la convierte en texto «☐» (no hay checkbox en el Markdown→ADF del plugin). Conmutador «Markdown» (preferencia
  `jira.richEdit`) con el textarea anterior; guardar → «Subir» (preview) → aplicar no cambia. Con un espejo real
  (`JIRA_MIRROR_DIR=.atalaya/jira/<PROY> npm test`) el 99,7 % de los bloques es editable y el 100 % de los ficheros vuelve exacto.
- 2.10.0 (CHG-20261109-plugin-jira-espejo-ui): en el visor/editor de un fichero del Espejo el recuadro «Pedir cambio a
  la IA» va en un panel lateral derecho (`aiSplit`: grid `1fr 340px`, panel con scroll propio; ≤900px se apila debajo).
  Árbol del Espejo: si el filtro coincide con el nombre/título de una carpeta (p. ej. la clave de la épica) se muestra
  con TODO su contenido; botón «Enfocar» en cada carpeta y «Ir a su épica» en el visor del fichero fijan el árbol a esa
  carpeta (`setTreeFocus`, localStorage `jira.treeFocus`) con un chip «Enfocado: …» y ✕ para quitarlo.
- 2.11.0 (CHG-20261111-jira-epicas-desarrollo): generación de issues nuevas como **borradores** en el Espejo, agnóstica:
  ficheros `key: NUEVA` (front-matter `type, parent, board, rule, links [<tipo>:<clave>], labels, fields {…},
  source`; `format.ts` `renderDraft/draftMeta/isDraft`); `preview` los incluye como op `createIssue` validada con
  `getCreateMeta` (campo/valor no resoluble → aviso y se omite; tipos subtarea rechazados) y `apply` crea, enlaza,
  reescribe la clave, renombra a la ruta canónica y registra (épicas antes; padre `NUEVA-…` del mismo plan resuelto).
  Reglas de generación globales fuera del plugin (`<atalaya-root>/config/jira/rules/<id>.md`, `rules.ts` con YAML mínimo,
  validación — `from` único Epic|Story|Task, cardinalidad, relación, generador `ia|analisis-tecnico`, plantilla — y
  guardado atómico; `GET|PUT|DELETE /api/rules`; cuerpo `## Instrucciones` + `## Plantilla`). Pestaña «Configuración»
  (lista por tipo de origen, editor, duplicar/borrar, lamparita de ayuda); el modal «Generar con Atalaya» filtra reglas por
  el tipo de la selección (`selectionKind`; mezcla → bloqueado) y elige tablero en combo. Tools `jira_rules` (lectura) y
  `jira_draft_write` (nunca sobrescribe; `changes/<id>/drafts.json`). Pantalla: «Generar con Atalaya», marca «Borrador»,
  alternador «Ver tablero» (tableros bajados de todos los proyectos, `.sync.json` `boards[]`) separado de «tablero a
  bajar»; vista del cambio de generación con borradores y Cerrar/Cancelar. Test `agnostic.test.mjs` (sin nombres de equipo).
- 2.13.0 (CHG-20261114-plugin-jira-sin-cliente): plugin **agnóstico de cliente**. Nombre visible «Jira», servidor MCP
  `atalaya-jira`, User-Agent `atalaya-jira/1.0`, instrucciones sin cliente. `BASE_URL` obligatoria y sin `default`; sin
  fallback en `config.ts`/`login.ts` (`requireBaseUrl` lanza error accionable en `JiraClient.request/isSessionValid`,
  `interactiveLogin` y `--test-connection`; el servidor arranca sin URL). Sesión en `~/.config/atalaya-jira/session.json`
  con migración desde la carpeta antigua. La clave `BASE_URL` no cambia (las instalaciones conservan su URL).
  `agnostic.test.mjs` recorre todo el plugin (salvo `node_modules`, `dist` y el propio test) buscando nombres de cliente.
- 2.14.0 (CHG-20261114-plugin-jira-sesion-local): la sesión SSO se guarda **dentro de Atalaya** en
  `<atalayaRoot>/.atalaya/jira/.session.json` (0600, ignorada por git vía `.atalaya/`; raíz = `--atalaya-root`/`ATALAYA_ROOT`/cwd;
  `JIRA_SESSION_FILE` opcional la sobrescribe). Migración: si no existe, copia `~/.config/atalaya-jira/session.json` o la
  carpeta anterior a 2.13.0 (`%APPDATA%` en Windows) y, tras copiar, borra los ficheros antiguos. El espejo no la lista
  (solo carpetas de proyecto; el árbol omite ficheros con punto). Test `session.test.mjs` (HOME/ATALAYA_ROOT temporales).
- 2.15.0 (CHG-20261114-team-sync-alcance): reglas **compartidas** (`<atalayaRoot>/config/jira/rules/<id>.md`, las sincroniza
  el Atalaya del equipo) o **personales/borrador** (`<atalayaRoot>/.atalaya/jira/rules/<id>.md`, no versionadas). Campo derivado
  `shared` en `Rule`/`RuleSummary`; `saveRule` acepta `shared` (alta sin él = personal; edición sin él conserva la
  ubicación) y al cambiarlo **mueve** el fichero; `readRule` busca primero la compartida; `listRules` une ambas; id
  único entre ubicaciones (409). UI Configuración: casilla «Compartir con el equipo» con aviso y chip compartida/personal.
  `jira_rules` y `checkGenerator` (dashboard) leen ambas ubicaciones.
- 2.16.0 (CHG-20261122-plugin-jira-origen-borradores): origen de los borradores NUEVA. `Mirror.tree()` expone en los
  nodos `draft` `parent`, `links` (claves), `source` y `origins` (`draftOrigins`: parent si es clave Jira + enlaces, sin
  duplicados; si no hay, las `issues` de `<atalayaRoot>/changes/<source>/change.json`, leídas solo si `MirrorOptions.atalayaRoot`
  está fijado —`createMirror` lo pasa—; un borrador hijo de otro `NUEVA-…` hereda su origen con `inheritDraftOrigins`).
  UI Espejo: filtro «Origen» (`#tree-origin`, claves origen con su título si está en el espejo; combina con los demás),
  chip «de CLAVE» en cada borrador (clic = filtra / quita el filtro) y la búsqueda de texto coincide con las claves
  origen. Helpers puros `draftOriginsOf`, `matchOrigin`, `originText` en `<ai-helpers>`. Test `draft-origins.test.mjs`.
- 2.17.0 (CHG-20261122-plugin-jira-reglas-version): versión y estados de las reglas. Front-matter `version` entera (sin
  ella = 1; `versionOf`), estados `status` **draft** (`.atalaya/jira/rules/<id>.md`) / **published** (`config/jira/rules/<id>.md`)
  que sustituyen a la casilla «Compartir» (`shared` se mantiene derivado = published). `saveRule` escribe SIEMPRE un borrador
  local e ignora `shared/status/version` del cuerpo: alta = v1 (409 si el id existe en cualquier ubicación); editar una
  publicada crea un borrador con el mismo id y su versión, que **prevalece** en `readRule`/`listRules` (una entrada por id con
  `publishedVersion`) mientras la publicada sigue intacta; renombrar solo borradores sin publicar (400 «usa Clonar»).
  `publishRule` (versión = publicada + 1, o la del borrador si es la primera; mueve a config y borra el borrador),
  `discardDraft` (solo si hay publicada; si no 409), `cloneRule(id, name)` (id = `slugRuleId(name)` único -2,-3…, nace
  borrador v1), `deleteRule` borra ambas copias. `teamVersion` lee `git -C <root> show origin/main:config/jira/rules/<id>.md`
  (sin fetch; null sin git/remoto/ref; `ATALAYA_JIRA_RULES_TEAM_REF` para tests) y `readRule`/`listRules` añaden `teamVersion`
  si supera la publicada local. HTTP: `POST /api/rules/publish|discard|clone` `{id[, name]}`. Borradores generados:
  `ruleVersion` en el front-matter del borrador y en `drafts.json`. UI: chips «vN · borrador/publicada» y «equipo vN»,
  bloque de estado en el editor, botones Publicar / Descartar borrador / Clonar (modal con nombre e id derivado), id de
  solo lectura en publicadas, versión y aviso en «Generar con Atalaya», ayuda actualizada. Helpers `ruleIdFromName`,
  `ruleStateLabel`, `ruleTeamWarning`. Pendiente fuera del plugin: `checkGenerator` del dashboard sigue prefiriendo la
  publicada (ver result.md del cambio).
- 2.18.0 (CHG-20261122-plugin-jira-epica-padre): épica borrador dentro de otra épica. Al pulsar «Subir cambios», si el
  plan tiene `createIssue` de tipo Épica (`/^(epic|épica|epica)$/i`) sin `parent`/`parentRef`, la UI muestra el modal
  «Épica padre» (una entrada por épica: «No, sin épica padre» / «Sí, dentro de la épica: [clave]»); valida el formato en
  el navegador y llama a `POST /api/draft/parent {path, parent}` → `Mirror.setDraftParent(rel, key)`: exige formato de
  clave, borrador `key: NUEVA` de tipo Épica sin padre, que la clave exista (`searchIssues("key = X")`) y sea Épica
  (`isEpicType`); si Jira no deja comprobar (error ≠ sesión) guarda con `warning`. Escribe `parent: <CLAVE>` en el
  front-matter (tras `type:`) y se vuelve a previsualizar (la vista previa muestra «hija de <clave>»). Solo campo Padre:
  si Jira lo rechaza al crear, no se crea, sin enlace de reserva, y el error es «Jira no ha creado «…» como hija de X:
  <mensajes de Jira>» (`readableJiraError`). Test `epic-parent.test.mjs` (MockJira).
