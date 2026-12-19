---
name: atalaya-notes-usage
description: Cómo usar las tools del plugin Notas (atalaya-notes) - estructura del cuaderno personal, rutas, formatos de escritura (texto o HTML), historial, papelera, diagramas Excalidraw y qué es confirmable.
---

# Uso del plugin Notas

El cuaderno vive en la carpeta configurada (por defecto `<atalaya>/.atalaya/notes/`, ignorada por git). Cada nota es un
fichero `<ruta>.html`; las subcarpetas son las carpetas del árbol. Carpetas internas (no las toques a mano):
`.history/` (versiones), `.trash/` (papelera), `.assets/` (imágenes y vídeos subidos).

Rutas siempre relativas y **sin extensión**: `proyectos/atalaya/ideas`.

## Tools
| Necesidad | Tool | Modifica |
|---|---|---|
| Árbol de carpetas y notas | `atalaya_notes_list` | no |
| Leer (texto plano; `html: true` = HTML) | `atalaya_notes_read` | no |
| Buscar por nombre/contenido | `atalaya_notes_search` | no |
| Crear (`mode: create`), sobrescribir (`overwrite`) o añadir al final (`append`) | `atalaya_notes_write` | sí |
| Crear carpeta | `atalaya_notes_mkdir` | sí |
| Enviar a la papelera (nota o carpeta) | `atalaya_notes_trash` | sí (reversible) |
| Listar versiones / leer una (`version`) | `atalaya_notes_history` | no |
| Restaurar una versión | `atalaya_notes_restore` | sí (la actual queda en el historial) |

## Escribir
- `content` en texto (por defecto): párrafos separados por línea en blanco, bloques de líneas `- ` como lista, `# `,
  `## `, `### ` como títulos.
- `format: "html"` para formato rico: `<h1-3>`, `<b>`, `<i>`, `<s>`, `<u>`, `<ul>/<ol>`, `<ul class="checklist"><li class="done">`,
  `<blockquote>`, `<pre>`, `<code>`, `<table>`, `<hr>`, `<span style="color:…;background-color:…">` y recuadros
  `<div class="box box-info|box-ok|box-warn|box-danger|box-note|box-plain"><p>…</p></div>`. Scripts, iframes y
  manejadores `on*` se eliminan al guardar.
- Sin `path` se crea «Borrador AAAA-MM-DD HH-mm» en la raíz.
- Diagramas Excalidraw dentro de una nota: `<figure class="excalidraw" contenteditable="false"><img data-excalidraw="<ruta-del-diagrama>" src="/api/excalidraw/svg?path=<ruta-url-encoded>"></figure>`
  (la ruta es la del plugin Excalidraw, sin `.excalidraw`). Para crear el dibujo usa el agente del plugin Excalidraw.

## Comportamiento de la pantalla (lo que ve el usuario)
- Autoguardado cada 2 s; una nota nueva nace con nombre de borrador y se renombra desde el título.
- Historial: como mucho una versión cada `HISTORY_INTERVAL` s (60 por defecto) y siempre antes de restaurar o de que
  un agente sobrescriba/añada; máximo `HISTORY_MAX` versiones por nota.
- Papelera: vaciado manual o automático pasados `TRASH_DAYS` días (7 por defecto).
- Imágenes y vídeos: subir fichero, pegar, arrastrar o URL. Diagramas: «✏️ Diagrama» inserta uno existente o crea uno
  nuevo y abre el editor Excalidraw en una ventana; doble clic en el diagrama para editarlo.

## Reglas
- Personal: no copies notas fuera del cuaderno sin petición expresa.
- Pide confirmación antes de sobrescribir, enviar a la papelera o restaurar.
