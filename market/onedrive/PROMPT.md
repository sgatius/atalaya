# OneDrive (onedrive)

## Objetivo
Gestionar desde Atalaya el contenido de OneDrive de Microsoft «como desde el navegador»: «Mis archivos», «Compartido
conmigo» y bibliotecas de documentos de SharePoint. Ver, subir, crear, eliminar y acceder a archivos, con pantalla
propia en el dashboard y tools para el agente; las escrituras requieren confirmación explícita. Debe funcionar **sin
registro de aplicación en Entra ID** (modo cookies); Microsoft Graph queda como modo opcional.

## Sistema y API
Dos *backends* con la misma forma de recursos (API de OneDrive «estilo Graph»):
- **Modo cookies**: API REST de SharePoint. Raíz `https://<tenant>-my.sharepoint.com/_api/v2.0` para «Mis archivos» y
  `<siteUrl>/_api/v2.0` para unidades de otros sitios (bibliotecas de SharePoint, OneDrive de otros usuarios en
  «Compartido conmigo»). Además: `GET <my>/_api/web/currentuser` (usuario), `GET <my>/_api/social.following/my/followed(types=4)`
  (sitios seguidos), `GET <root>/_api/search/query?querytext='contentclass:STS_Site <q>'` (buscar sitios),
  `GET <siteUrl>/_api/v2.0/drives` (bibliotecas), `POST <site>/_api/contextinfo` (form digest `X-RequestDigest` para
  escrituras, cacheado por sitio). Conflictos con `@name.conflictBehavior`; compartir con `action.createLink`.
- **Modo graph**: Microsoft Graph v1.0 (`https://graph.microsoft.com/v1.0`): `/me`, `/me/drive`, `/sites?search=`,
  `/me/followedSites`, `/sites/{id}/drives`; conflictos `@microsoft.graph.conflictBehavior`; `createLink`.
- Comunes: ubicación base (`Loc`) sin nada → `/me/drive/root`; `driveId` → `/drives/{driveId}/root`; `driveId`+`itemId`
  → `/drives/{driveId}/items/{itemId}`; ruta `<base>:/<ruta>` y sub-recursos `<base>:/<ruta>:/<op>`. `GET …/children`
  (paginado `@odata.nextLink`), `GET …/search(q='…')`, `GET …/content`, `PUT …:/content` (≤4 MB) o
  `createUploadSession` + PUT por trozos a la `uploadUrl` sin credenciales, `POST <padre>/children` (carpeta),
  `PATCH` (mover), `DELETE` (papelera). `sharedWithMe` usa `remoteItem.parentReference.driveId`/`remoteItem.id` y,
  con cookies, `siteUrl` derivado de `remoteItem.webUrl` (`https://host[/personal|sites|teams/<x>]`).
- Docs: https://learn.microsoft.com/sharepoint/dev/sp-add-ins/get-to-know-the-sharepoint-rest-service,
  https://learn.microsoft.com/onedrive/developer/rest-api/ , https://learn.microsoft.com/graph/api/resources/onedrive

## Autenticación
- **cookies** (por defecto): login por navegador con `playwright-core` lanzando Chrome (`channel: chrome`) o Edge
  (`msedge`) del sistema, ventana visible. Abre `<tenant>-my.sharepoint.com`, espera (máx. 5 min, sondeo 2 s) a estar en
  ese host con cookie `FedAuth`; luego visita `<tenant>.sharepoint.com` (máx. 1 min, silencioso gracias a `rtFa`).
  Guarda las cookies de dominios `*.sharepoint.com` (nombre, valor, dominio, ruta, caducidad) en
  `<pluginDir>/.onedrive-session.json` (modo 600; `pluginDir` = `plugins/onedrive/`, fuera de git). Cada petición
  envía `Cookie` con las cookies que casan con el host. Alternativa: campo secreto `COOKIE` (cabecera Cookie completa,
  usada para cualquier host del tenant). **Prioridad: sesión del navegador > cookie manual.** Redirecciones (3xx) o
  401/403 de sesión → «sesión caducada, usa onedrive_login». Nunca se registran valores de cookies.
- **graph** (opcional): device code flow (`login.microsoftonline.com/<tenant>/oauth2/v2.0/devicecode` y `/token`),
  scopes `offline_access User.Read Files.ReadWrite.All Sites.ReadWrite.All`, cliente público; token + refresh en
  `<pluginDir>/.onedrive-token.json` (600). `ACCESS_TOKEN` manual para pruebas.
- Hosts permitidos: solo `<tenant>-my.sharepoint.com` y `<tenant>.sharepoint.com` (cookies) o `graph.microsoft.com`.

## Configuración
| key | type | required | secret | default | env |
|---|---|---|---|---|---|
| AUTH_MODE | select cookies/graph | no | no | cookies | ONEDRIVE_AUTH_MODE |
| TENANT_URL | url | no (sí en cookies, validado en runtime) | no | — | ONEDRIVE_TENANT_URL |
| COOKIE | string | no | sí | — | ONEDRIVE_COOKIE |
| CLIENT_ID | string | no (sí en graph) | no | — | ONEDRIVE_CLIENT_ID |
| TENANT | string | no | no | organizations | ONEDRIVE_TENANT |
| ACCESS_TOKEN | string | no | sí | — | ONEDRIVE_ACCESS_TOKEN |
| TIMEOUT_MS | number | no | no | 60000 | ONEDRIVE_TIMEOUT_MS |

`TENANT_URL` acepta `https://<t>-my.sharepoint.com` o `https://<t>.sharepoint.com` (se derivan ambos hosts).
Args: `dist/index.js --state-dir ${pluginDir} --atalaya-root ${atalayaRoot}`; test `--test-connection` (ERROR si falta
`TENANT_URL` en cookies o `CLIENT_ID` en graph; OK «falta iniciar sesión» si no hay sesión; con sesión, usuario y modo);
UI `--ui` en `ATALAYA_UI_PORT`.

## Tools
Todas las de elementos aceptan `driveId?`, `itemId?` (requiere `driveId`) y `siteUrl?` (modo cookies).

| Tool | Entradas | Salida | Modifica |
|---|---|---|---|
| onedrive_login | — | cookies: abre navegador en segundo plano (mensaje); graph: URL + código | no |
| onedrive_status | — | usuario, UPN, tipo de unidad, cuota, modo y origen de sesión, o estado del login | no |
| onedrive_logout | — | borra la sesión local | no (remoto) |
| onedrive_shared_with_me | top=100 | [{name,type,…,driveId,itemId,siteUrl?,sharedBy}] | no |
| onedrive_sites_search | query='' (vacío = todos los accesibles), top=50, skip=0 | {items:[{siteId,name,webUrl,description,followed}], more, total?} (cookies: siteId = URL) | no |
| onedrive_site_drives | siteId | [{driveId,siteUrl?,name,driveType,webUrl}] | no |
| onedrive_open_link | link (https://<tenant>[-my].sharepoint.com/…) | cookies: {kind:"item",name,type,siteUrl,driveId,library,path,folderPath,webUrl,size,modified} o {kind:"site",siteUrl,libraries}; graph: `/shares/u!…/driveItem` → driveId/itemId | no |
| onedrive_list | path='/', top=200 | [{name,type,size,children,mimeType,modified,webUrl}] | no |
| onedrive_info | path | metadatos + driveId/itemId | no |
| onedrive_search | query, top=50 | resultados con path, driveId, itemId | no |
| onedrive_read_text | path | texto UTF‑8 (máx. 512 KB) | no |
| onedrive_download | path, dest (relativo a Atalaya) | ruta guardada, bytes | no (escribe local) |
| onedrive_upload | source, path, conflict, confirm | item | sí |
| onedrive_create_file | path, content, conflict, confirm | item | sí |
| onedrive_create_folder | path, confirm | item | sí |
| onedrive_move | from, to, confirm | item | sí |
| onedrive_delete | path, confirm | texto | sí |
| onedrive_share_link | path, type view/edit, scope organization/anonymous, confirm | url | sí |
| onedrive_atalaya_add | path + ubicación, confirm | SyncReport {root, added[], updated[], unchanged, skipped[], deletedRemote[], errors[]} | no (escribe en sources/onedrive de Atalaya; confirm obligatorio) |
| onedrive_atalaya_update | rel? (sources/onedrive/<…>; vacío = todo), confirm | SyncReport[] | no (escribe en Atalaya; confirm obligatorio) |
| onedrive_atalaya_linked | — | [{rel, source, origin, type, name, webUrl, addedAt, updatedAt, files, deletedRemoteFiles}] | no |

## Pantalla
`ui.screens[0]` «OneDrive» (`/`): HTML/JS/CSS sin dependencias en `web/` servidos por `src/http.ts` en 127.0.0.1.
Botón «Iniciar sesión» (cookies: abre el navegador y la pantalla se refresca sola; graph: URL + código); pestañas
**Mis archivos**, **Compartido conmigo** y **SharePoint** (buscar sitio → bibliotecas → explorar), propagando
`driveId`/`itemId`/`siteUrl` en la query de `/api/*`. Proxy en servidor (cookies/tokens nunca al navegador); rechaza
Host no local, Origin ajeno y escrituras sin cabecera `x-atalaya-onedrive: 1`.
Desde 0.5.0: layout con columna lateral (pestañas + **Accesos guardados**) y principal (campo **«Abrir enlace»** →
`POST /api/resolve`, migas `›`, botón ☆ para guardar la carpeta actual, buscar, nueva carpeta, subir, recargar) y lista
en rejilla con iconos SVG inline por tipo (colores por variable CSS: carpeta ámbar, Word azul, Excel verde, PowerPoint
naranja, PDF rojo, imagen violeta, vídeo, zip, código, texto), acciones visibles al hover, fechas relativas
(`Intl.RelativeTimeFormat`), tamaños KB/MB/GB, spinner de carga y estados vacíos; tema claro/oscuro con
`prefers-color-scheme`. Favoritos: `GET/POST/PATCH/DELETE /api/favorites` → `<stateDir>/onedrive-favorites.json`
(label, siteUrl, driveId, itemId, path, link; máx. 200; sin datos de sesión).

## Agente y skill
`agents/onedrive.md` (subagent): empieza por `onedrive_status`, explica login por navegador o cookie en configuración,
resuelve ubicaciones (con `siteUrl` en cookies), descarga a `changes/<id>/onedrive/` con README índice, pide
confirmación antes de cada escritura. `skills/onedrive-usage`: sesión, ubicaciones, tools y reglas.

## Decisiones
- **Modo cookies por defecto y Graph como opcional** (no se retira): quien tenga registro de aplicación conserva el
  device code y el refresh automático; quien no, usa cookies. Las mismas tools/pantalla sirven a ambos porque
  `/_api/v2.0` tiene la forma de Graph.
- `playwright-core` (sin descarga de navegadores) con Chrome/Edge del sistema, igual que `jira_login`. Sesión guardada
  en el plugin instalado (`plugins/onedrive/`), no en el perfil del usuario como jira: un plugin, una sesión.
- `siteUrl` como parámetro opcional en lugar de deducirlo del `driveId` (un driveId de otro sitio no es resoluble
  de forma fiable desde el host de OneDrive con cookies).
- Escrituras con `X-RequestDigest` obtenido de `/_api/contextinfo` (requisito de SharePoint con autenticación por cookies).
- Descartados: CSOM/`/_vti_bin` (más complejo); extraer tokens Bearer del navegador (frágil y de vida corta);
  `SharePointOnlineCredentials` usuario/contraseña (incompatible con MFA/SSO federado).
- No viable/no verificado en cookies: `createLink` (`action.createLink`) puede no estar disponible; la búsqueda de
  sitios depende del índice de búsqueda; las cookies caducan sin refresh (hay que repetir el login).

## Pruebas
`node bin/atalaya plugin validate onedrive --strict`, `npm install --ignore-scripts` + `npm run build`, stdio `initialize`
+ `tools/list` (20 tools = manifest en 0.7.0), `npm run test:unit` (classic + links + sites + favorites, 32 tests en 0.7.0), `--test-connection` sin config (ERROR falta TENANT_URL, exit 1), con
`TENANT_URL` sin sesión (OK falta iniciar sesión) y con `AUTH_MODE=graph` sin CLIENT_ID (ERROR). Sin prueba real contra
un tenant.

## Historial
- 0.1.0 — Creación (CHG-20261112-plugin-onedrive): Mis archivos: explorar, buscar, leer, descargar, subir, crear, mover,
  compartir y eliminar; pantalla propia; login device code.
- 0.2.0 — (mismo cambio) «Compartido conmigo» y bibliotecas de SharePoint: tools `onedrive_shared_with_me`,
  `onedrive_sites_search`, `onedrive_site_drives`; `driveId`/`itemId` opcionales; pestañas en la pantalla.
- 0.3.0 — CHG-20261112-plugin-onedrive-cookies: autenticación sin CLIENT_ID con cookies de SharePoint (login por
  navegador Chrome/Edge vía Playwright o cookie pegada en `COOKIE`), API REST de SharePoint (`/_api/v2.0` y `/_api/…`),
  nuevos campos `AUTH_MODE`, `TENANT_URL`, `COOKIE`; `CLIENT_ID` pasa a opcional (modo graph); parámetro `siteUrl` en
  tools de elementos; dependencia `playwright-core` 1.64.1.
- 0.4.0 — CHG-20261113-plugin-onedrive: alternativa a la API REST clásica (`/_api/web/...`) cuando `/_api/v2.0` responde
  403/401 con cookies (tenants que bloquean v2.0 con cookie, p.ej. algunos tenants corporativos). Ver «Alternativa API clásica».
- 0.5.0 — CHG-20261113-plugin-onedrive-links-ui: tool `onedrive_open_link` (enlaces de sitios SharePoint/Teams),
  sesión de cookies para host raíz y `-my` (derivación con rtFa), «Abrir enlace» y accesos guardados en la pantalla,
  rediseño estético. Ver «Enlaces (0.5.0)».
- 0.5.1 — (mismo cambio CHG-20261113-plugin-onedrive-links-ui) «Abrir en web» usa la URL del visor (`/my?id=…&parent=…`, `Forms/AllItems.aspx`, `Doc.aspx`) en lugar de la URL directa del fichero (bloqueada por el tenant: AccessDenied accessremoved); `directUrl` aparte.
- 0.6.0 — (mismo cambio CHG-20261113-plugin-onedrive-links-ui) Sitios y favoritos. Ver «Sitios y favoritos (0.6.0)».
- 0.6.1 — (mismo cambio) Listado de sitios: se quita `sortlist=Title` de `/_api/search/query` (Title no es ordenable: 400 «We didn't understand your search terms»); orden local por nombre.
- 0.7.0 — (mismo cambio) Equipos de Teams: tools `onedrive_teams` y `onedrive_team_channels`, pestaña «Equipos de Teams», enlaces de Teams (`/l/team|channel/…?groupId=`) en `onedrive_open_link` y «Abrir enlace». Ver «Equipos de Teams (0.7.0)».
- 0.8.0 — (mismo cambio) Pestaña «Inicio» (dashboard de favoritos por tipo, más usados y recientes) y ☆/★ en cada fila de todas las secciones; favoritos con tipo, migración y deduplicado. Ver «Inicio y favoritos por elemento (0.8.0)».
- 0.9.0 — (mismo cambio) Inicio con tiles estilo Atalaya y color por favorito; sin alert/confirm/prompt nativos (ui-kit). Ver «Tiles, color y ui-kit (0.9.0)».
- 0.10.0 — CHG-20261113-plugin-onedrive-preview: Inicio sin sección «Recientes» (solo barra lateral); tiles con el color
  siempre visible (fondo teñido, borde y franja de acento) y sin icono; clic en un archivo → modal de vista previa.
  `onedrive_download`/`onedrive_read_text`: 403 de descarga → mensaje «bloqueada por la política del tenant» + webUrl.
  Ver «Vista previa (0.10.0)».
- 0.11.0 — (mismo cambio) Modal de vista previa al ~90% de la ventana (90vw×90vh, máx. 1600×1200; cabecera/pie fijos,
  scroll interno; pantalla completa en ≤640px). md/markdown/txt: lectura con fallback de vías y visor Markdown de Atalaya
  vendorizado (`web/md-view.js` + `web/md-view.css`), botón «Vista / Fuente»; si no se puede leer, iframe del visor web
  de SharePoint con aviso. Ver «Texto y Markdown (0.11.0)».
- 0.12.0 — CHG-20261113-plugin-onedrive-2: «Añadir a Atalaya» y «Actualizar desde OneDrive» (pantalla y tools
  `onedrive_atalaya_add`, `onedrive_atalaya_update`, `onedrive_atalaya_linked`). Ver «Documentos de Atalaya (0.12.0)».
- 0.12.1 — CHG-20261115-plugin-onedrive-sesion-caducada: sesión caducada. `checkSession(od)` (src/graph.ts) llama a
  `me()`; si falla con 401/403 (no `accessDenied`) o redirección al login → `{session:false, expired:true, error:"La
  sesión ha caducado. Vuelve a iniciar sesión."}` y, si la fuente es la sesión guardada (navegador/token), `logout()`
  la borra de memoria y disco; si es la cookie/token manual de config no la toca y lo indica en el mensaje. Otros
  errores (red) → `session:false` con el error, sin borrar. Lo usan `/api/status`, `onedrive_status` y
  `--test-connection`. En web/app.js `status()` nunca deja la pantalla vacía (`showLogin(msg)` ante cualquier fallo) y
  «Cerrar sesión» siempre acaba en el login. Tests: src/session.test.ts.

## Documentos de Atalaya (0.12.0)
- Módulo `src/atalaya-sources.ts` (clase `AtalayaSources(atalayaRoot, remote, maxBytes)`; `remote` = `{info, list, download}`
  de `OneDrive`, sustituible por un doble en tests). Copia un fichero o carpeta (recursiva, `list` con top 5000, máx.
  5000 ficheros por copia) a `sources/onedrive/<nombre>`; Atalaya (`tools/sources.mjs`, fs.watch + escaneo 60 s) lo indexa
  con scope `global` (por defecto) y lo procesa a memoria `documentation`. No se toca el dashboard.
- Nombres: `safeName` (sin `/\:*?"<>|`, control, ni `.`/`~$` iniciales porque Atalaya ignora esos nombres, ni `.`/espacio
  finales). Si `sources/onedrive/<nombre>` ya existe con otro origen → `<nombre> (2)`, `(3)`…; hermanos con el mismo
  nombre saneado → sufijo. Añadir algo ya añadido (mismo driveId|itemId|siteUrl|ruta) = actualizar.
- Manifiesto oculto `sources/onedrive/.onedrive-origin.json` (ignorado por `isIgnoredName` de tools/sources.mjs):
  `{version:1, roots:{<rel>:{origin:{driveId,itemId,siteUrl,path},type,name,webUrl,addedAt,updatedAt,deletedRemote}},
  files:{<rel>:{root,origin,webUrl,version,size,modified,syncedAt,deletedRemote}}}`; `version` = eTag (se añadió `eTag`
  a `summarize`) o `cTag` o `modified|size`.
- Escritura atómica: temporal en `sources/.tmp/` (oculto, ya usado por tools/sources.mjs) + `rename` (mismo FS), también
  para el manifiesto.
- Límite 50 MB (`MAX_BYTES` de tools/sources.mjs): se salta por `size` antes de descargar (y por bytes tras descargar)
  y se avisa en `skipped`. Formatos no extraíbles se copian igual.
- Actualizar: por raíz (o cualquier rel dentro de ella) o global; re-recorre el remoto, descarga solo si cambia la
  versión o falta el fichero local; lo que ya no está en OneDrive (o raíz 404) se marca `deletedRemote` y se avisa,
  nunca se borra en Atalaya.
- Pantalla: acción por fila «Añadir a Atalaya» (Mis archivos, SharePoint/Teams, búsqueda y Compartido conmigo) que pasa a
  «Actualizar desde OneDrive» si ese elemento ya es raíz añadida; botón global «⟳ Actualizar desde OneDrive» en la
  cabecera. Confirmación con `uiConfirm`, resumen con `toast` y avisos (saltados, borrados, errores) con `uiAlert`.
  Endpoints `GET /api/atalaya/linked`, `POST /api/atalaya/add?<loc>`, `POST /api/atalaya/update {rel?}` (cabecera
  `x-atalaya-onedrive`).
- Tools MCP: escriben en Atalaya (no en OneDrive) y exigen `confirm=true` (misma convención que las escrituras).
- Tests: `src/atalaya-sources.test.ts` (safeName, copia recursiva + límite + manifiesto, actualización incremental y
  borrados, colisión de nombres y re-añadir).
## Texto y Markdown (0.11.0)
- Diagnóstico: la selección no era el problema (`previewKind("a.md")`=text, `previewMethod`=text; testeado incluso con
  mime `application/octet-stream`). La causa es la lectura: `previewText` usaba `download()` → `/_api/v2.0/…/content`
  y `GetFileByServerRelativePath/$value`, que en contoso (modo cookies) devuelven 403 «accessremoved» (política de
  descarga del tenant); el modal mostraba solo la tarjeta de error.
- `previewText` (graph.ts): forma Graph → `download()`; clásica → prueba en orden `textSourceUrls(site, sru, UniqueId)`
  (preview.ts, testeada): `GetFileByServerRelativePath(decodedurl=…)/$value`, `GetFileById('<guid>')/$value`,
  `GetFileByServerRelativePath(…)/OpenBinaryStream`, `_layouts/15/download.aspx?UniqueId=<guid>`,
  `_layouts/15/download.aspx?SourceUrl=<sru>`. Respuesta `text/html` para un no-.html se descarta (página de bloqueo).
  Devuelve `{ text, truncated, format: markdown|plain, via }`. Si todas fallan, error con `viewerUrl`
  (`textViewerUrl`: `Doc.aspx?sourcedoc={guid}&action=embedview` o webUrl) que `/api/preview-text` añade al JSON 400.
  `previewInfo` añade `format` y `viewerUrl` para tipo text. Descartadas: `RenderListDataAsStream` y
  `ListItemAllFields` (no devuelven contenido), `OpenBinaryDirect` (CSOM, mismo control de descarga).
- Pantalla: md → `globalThis.nxMarkdown.renderMarkdown` (web/md-view.js, módulo ES que también exporta para tests),
  txt → `<pre class="pv-text">` (monoespaciado, pre-wrap). Botón «Fuente/Vista» en la cabecera solo para md. Error →
  iframe `viewerUrl` + aviso (nunca vacío); sin viewerUrl → tarjeta con «Abrir en web».
- md-view.js (vendorizado, propio; equivale a marked+DOMPurify de `dashboard/src/views/docs/docmd.ts`, subconjunto GFM):
  escapa todo el texto y solo emite etiquetas fijas; enlaces solo http(s)/mailto/#ancla con `target=_blank
  rel="noopener noreferrer"`; imágenes solo https absolutas (relativas → `[alt]`); omite frontmatter. Estilos
  `md-view.css` = `.md` de `dashboard/src/styles.css` con tokens `--nx-*` (claro/oscuro). Tests: `test/md-view.test.mjs`
  (incluido en `test:unit`).
- No verificable sin tenant: si alguna vía alternativa esquiva «accessremoved» (lo esperable es que no: la política
  bloquea toda descarga y solo permite el visor) y si el visor Doc.aspx muestra .md/.txt en iframe.

## Vista previa (0.10.0)
- Clic en un archivo (cualquier lista, búsqueda, Compartido conmigo, tile de favorito) abre un modal propio (clases
  `.nx-backdrop/.nx-modal` del ui-kit, Esc/✕/Cerrar/clic fuera) con nombre, tipo, tamaño, fecha, vista previa y botones
  «↗ Abrir en web» (webUrl del visor, nueva pestaña), «⤓ Descargar» (fetch → blob; error en el modal) y «Cerrar».
  La pestaña **nunca** navega a `/api/*`; los errores se muestran como texto amable (nunca JSON).
- Endpoints locales (http.ts, cookies solo en el servidor): `GET /api/preview-info` (metadatos + `kind` + `method` +
  `embedUrl`), `GET /api/preview-image` (bytes de imagen; SVG nunca; `nosniff` + CSP sandbox), `GET /api/preview-text`
  (máx. 256 KB, `truncated`). `/api/home` ya no devuelve `recents`.
- Selección (src/preview.ts, testeada): extensión primero, luego mime.
  | tipo | método | detalle |
  |---|---|---|
  | image (png jpg gif bmp webp heic tif svg) | thumbnail | forma Graph: `…/thumbnails/0/large/content`; clásica: `<site>/_layouts/15/getpreview.ashx?path=<url abs>&resolution=3`; si falla, el fichero ($value) si es imagen ≤ 15 MB y no SVG; si no, tarjeta |
  | text (txt md json csv log xml yml…) | text | descarga (`content` / `$value`) por el proxy, `<pre>` con textContent |
  | pdf / office | embed | iframe `<origin><web>/_layouts/15/Doc.aspx?sourcedoc={UniqueId}&action=embedview` (o webUrl con `action=default`→`embedview`); usa la sesión del navegador del usuario: aviso fijo + «Abrir en web» por si X-Frame-Options/sesión lo impiden |
  | video / otros | card | icono grande, metadatos y «Abrir en web» destacado |
- No verificado en contoso sin tenant real: si getpreview.ashx sirve miniaturas con la política «accessremoved» y si el
  iframe embedview carga dentro de 127.0.0.1 (depende de cookies de terceros y CSP frame-ancestors del tenant).
- Tiles (app.css `.nx-tile.fav-tile`): fondo `color-mix(--tile 20%→9%, --nx-surface-solid)`, borde `--tile` 55 %, franja
  superior 4 px, texto `--nx-text`; sin `.nx-tile-icon` (solo nombre + subtítulo). Sin color elegido: tinte suave del tipo.

## Tiles, color y ui-kit (0.9.0)
- `web/ui-kit.css` + `web/ui-kit.js` (kit reutilizable por otros plugins: copiar ambos ficheros) (tokens `--nx-*` del dashboard
  claro/oscuro, `.nx-btn` primary/danger/ghost, modal `.nx-backdrop/.nx-modal` como el `Modal` de `dashboard/src/ui.tsx`,
  toast `.nx-toasts`, tiles `.nx-tile` como `.plugin-tile` de `PluginLauncher.tsx`). API global con promesa:
  `uiAlert(msg,{title})`, `uiConfirm(msg,{title,okText,danger})→bool`, `uiPrompt(msg,{title,value,placeholder,validate})→string|null`
  (vacío no permitido), `toast(text,{type:ok|warn|err|info})`. Modal: `role=dialog aria-modal`, foco atrapado, Esc cancela,
  Enter acepta, clic fuera cancela, devuelve el foco. `index.html` carga ui-kit antes de `app.js`.
- **Prohibido** `alert(`/`confirm(`/`prompt(` en `web/` (comprobación: `grep -rnE "\b(alert|confirm|prompt)\(" market/onedrive/web`
  sin resultados salvo `uiAlert/uiConfirm/uiPrompt`). Errores en la barra `#msg`; éxitos en toast.
- Inicio: secciones con rejilla `.nx-tiles` (150px, gap 14, cuadrados, sombra, hover elevación −2px + anillo del color);
  tile = icono grande en caja 54px tintada con `--tile`, nombre (2 líneas) y tipo·usos. Botón «⋯» (hover/foco) abre menú
  (Descargar/Abrir en web, Renombrar, Quitar —con uiConfirm peligro— y **Color**: «Automático» + 10 muestras). En
  Recientes el menú solo «Pasar a favoritos».
- Color: `FAV_COLORS` = blue, indigo, violet, pink, red, orange, amber, green, teal, slate (espejo en `web/app.js`; valores
  `--tile-<c>` en `app.css` por tema). `PATCH /api/favorites?id=` con `{color}` → `Favorites.setColor` (`cleanColor`:
  `auto`/vacío quita el campo; otro valor fuera de la paleta → 400 «Color no válido»). `migrateFavorites` descarta colores
  inválidos. Sin color → color por tipo (`ICON_COLOR`).

## Inicio y favoritos por elemento (0.8.0)
- Contexto (tenant contoso, cookies): API clásica `/_api/web` (v2.0 da 403); sin `sortlist` sobre Title; «Abrir en web» usa
  la URL de visor.
- Primera pestaña por defecto **«Inicio»**: tarjetas de favoritos agrupadas en «Más usados» (si hay ≥3 con usos),
  «Carpetas» (carpetas y enlaces), «Archivos» (icono/color por extensión) y «Sitios, equipos, canales y bibliotecas», más
  «Recientes». Cada tarjeta: abrir (carpeta/biblioteca/canal → explorador; sitio → bibliotecas; equipo → canales;
  archivo → visor web si hay `webUrl`, si no descarga), ⤓/↗, ✎ renombrar, ★ quitar. Estado vacío explicativo. Grid
  responsivo, tema claro/oscuro con las variables CSS existentes.
- **☆/★ en cada fila** (Mis archivos, Compartido conmigo, SharePoint sitios y bibliotecas, Equipos y canales, búsqueda,
  carpetas abiertas desde «Abrir enlace»): `POST /api/favorites/toggle` marca/desmarca en un clic sin navegar.
- Modelo (`src/favorites.ts`): `kind` (folder|file|site|library|team|channel|link), `label`, `siteUrl`, `driveId`,
  `itemId`, `path`, `link`, `webUrl` (https), `mimeType`, `ext`, `teamId`, `groupId`, usos. `kindOf` (sin tipo → `site`
  si solo hay siteUrl, `link` si solo enlace, si no `folder`), `favoriteKey` (identidad por tipo + elemento, minúsculas,
  sin `/` final; espejo en `web/app.js`), `migrateFavorites` (añade tipo y deduplica sumando usos al leer),
  `groupFavorites`. `add` no duplica; `listWithKeys` devuelve `key`. `GET /api/home` → `{groups, top, recents, total}`.
- Persistencia: `plugins/onedrive/onedrive-favorites.json` (modo 600), nunca cookies.
- Tests: `favorites.test.ts` (identidad, migración, agrupación, toggle/dedupe).

## Equipos de Teams (0.7.0)
- Contexto real (tenant contoso, cookies): `/_api/v2.0` da 403 → API clásica; en `/_api/search/query` NO usar `sortlist`
  sobre Title (400). Ordenar en local.
- `src/links.ts`: `isTeamsLink`, `parseTeamsLink` (hosts teams.microsoft.com, teams.cloud.microsoft, teams.live.com;
  `/l/team/<thread>/conversations?groupId=` o `/l/channel/<thread>/<nombre>?groupId=` o `channelName=`; groupId GUID
  obligatorio en minúsculas; threadId `19:…@thread.*`; tenantId ignorado). Tests con el enlace real del equipo.
- `src/sites.ts`: `teamQueries(q)` (WebTemplate:GROUP → SiteTemplate:GROUP → STS_Site + filtro local por GroupId),
  `groupSiteQueries(gid)` (GroupId/SiteGroupId sin TEAMCHANNEL, luego con, luego RelatedGroupId),
  `channelSiteQueries(gid)` (WebTemplate:TEAMCHANNEL + RelatedGroupId|GroupId), `rowGroupId`, `isChannelSite`.
- `OneDrive`: `searchSites(kql)` (selectproperties Title,Path,Description,GroupId,SiteGroupId,RelatedGroupId,WebTemplate;
  sin sortlist; candidata que falle con 400 → siguiente), `teams(q,top,skip)` (memoriza la candidata que funcionó con
  q vacía), `groupSite(gid)`, `defaultDrive(site)` (DefaultDocumentLibrary/RootFolder cruzado con `siteDrives`),
  `teamChannels(teamId, groupId?)` (cookies: carpetas de 1.er nivel de la biblioteca por defecto salvo Forms + sitios
  TEAMCHANNEL; graph: channels + filesFolder), `resolveTeamsLink` (carpeta del canal si existe; si no, sitio de canal
  privado cuyo título/URL acabe en el nombre; si no, biblioteca con `note`).
- UI: pestaña «Equipos de Teams» (reutiliza la barra de filtro de sitios; `curTab`), `showTeams`/`showChannels`,
  iconos `team`/`channel`; `openLink` admite `itemId` (graph) y `note`. Rutas `GET /api/teams`, `GET /api/team-channels`.

## Sitios y favoritos (0.6.0)
- `src/sites.ts` (puro, tests `sites.test.ts`): `siteQuery(q)` → KQL `contentclass:STS_Site [q]` (incluye /sites y
  /teams, sitios de grupo/Teams; STS_Web descartado: subsitios ruidosos y caros); `mergeSites(followed, found, q,
  first)` antepone en la primera página los seguidos (filtrados por q), marca `followed` y deduplica por URL
  (minúsculas, sin `/` final); `filterSites` filtro local.
- `OneDrive.sites(q, top, skip)` → `{items, more, total?}`. Cookies: `social.following/my/followed(types=4)` (en todas
  las páginas, para marcar) + `/_api/search/query` con `startrow=skip`, `rowlimit=top`, `sortlist='Title:ascending'`;
  `more` por `TotalRows`. La búsqueda ya filtra por permisos. Graph: `/me/followedSites` + `/sites?search=<q|*>` con
  `$top=top+skip+1` recortado (no admite `$skip`).
- Tool `onedrive_sites_search`: `query` vacía = TODOS los sitios accesibles; `top` (≤200) y `skip` para paginar.
- Pantalla, pestaña SharePoint: al abrirla carga todos los sitios (100 por página, «Cargar más sitios»), ★ en los
  seguidos, el cuadro filtra localmente al escribir e Intro busca en SharePoint.
- `src/favorites.ts` (tests `favorites.test.ts`): `onedrive-favorites.json` (orden manual = orden del array, `uses`,
  `lastUsedAt`) y `onedrive-recents.json` (máx. 15, dedupe por `locationKey`: driveId+itemId, o siteUrl+driveId+ruta,
  o enlace) en `plugins/onedrive/` (fuera de git, modo 0600). `cleanLocation` solo admite label/siteUrl/driveId/itemId/
  path/link https: nunca cookies. API UI: `GET /api/favorites?sort=manual|uses`, `PATCH /api/favorites?id=` con
  `{label}` | `{move:-1|1}` | `{use:true}`, `GET|POST|DELETE /api/recents[?id=]`.
- Pantalla: botón «★ Guardar» junto a «Abrir» (resuelve el enlace y propone el nombre de la carpeta/fichero); barra
  lateral «Favoritos» (↑/↓, ✎, ✕, contador de usos, selector «Mi orden / Más usados» en localStorage) y «Recientes»
  (se añade al abrir enlace, biblioteca o favorito; ☆ pasa a favorito; «Vaciar»).

## Enlaces (0.5.0)
- `src/links.ts` (puro, tests `src/links.test.ts` con el enlace real del request): `parseSharePointLink` reconoce
  `/:<t>:/r/<ruta>` (t=f carpeta; x,w,p,b,t,i,u,v,o fichero) → siteUrl (`/sites|teams|personal/<x>`) + ruta relativa al
  servidor decodificada; `/:<t>:/s|t|g/…/<token>` → `needsRedirect` (siteUrl con prefijo sites/teams); `Doc.aspx?sourcedoc=`
  → GUID; `*.aspx?id=` / `my?id=` / `RootFolder=` → ruta; URL directa. Solo `https://*.sharepoint.com`.
  `pickLibrary` elige la biblioteca con la raíz de prefijo más largo (sin mayúsculas) y devuelve la ruta relativa.
- `OneDrive.resolveLink`: comprueba host del tenant; `ensureHostSession`; si hay token sigue redirecciones manualmente
  (máx. 8, solo hosts del tenant; login.microsoftonline → error de sesión) y reanaliza la URL final; `sourcedoc` →
  `GetFileById`; `siteDrives(site)` (v2.0 o clásica) → `pickLibrary` → `info(rel)` para saber carpeta/fichero. Sin
  biblioteca → `{kind:"site", libraries}`. Modo graph: `/shares/u!<base64url>/driveItem`.
- `ensureHostSession(host)`: si no hay `FedAuth` guardada para el host pero sí `rtFa`, GET
  `https://<host>/_forms/default.aspx?ReturnUrl=…Authenticate.aspx` con redirect manual y captura `Set-Cookie: FedAuth`;
  se guarda en la sesión. Se intenta una vez por host en `raw()`. Nunca se registran valores (stderr solo «sesión
  derivada para <host>»). `me()` devuelve `sessionHosts` (solo nombres).
- Descartado: `/_api/v2.0/shares/u!…` con cookies (403 en el tenant) y `GetSharingLinkData` (requiere más permisos).
- **webUrl = visor, no URL directa** (`classic.ts` `viewerUrl`/`spEnc`/`guessLibRoot`): la URL directa
  `origin+encodeURI(sru)` da `AccessDenied.aspx?type=accessremoved` en tenants con descarga bloqueada. Fichero Office
  (doc/xls/ppt[x|m], xlsb) con UniqueId → `<web>/_layouts/15/Doc.aspx?sourcedoc=%7B<guid>%7D&action=default` (web = padre
  de la raíz de biblioteca); resto: personal → `<origin>/my?id=<sru>&parent=<padre>`, sitio →
  `<origin><raíz>/Forms/AllItems.aspx?id=…&parent=…`; carpetas sin `parent` (raíz → base). Parámetros con
  `encodeURIComponent` + `_`→`%5F`, `.`→`%2E` (como SharePoint). La raíz de biblioteca se pasa desde `classicRoot`
  (list/info/upload/mkdir/search) o se deduce de los 3 primeros segmentos (`/personal|sites|teams/<x>/<lib>`).
  `searchToGraph` convierte `Path` igual (salvo si ya es `.aspx` o tiene query). `directUrl` (ficheros) conserva la
  URL directa y `summarize` la expone si existe. open_link/info heredan el visor vía `classicItem`. Tests con el ejemplo
  real `contoso-my …/epicas 2.png`.

## Alternativa API clásica (0.4.0)
- `src/classic.ts` (puro, con tests `src/classic.test.ts`, `npm run test:unit`): mapeo clásica→driveItem
  (`classicToGraph`, `searchToGraph`), `decodeDriveId`/`encodeDriveId` (driveId `b!` = base64url de
  siteId+webId+listId en orden de bytes .NET), `pathLit` (literal OData con `'` doblada), `relFromUrl`, `linkKind`, `altName`.
- `OneDrive.fb(loc, v2, classic)`: solo modo cookies; prueba v2.0 y, si da `SpError` 403 o 401, ejecuta la clásica.
  Un 403 memoriza el host en `classicHosts` (en memoria, por sesión del proceso) y en adelante va directo a la clásica.
  Si la clásica da 403: «Sin permiso real sobre el recurso: pide acceso al propietario (no es un problema de sesión)».
- Raíz de la ubicación (`classicRoot`): sitio = `siteUrl` o OneDrive personal (`PeopleManager/GetMyProperties` →
  `PersonalUrl`); carpeta = `itemId` GUID (`GetFolderById`/`GetFileById`), `driveId` b! → `lists(guid'…')/RootFolder`,
  o `DefaultDocumentLibrary/RootFolder` (fallback `<sitio>/Documents`). Un itemId de v2.0 (`01…`) no es convertible:
  error claro pidiendo usar siteUrl + path.
- Operaciones: list (`Folders`+`Files`, oculta `Forms` en la raíz), info (`GetFolderByServerRelativePath` con `Exists`,
  si no `GetFileByServerRelativePath`), download (`…/$value`), search (`/_api/search/query` con `path:"<raíz>"`),
  upload (`Files/add(url=…,overwrite=…)`, conflict fail/rename comprobando existencia), mkdir
  (`Folders/AddUsingPath`), move (`MoveTo`), delete (`recycle()`), share (`ListItemAllFields/ShareLink` con linkKind),
  site_drives (`lists` BaseTemplate 101 + ids de site/web → driveId b!), shared_with_me (búsqueda
  `SharedWithUsersOWSUSER`, best effort). Escrituras con `X-RequestDigest` de `/_api/contextinfo`.
- Nunca se registran cookies: el aviso por stderr solo indica host y estado HTTP.
