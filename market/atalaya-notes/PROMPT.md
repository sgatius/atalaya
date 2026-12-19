# Notas (atalaya-notes)

## Objetivo
Cuaderno personal de anotaciones libres dentro de Atalaya: árbol de carpetas a varios niveles, editor de notas fácil
con formato básico, imágenes, vídeos, emoticonos, recuadros, colores y diagramas del plugin Excalidraw (si está
instalado) editables desde la nota. Autoguardado cada 2 s (las notas sin nombre reciben un nombre de borrador),
historial de cambios con restauración y papelera que se vacía a mano o automáticamente cada 7 días. Los datos son
personales y **no** se versionan en git.

## Sistema y API
No hay sistema externo: el «sistema» es el sistema de ficheros local.
- Carpeta del cuaderno (`NOTES_DIR`, por defecto `<atalaya>/.atalaya/notes`, ya ignorada por el `.gitignore` de Atalaya).
  Al arrancar se crea `<dir>/.gitignore` con `*` para que tampoco se versione si se configura otra carpeta.
- Estructura: `<ruta>.html` = nota (HTML del editor); carpetas = carpetas del árbol; `.history/<ruta>/<ISO>.html` =
  versiones; `.trash/<epoch>-<hex>/{item, history, meta.json}` = papelera; `.assets/<epoch>-<hex>.<ext>` = imágenes y
  vídeos subidos.
- Integración Excalidraw: lee `<atalaya>/plugins/excalidraw/config.json` (`values.DIAGRAMS_DIR`, por defecto `diagrams`)
  o `EXCALIDRAW_DIR`; muestra el `<diagrama>.svg` que el editor Excalidraw escribe junto al `.excalidraw`; para editar
  arranca bajo demanda el editor del propio plugin (`node plugins/excalidraw/dist/index.js --ui` con
  `ATALAYA_UI_PORT=<puerto libre>` y `EXCALIDRAW_DIAGRAMS_DIR`) y lo abre en un iframe `?path=<diagrama>.excalidraw`.

## Autenticación
Ninguna. No hay secretos.

## Configuración
| key | tipo | defecto | env | uso |
|---|---|---|---|---|
| `NOTES_DIR` | string | `.atalaya/notes` | `ATALAYA_NOTES_DIR` | Carpeta del cuaderno (relativa a Atalaya o absoluta) |
| `TRASH_DAYS` | number | 7 | `ATALAYA_NOTES_TRASH_DAYS` | Purga automática de la papelera |
| `HISTORY_INTERVAL` | number | 60 | `ATALAYA_NOTES_HISTORY_INTERVAL` | Segundos mínimos entre versiones automáticas |
| `HISTORY_MAX` | number | 100 | `ATALAYA_NOTES_HISTORY_MAX` | Versiones máximas por nota |
| `EXCALIDRAW_DIR` | string | (vacío) | `ATALAYA_NOTES_EXCALIDRAW_DIR` | Carpeta de diagramas; vacío = la del plugin Excalidraw |

## Tools (MCP stdio, `@modelcontextprotocol/sdk` + `zod`)
| Tool | Entradas | Salida | Modifica |
|---|---|---|---|
| `atalaya_notes_list` | — | árbol con 📁/📝 | no |
| `atalaya_notes_read` | `path`, `html?` | texto plano (o HTML) con fecha | no |
| `atalaya_notes_search` | `query` | rutas + fragmento | no |
| `atalaya_notes_write` | `path?`, `content`, `format? text|html`, `mode? create|overwrite|append` | ruta guardada; sin `path` → borrador | sí (versión previa al historial) |
| `atalaya_notes_mkdir` | `path` | ok | sí |
| `atalaya_notes_trash` | `path` (nota o carpeta) | ok | sí, reversible |
| `atalaya_notes_history` | `path`, `version?` | lista de versiones o texto de una | no |
| `atalaya_notes_restore` | `path`, `version` | ok | sí (la actual al historial) |

Modos del binario: (por defecto) MCP stdio · `--test-connection` (crea la carpeta, purga papelera, cuenta notas, exit 0/1)
· `--ui` (HTTP en `127.0.0.1:$ATALAYA_UI_PORT`) · `--serve` (HTTP en `ATALAYA_NOTES_PORT`, 4591). Purga de papelera al
arrancar y cada hora en MCP y UI, y al abrir la papelera.

## Pantalla
`ui.screens = [{ id: "notas", path: "/" }]`. Servidor `node:http` sin dependencias (`src/http.ts`) que sirve `web/`
(HTML/CSS/JS sin build ni CDN) y una API JSON:
`GET /api/info|tree|note|history|version|trash|search|excalidraw/list|excalidraw/svg|asset/<n>`,
`PUT /api/note`, `POST /api/note|folder|rename|version/restore|trash/restore|trash/empty|asset|excalidraw/create|excalidraw/editor`,
`DELETE /api/entry|trash/item`.
Seguridad: solo `Host` local, `Origin` igual al propio, CSP `script-src 'self'` (el HTML de las notas no ejecuta
scripts), saneado en servidor (sin `script/iframe/object/embed/form/meta/link/base`, sin `on*`, sin `javascript:`),
rutas confinadas a la carpeta del cuaderno y sin segmentos que empiecen por `.`, adjuntos con nombre generado.
UI (`web/app.js`): lateral con árbol (expandido en `localStorage`, carpeta seleccionada = destino, arrastrar para mover,
renombrar, papelera), búsqueda, editor `contenteditable` + `execCommand` (barra: deshacer/rehacer, bloque, tamaño 1–7,
B/I/U/S, código, color y resaltado, listas, checklist, alineación, enlace, recuadros de 6 colores, emojis, separador,
tabla, imagen, vídeo, diagrama), barra flotante de tamaño para medios, autoguardado `setInterval` 2 s + `keepalive` al
salir + Ctrl/Cmd+S, título editable = renombrar, modales de historial (lista + vista previa + restaurar), papelera
(restaurar, borrar, vaciar) y Excalidraw (filtrar/insertar existente, crear nuevo, editor en iframe; al cerrar espera
2,2 s al autoguardado de Excalidraw y refresca el SVG).

## Agente y skill
`agents/atalaya-notes.md` (subagente; contenido personal: no se copia a `changes/` sin petición; confirmación antes de
sobrescribir, enviar a la papelera o restaurar). `skills/atalaya-notes-usage` (estructura, formatos, tools). Artefactos en
`changes/<cambio>/atalaya-notes/` solo bajo petición.

## Decisiones
- Notas en HTML (no Markdown): el editor enriquecido guarda colores, tamaños, recuadros y medios sin conversión con
  pérdidas. Alternativa descartada: Markdown + editor WYSIWYG empaquetado (dependencias grandes y build web).
- Editor sin dependencias (`execCommand`): obsoleto en la especificación pero soportado por todos los navegadores;
  evita bundler y CDN. Alternativa futura: TipTap/ProseMirror empaquetado con esbuild.
- Historial por instantánea temporal (máx. 1/min) en vez de una por autoguardado (cada 2 s generaría miles).
- Datos por defecto en `.atalaya/notes` (ya ignorado por Atalaya) + `.gitignore` propio. Descartado `plugins/atalaya-notes/`
  porque desinstalar/actualizar el plugin lo borraría.
- Excalidraw: se reutiliza el editor del plugin instalado lanzándolo como proceso hijo (el iframe del plugin no puede
  pedir al dashboard que arranque otra pantalla). Sin plugin Excalidraw solo se insertan diagramas existentes.
- Eliminar = papelera (con su historial); purga a los `TRASH_DAYS`.

## Pruebas
`node bin/atalaya plugin validate atalaya-notes --strict`, `npm install` + `npm run build`, prueba stdio `initialize` +
`tools/list` (8 tools idénticas al manifest). Ver `changes/CHG-20261107-plugin-atalaya-notes/result.md`.

## Historial
- 0.1.0 — Creación (CHG-20261107-plugin-atalaya-notes): cuaderno con carpetas, editor enriquecido, medios, emojis,
  recuadros, colores, Excalidraw, autoguardado 2 s con borradores, historial y papelera de 7 días.
- 0.2.0 — La barra de ancho de medios (25–100 %, Editar) aparecía siempre arriba: `[hidden]` lo anulaba
  `display:flex`; ahora solo aparece al pulsar una imagen/vídeo/diagrama y lleva rótulo «Ancho». Selector de márgenes
  laterales (amplios/medios/pequeños, en `localStorage`). Árbol: botón «＋📁» de subcarpeta en cada carpeta, ayuda
  visible, arrastrar notas y carpetas a carpetas o a «Raíz» (estado de arrastre en memoria, compatible con Safari).
