# OneDrive — plugin de Atalaya

Gestiona OneDrive de Microsoft desde Atalaya (agente `plugin-onedrive` y pantalla **Plugins → OneDrive**): «Mis
archivos», «Compartido conmigo» y bibliotecas de documentos de SharePoint. Explorar, buscar, leer, descargar, subir,
crear ficheros y carpetas, mover/renombrar, compartir y eliminar.

## Autenticación
Desde 0.3.0 hay dos modos (`AUTH_MODE`):

- **cookies** (por defecto, **sin registro de aplicación en Entra ID**): login por navegador. Se abre Google Chrome o
  Microsoft Edge (los del sistema, vía Playwright) en `https://<tenant>-my.sharepoint.com`; completas el SSO de
  Microsoft (MFA incluido) y el plugin captura las cookies de sesión de SharePoint (`FedAuth`, `rtFa`) y las guarda en
  `plugins/onedrive/.onedrive-session.json` (permisos 600, fuera de git). Habla con la API REST de SharePoint
  (`/_api/v2.0`, `/_api/web`, `/_api/search`, `/_api/social.following`).
  Alternativa si el login por navegador no funciona: copia la cabecera `Cookie` de una petición a
  `<tenant>-my.sharepoint.com` (DevTools → Red) y pégala en el campo secreto `COOKIE`. La sesión del navegador tiene
  prioridad sobre la cookie manual. Las cookies caducan (horas o días según la política del tenant): repite el login.
- **graph** (opcional): Microsoft Graph con *device code*; requiere un registro de aplicación de Entra ID con «Allow
  public client flows» y permisos delegados `User.Read`, `Files.ReadWrite.All`, `Sites.ReadWrite.All` (`CLIENT_ID`).

## Configuración
| Clave | Obligatoria | Secreta | Uso |
|---|---|---|---|
| `AUTH_MODE` | no (`cookies`) | no | `cookies` o `graph` |
| `TENANT_URL` | sí en modo cookies | no | `https://<tenant>-my.sharepoint.com` |
| `COOKIE` | no | sí | Cookie de SharePoint pegada a mano (modo cookies) |
| `CLIENT_ID` | sí en modo graph | no | Id de la aplicación de Entra ID |
| `TENANT` | no (`organizations`) | no | Tenant (modo graph) |
| `ACCESS_TOKEN` | no | sí | Token de Graph manual de pruebas (modo graph) |
| `TIMEOUT_MS` | no (60000) | no | Timeout de las peticiones |

## Ubicaciones
Las tools de elementos aceptan `driveId`, `itemId` (carpeta base) y, en modo cookies, `siteUrl` (sitio que aloja la
unidad; lo devuelven `onedrive_site_drives` y `onedrive_shared_with_me`); sin ellos trabajan en «Mis archivos».
La pantalla tiene pestañas «Mis archivos», «Compartido conmigo», «Equipos de Teams» (equipo → canal) y «SharePoint» (buscar sitio → biblioteca → explorar).

## Enlaces de SharePoint/Teams y accesos guardados (0.5.0)
- `onedrive_open_link` (y el campo **«Abrir enlace»** de la pantalla) resuelve enlaces como
  `https://<tenant>.sharepoint.com/:f:/r/sites/<sitio>/Shared%20Documents/<carpeta>?…` (carpetas de sitios de Teams),
  enlaces con token (`/:f:/s/…`, `/:x:/g/personal/…`, se sigue la redirección con la sesión), URL directa de
  carpeta/fichero, `AllItems.aspx?id=…` y `Doc.aspx?sourcedoc=…` → `siteUrl` + `driveId` + `path`.
- La sesión por cookies vale para `<tenant>-my.sharepoint.com` y `<tenant>.sharepoint.com`: el login visita ambos y, si
  falta `FedAuth` del host raíz, se deriva con `rtFa` (`/_forms/default.aspx`). `onedrive_status` muestra `sessionHosts`.
- **Accesos guardados** (☆ en la barra de la carpeta): se guardan en `plugins/onedrive/onedrive-favorites.json` (fuera de
  git; solo ubicación, sin datos de sesión) y aparecen en la columna izquierda.
- Pantalla con iconos SVG y colores por tipo (carpetas, Word, Excel, PowerPoint, PDF, imágenes, vídeo, zip, código),
  migas, hover con acciones, fechas relativas, estados de carga/vacío y tema claro/oscuro (`prefers-color-scheme`).
- **«Abrir en web»** usa la URL del visor (no la URL directa del fichero, que muchos tenants bloquean con
  `AccessDenied.aspx?type=accessremoved`): OneDrive personal `…/my?id=<ruta>&parent=<carpeta>`, bibliotecas de sitio
  `<biblioteca>/Forms/AllItems.aspx?id=…&parent=…`, Office `…/_layouts/15/Doc.aspx?sourcedoc={guid}`. La URL directa
  queda en `directUrl` (solo ficheros, modo cookies/API clásica).

## Texto, Markdown y modal grande (0.11.0)
- La vista previa ocupa ~90% de la ventana, con scroll interno y cabecera fija.
- Los `.md`/`.markdown` se ven con el visor Markdown de Atalaya (botón «Fuente» para ver el texto original); los `.txt`
  como texto monoespaciado.
- Si el tenant no deja leer el contenido, se muestra el visor web de SharePoint dentro del modal con un aviso.

## Vista previa y tiles (0.10.0)
- Clic en un archivo → modal de vista previa (imagen por miniatura, texto, PDF/Office en el visor embebido de SharePoint
  o tarjeta) con «Abrir en web», «Descargar» y «Cerrar». Nunca se abre un JSON de error en la pestaña.
- Si el tenant bloquea la descarga (403 accessremoved), el modal lo explica y ofrece «Abrir en web».
- Inicio sin «Recientes» (siguen en la barra lateral); tiles sin icono y con el color elegido siempre visible.

## Inicio con tiles y colores (0.9.0)
- «Inicio» muestra los favoritos como **tiles cuadrados** al estilo de la botonera de plugins de Atalaya (icono grande,
  nombre, tipo y usos; tema claro/oscuro). El botón **⋯** de cada tile abre su menú: descargar/abrir en web, renombrar,
  quitar y **Color** (Automático por tipo o una de 10 colores). El color se guarda en el favorito.
- Ya no hay diálogos nativos del navegador: confirmaciones, renombrados y nombres usan un modal propio (Esc cancela,
  Intro acepta) y los avisos salen como notificaciones (toast).

## Inicio y favoritos (0.8.0)
- La pantalla abre en **«Inicio»**: tus favoritos en tarjetas agrupadas (Más usados, Carpetas, Archivos con icono por
  tipo, Sitios/Equipos/Canales/Bibliotecas) y Recientes. Cada tarjeta se abre en su pestaña (los archivos en el visor web
  o se descargan), se renombra (✎) o se quita (★).
- En todas las listas (Mis archivos, Compartido conmigo, SharePoint, Equipos y canales, búsqueda, enlaces abiertos) cada
  fila tiene ☆/★ para marcar o desmarcar favorito en un clic.
- Los favoritos guardan tipo, nombre, siteUrl/driveId/itemId/ruta, URL de visor y tipo MIME/extensión; los de versiones
  anteriores se migran solos (sin tipo → carpeta o sitio) y se deduplican.

## Sitios y favoritos (0.6.0)
- Pestaña **SharePoint**: al abrirla lista **todos** los sitios a los que tienes acceso (incluidos sitios de grupo/Teams),
  100 por página con «Cargar más sitios»; los seguidos van primero con ★. Escribir filtra lo cargado; Intro busca en
  SharePoint. Tool `onedrive_sites_search`: `query` vacía = todos, `top`/`skip` para paginar, devuelve `{items, more}`.
- **★ Guardar** junto a «Abrir»: resuelve el enlace y lo guarda en Favoritos con nombre editable (por defecto el de la
  carpeta/fichero). En Favoritos: ↑/↓ reordenar, ✎ renombrar, ✕ quitar, contador de usos y orden «Más usados».
- **Recientes**: los últimos 15 enlaces/bibliotecas/favoritos abiertos (☆ para pasarlo a favorito, «Vaciar»).
- Se guardan en `plugins/onedrive/onedrive-favorites.json` y `onedrive-recents.json` (fuera de git, solo ubicaciones,
  nunca cookies).

## Equipos de Teams (0.7.0)
- Pestaña **Equipos de Teams** (tools `onedrive_teams` → `onedrive_team_channels`): lista los sitios conectados a un
  grupo de M365, 100 por página («Cargar más»), ordenados por nombre en local (sin `sortlist`: Title no es ordenable,
  400). Modo cookies: `/_api/search/query` con KQL `contentclass:STS_Site WebTemplate:GROUP`; si no devuelve filas se
  prueba `SiteTemplate:GROUP` y, como último recurso, todos los sitios filtrando en local los que traen
  `GroupId`/`SiteGroupId`; se excluyen los sitios de canal (`WebTemplate:TEAMCHANNEL`). Modo graph: `/me/joinedTeams`.
- Al entrar en un equipo: «Documentos compartidos (todo el equipo)» y sus **canales**. En Teams cada canal estándar es
  una carpeta de primer nivel de la biblioteca por defecto (Shared Documents) del sitio del equipo; los canales
  privados/compartidos tienen sitio propio `/sites/<equipo>-<canal>` y se buscan (best effort) con
  `WebTemplate:TEAMCHANNEL RelatedGroupId:<guid>`; si no aparecen se avisa y se puede usar «Abrir enlace». Graph:
  `/groups/{id}/drive` + `/teams/{id}/channels` + `…/filesFolder`.
- **«Abrir enlace» / `onedrive_open_link` aceptan enlaces de Teams**: `https://teams.microsoft.com/l/team/…?groupId=…`,
  `https://teams.cloud.microsoft/l/team/…` y `/l/channel/<id>/<canal>?groupId=…` (o `channelName=`). Se extrae el
  `groupId` (el `tenantId` se ignora), se localiza el sitio del grupo (search `GroupId:`/`SiteGroupId:`/`RelatedGroupId:`,
  la primera que responda) y se abre Shared Documents o la carpeta del canal (o el sitio del canal privado).
- Favoritos ★ y Recientes funcionan igual con equipos, canales y enlaces de Teams (se guarda la ubicación resuelta y
  el enlace original).

## Limitaciones del modo cookies
- Requiere Chrome o Edge instalados para el login (no se descarga Chromium).
- Búsqueda de sitios vía SharePoint Search (`contentclass:STS_Site`); sitios seguidos vía `social.following`.
- `onedrive_share_link` usa `action.createLink` de `/_api/v2.0`: puede no estar disponible en todos los tenants.

## Alternativa API clásica (0.4.0)
Algunos tenants (p.ej. algunos tenants corporativos) bloquean `/_api/v2.0` con autenticación por cookie («403 The caller does not have
permission… accessDenied» aun con sesión válida). En modo cookies, si v2.0 responde 403 (o 401), la operación se repite
con la API REST clásica de SharePoint (`/_api/web/...`) con las mismas cookies y el resultado se devuelve con la misma
forma: las tools no cambian. Tras un 403 el host se recuerda y, durante la sesión del proceso, va directo a la clásica.
- Cubre: listar, detalle, leer/descargar, buscar (Search API), subir/crear fichero, crear carpeta, mover, eliminar
  (papelera), bibliotecas de un sitio, «Compartido conmigo» (búsqueda, best effort) y enlace para compartir (`ShareLink`).
- Ids: los `driveId` `b!…` se traducen a la biblioteca; los `itemId` de v2.0 (`01…`) **no**: usa `siteUrl` + `path`, o
  el `itemId` GUID que devuelven `onedrive_shared_with_me`/`onedrive_info` en este modo.
- Si la clásica también da 403: «Sin permiso real sobre el recurso: pide acceso al propietario (no es un problema de sesión)».
- Limitaciones: subida en una sola petición (sin sesión por trozos; ficheros muy grandes pueden fallar); la búsqueda y
  «Compartido conmigo» dependen del índice de búsqueda; `ShareLink` puede estar restringido por la política del tenant
  (si falla, crea el enlace desde la web).
- Sin pruebas reales contra un tenant en este cambio (no hay credenciales en el entorno de desarrollo).

## Seguridad
- Las tools que modifican exigen `confirm: true` (el agente lo pide al usuario).
- Las cookies/tokens nunca se registran, nunca se devuelven en tools ni llegan al navegador de la pantalla; solo se
  envían a `<tenant>-my.sharepoint.com` y `<tenant>.sharepoint.com` (o `graph.microsoft.com`).
- Rutas locales confinadas a la raíz de Atalaya; `driveId`/`itemId`/`siteId`/`siteUrl` se validan.
- La pantalla solo atiende en 127.0.0.1 y rechaza `Host`/`Origin` ajenos.
