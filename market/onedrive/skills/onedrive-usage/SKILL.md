---
name: onedrive-usage
description: Cómo usar las tools del plugin OneDrive desde Atalaya - sesión (login por navegador con cookies de SharePoint o Graph opcional), ubicaciones (Mis archivos, Compartido conmigo, SharePoint con driveId/itemId/siteUrl), qué tool para cada caso, qué dejar en changes/<id>/onedrive/ y acciones con confirmación.
---

# Uso del plugin OneDrive

## Sesión
- `onedrive_status` muestra usuario y `mode` (`cookies` por defecto, `graph` opcional).
- Modo **cookies** (sin registro de aplicación): `onedrive_login` abre Chrome/Edge en `<tenant>-my.sharepoint.com`;
  el usuario completa el SSO de Microsoft en esa ventana y vuelves a llamar a `onedrive_status`. Las cookies se guardan
  en el plugin instalado (fuera de git). Alternativa: el usuario pega la cookie en el campo secreto `COOKIE` de la
  configuración (la sesión del navegador tiene prioridad). Si una tool responde «sesión caducada», repite `onedrive_login`.
- Modo **graph**: `onedrive_login` devuelve URL + código de dispositivo (requiere `CLIENT_ID`).
- `onedrive_logout` borra la sesión local. Nunca pidas ni repitas valores de cookies o tokens.

## Ubicaciones (parámetros opcionales `driveId` / `itemId` / `siteUrl`)
| Ubicación | Cómo obtenerla | Parámetros |
|---|---|---|
| Mis archivos | — | ninguno |
| Biblioteca de SharePoint | `onedrive_sites_search` (query vacía = todos los sitios accesibles, `top`/`skip` para paginar, `followed` marca los seguidos) → `onedrive_site_drives(siteId)` | `driveId` (+ `siteUrl` en modo cookies) |
| Carpeta compartida conmigo | `onedrive_shared_with_me` (type folder) | `driveId` + `itemId` (+ `siteUrl`), rutas relativas a la carpeta |
| Fichero compartido conmigo | `onedrive_shared_with_me` (type file) | `driveId` + `itemId` (+ `siteUrl`) + `path: "/"` |
| Enlace de SharePoint/Teams/OneDrive (`/:f:/r/sites/…`, `/:x:/s/…`, URL directa, `AllItems.aspx?id=`) | `onedrive_open_link(link)` | `siteUrl` + `driveId` + `path` (si es fichero, `path` del fichero y `folderPath` de su carpeta) |

Si el usuario pega un enlace de SharePoint (p.ej. carpeta de un sitio de Teams que no aparece en «Mis archivos» ni en
«Compartido conmigo»), **usa primero `onedrive_open_link`** y luego `onedrive_list`/`onedrive_download` con lo devuelto.

**Teams**: los ficheros de un equipo están en la biblioteca por defecto (Shared Documents) de su sitio de SharePoint;
cada canal estándar es una carpeta de primer nivel; los canales privados/compartidos tienen sitio propio
`/sites/<equipo>-<canal>`. `onedrive_teams` (paginado, `teamId`) → `onedrive_team_channels(teamId)` → usa
`siteUrl` + `driveId` + `path` del canal (graph: `driveId` + `itemId`). `onedrive_open_link` también acepta enlaces de
equipo/canal de Teams (`/l/team/…?groupId=…`, `/l/channel/…`): devuelve `source: "teams"` y, si no encuentra la carpeta
del canal, abre la biblioteca con `note`. El `tenantId` del enlace se ignora.
Si devuelve `kind: "site"`, el enlace apunta al sitio: elige biblioteca de `libraries`.

En modo cookies **pasa siempre el `siteUrl`** que devuelven esas tools junto con `driveId` (las peticiones van al
sitio que aloja la unidad); en modo cookies `siteId` es la URL del sitio. `path` es relativa a la ubicación (`/` = raíz).
`onedrive_move` solo mueve dentro de la misma ubicación.

**API clásica (0.4.0)**: si el tenant bloquea `/_api/v2.0` con cookies (403 accessDenied con sesión válida), el plugin
reintenta solo con la API clásica `/_api/web` y devuelve lo mismo; no hace falta que hagas nada ni que repitas login.
En ese modo los `itemId` de v2.0 (`01…`) no sirven: usa `siteUrl` + `path` o el `itemId` GUID que devuelvan
`onedrive_shared_with_me`/`onedrive_info`. Si el error es «Sin permiso real sobre el recurso», no es la sesión: el
usuario debe pedir acceso al propietario.

## Tools
| Necesidad | Tool | Modifica |
|---|---|---|
| Compartido conmigo | `onedrive_shared_with_me` | no |
| Buscar sitios / bibliotecas | `onedrive_sites_search`, `onedrive_site_drives` | no |
| Equipos de Teams y sus canales | `onedrive_teams`, `onedrive_team_channels` | no |
| Abrir/resolver un enlace de SharePoint o de Teams | `onedrive_open_link` | no |
| Ver contenido de una carpeta | `onedrive_list` | no |
| Metadatos / enlace web / ids | `onedrive_info` | no |
| Buscar ficheros | `onedrive_search` | no |
| Leer un texto (≤512 KB) | `onedrive_read_text` | no |
| Descargar a Atalaya | `onedrive_download` (`dest` acabado en `/` = conserva nombre) | no (local) |
| Subir un fichero local | `onedrive_upload` (`conflict`: fail/replace/rename) | **sí** |
| Crear fichero de texto | `onedrive_create_file` | **sí** |
| Crear carpeta | `onedrive_create_folder` | **sí** |
| Mover / renombrar | `onedrive_move` | **sí** |
| Eliminar (a la papelera) | `onedrive_delete` | **sí** |
| Enlace para compartir | `onedrive_share_link` (`scope` organization por defecto) | **sí** |

Los ficheros Office no se leen con `onedrive_read_text`: descárgalos o da su `webUrl`. En elementos de solo lectura
las escrituras fallan con 403. En modo cookies `onedrive_share_link` puede no estar disponible en algunos tenants:
si falla, ofrece el `webUrl` y que el usuario comparta desde el navegador.

## Qué dejar en el cambio
`changes/<id>/onedrive/README.md` (índice: ubicación, ruta de origen, fecha, ficheros) y los ficheros descargados íntegros.

## Descarga bloqueada por política (0.10.0)
Algunos tenants (p.ej. contoso) devuelven 403 «accessremoved» al descargar: `onedrive_download`/`onedrive_read_text`
responden «La descarga directa está bloqueada por la política del tenant… Ábrelo en el navegador: <webUrl>». No
reintentes: entrega el webUrl (de `onedrive_info`) y deja constancia en `changes/<id>/onedrive/README.md`. En la
pantalla, clic en un archivo abre un modal de vista previa con «Abrir en web».

## Acciones con efecto
Todas las marcadas «sí» exigen `confirm: true`, que solo se envía tras confirmación explícita del usuario con la
herramienta de preguntas, mostrando antes la acción exacta y la ubicación. Evita `conflict: replace` y
`scope: anonymous` salvo que el usuario lo pida expresamente.

## Favoritos y recientes (pantalla, 0.6.0)
La pantalla guarda Favoritos (botón «★ Guardar» junto a «Abrir enlace», ☆ en la carpeta; renombrar, reordenar, usos) y Recientes (últimos 15) en `plugins/onedrive/onedrive-favorites.json` / `onedrive-recents.json`. Desde 0.8.0 la pantalla abre en «Inicio» (favoritos agrupados por tipo: carpetas, archivos, sitios/equipos/canales/bibliotecas, más usados y recientes) y cada fila de cualquier lista tiene ☆/★ para marcar favorito en un clic; cada favorito guarda su tipo (`folder|file|site|library|team|channel|link`) y ubicación. Son locales del usuario y no tienen tool MCP: si el usuario cita «mi favorito X», pídele el enlace o usa `onedrive_open_link`.

## Añadir a Atalaya y actualizar (0.12.0)
- `onedrive_atalaya_add` (path + ubicación, `confirm`): copia el fichero o la carpeta entera (recursiva) a
  `sources/onedrive/<nombre>` (sección Documentos de Atalaya, scope global). Atalaya lo procesa solo a memoria. Si ya se
  añadió, actualiza; si el nombre está ocupado por otro origen, usa `<nombre> (2)`.
- `onedrive_atalaya_update` (`rel?`, `confirm`): por elemento (`sources/onedrive/Informes`) o todo. Solo descarga lo
  cambiado (eTag/fecha); lo borrado en OneDrive se avisa en `deletedRemote` y **no** se borra en Atalaya.
- `onedrive_atalaya_linked`: lo añadido con su origen. El origen se guarda en `sources/onedrive/.onedrive-origin.json`
  (oculto: Atalaya no lo procesa). No lo edites a mano.
- Ficheros > 50 MB se saltan (`skipped`); formatos no extraíbles se copian igual. Ambas tools escriben en Atalaya:
  confirmación previa con la herramienta de preguntas.
- En la pantalla: acción «Añadir a Atalaya» / «Actualizar desde OneDrive» en cada fila y botón global en la cabecera.

## OneNote (solo lectura)

- `onenote_recent` (días) para «qué he anotado»; `onenote_notebooks` para ver cuadernos; `onenote_page` para leer.
- Lo que salga de las notas va donde toca: acta (`pm_acta_guardar`), RAID o memoria, sin copiar datos sensibles.
