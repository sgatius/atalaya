---
name: excalidraw-usage
description: Cómo usar las tools del plugin Excalidraw desde Atalaya - organización de diagramas en carpetas, formato mínimo de una escena Excalidraw para generar diagramas, enlaces al editor y qué dejar en changes/<id>/excalidraw/.
---

# Uso del plugin Excalidraw

Los diagramas son ficheros `.excalidraw` (JSON) bajo la carpeta configurada (por defecto `<atalaya>/diagrams/`). Las
subcarpetas son las carpetas del navegador del editor. Rutas siempre relativas, con o sin extensión.

## Tools
| Necesidad | Tool |
|---|---|
| Enlace al editor / a un diagrama | Para el usuario: Plugins → Excalidraw → **Abrir Diagramas**. `excalidraw_editor_url` (`path?`) da un enlace independiente |
| Árbol de carpetas y diagramas | `excalidraw_list` |
| Leer (resumen de textos o JSON con `full: true`) | `excalidraw_read` |
| Crear / sobrescribir (`overwrite: true`, con confirmación) | `excalidraw_save` |
| Exportar a SVG para una spec (`changes/<id>/excalidraw/<nombre>.svg`) | `excalidraw_export` (`path`, `change`, `name?`) |
| Crear carpeta | `excalidraw_mkdir` |
| Borrar diagrama o carpeta vacía (con confirmación) | `excalidraw_delete` (ruta con `.excalidraw`) |

Convención de carpetas: `<activo>/<capa>/<nombre-en-kebab>` (p.ej. `portal/backend/flujo-alta`), o
`general/…` si es transversal.

## Generar una escena
`scene` es un string JSON: `{"elements":[...]}` (o directamente el array). Campos mínimos por elemento; Excalidraw
completa el resto al abrir:

```json
{"id":"r1","type":"rectangle","x":0,"y":0,"width":200,"height":80,"strokeColor":"#1e1e1e","backgroundColor":"#a5d8ff",
 "fillStyle":"solid","strokeWidth":2,"roughness":1,"opacity":100,"angle":0,"seed":1,"version":1,"versionNonce":1,
 "isDeleted":false,"groupIds":[],"frameId":null,"roundness":{"type":3},"boundElements":[{"type":"text","id":"t1"}],"updated":1,"link":null,"locked":false}
{"id":"t1","type":"text","x":10,"y":28,"width":180,"height":25,"text":"API","originalText":"API","fontSize":20,"fontFamily":5,
 "textAlign":"center","verticalAlign":"middle","containerId":"r1","lineHeight":1.25, ...mismos campos comunes...}
{"id":"a1","type":"arrow","x":200,"y":40,"width":120,"height":0,"points":[[0,0],[120,0]],
 "startBinding":{"elementId":"r1","focus":0,"gap":4},"endBinding":{"elementId":"r2","focus":0,"gap":4},"endArrowhead":"arrow", ...}
```
- Ids únicos; texto dentro de una forma = `containerId` en el texto + `boundElements` en la forma.
- Separa cajas ~80–120 px; tipos: `rectangle`, `ellipse`, `diamond`, `arrow`, `line`, `text`.
- Si el usuario tiene la skill `excalidraw-diagram-generator`, puedes usarla para componer la escena y guardarla aquí.

## Editor (lo que ve el usuario)
- Modo oscuro y lienzo `#f5faff` por defecto; el SVG exportado sale siempre en claro.
- Autoguardado (1,5 s tras el último trazo, máx. cada 10 s, y al salir de la pantalla). Un dibujo nuevo se guarda
  como `sin-titulo-<fecha>` suelto en la raíz (o en la carpeta seleccionada); se renombra pulsando su nombre o «Renombrar». Al volver se reabre el último.
- Al guardar desde el editor se escribe `<nombre>.svg` junto al `.excalidraw` (render fiel); `excalidraw_export` lo usa
  si está al día y, si no (diagrama creado por un agente), genera un SVG propio más simple.
- No toques los `sin-titulo-*` salvo que el usuario lo pida.

## Diagramas para specs
Cuando te pidan un diagrama para el cambio `<id>` (arquitectura, flujo entre capas, modelo de datos):
1. Genera la escena y guárdala con `excalidraw_save` en `<activo>/<capa|general>/<nombre>` (claro y legible: cajas
   con texto dentro, flechas etiquetadas, de izquierda a derecha o de arriba abajo, colores suaves por capa).
2. `excalidraw_export` con `change: <id>` → `changes/<id>/excalidraw/<nombre>.svg`.
3. Devuelve el Markdown a incrustar: `![Título](excalidraw/<nombre>.svg)` en `spec.md`/`tech-spec.md`, o
   `![Título](../../excalidraw/<nombre>.svg)` en `assets/<activo>/<capa>-tech-spec.md`. El dashboard lo muestra en
   Specs → «Vista previa».
4. Mantén `changes/<id>/excalidraw/README.md`: por diagrama, ruta editable, SVG, enlace al editor y descripción
   textual íntegra (nodos, relaciones), porque los agentes leen texto, no el dibujo.
Si el diagrama cambia, vuelve a exportar. Tú no escribes la spec: devuelve el snippet a quien la redacta.
