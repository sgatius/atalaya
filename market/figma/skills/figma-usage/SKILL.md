---
name: figma-usage
description: Cómo usar las tools del plugin Figma en Atalaya - qué tool usar para cada petición, URLs y node-id, volcado a changes/<id>/figma/, tokens y componentes, deriva con el código, comentarios, versiones, vigilancia y webhooks con confirmación.
---

# Plugin Figma — uso

## Entradas
- `file` acepta una URL (`https://www.figma.com/design/<key>/<nombre>?node-id=12-34`, también `/file/`, `/proto/`,
  ramas `/design/<key>/branch/<branchKey>/`) o el `fileKey`. `node_ids` admite `12:34` o `12-34`; si se omite se usa
  el `node-id` de la URL.

## Qué tool usar
| Petición | Tool |
|---|---|
| «¿Funciona el token?» | `figma_me` |
| Me pasan una URL | `figma_open` → luego `figma_file_outline` o `figma_node` |
| Orientarse en el archivo | `figma_file_outline` (depth 2; 3 para ver hijos de frames) |
| Implementar una pantalla/componente | `figma_node` (markdown; `depth` 4-8; `json` si necesitas valores exactos) |
| Imagen de referencia | `figma_render` (`change_id` para guardarla en el cambio) |
| Traer diseño a un cambio | `figma_dump_to_change` |
| Design tokens | `figma_tokens` (`format`: json, css, tailwind) |
| Inventario de componentes | `figma_components` |
| ¿El código sigue al diseño? | `figma_drift` con `code_dir` (p.ej. `worktrees/<cambio>/<proyecto>/src`) |
| Feedback de diseño | `figma_comments` |
| ¿Qué ha cambiado? | `figma_versions` |
| Enlazar archivo ↔ activo | `figma_links` (aparecen en la pantalla Figma) |
| Avisos de cambios de diseño | `figma_watch` (`add` con `change_id`, `check` periódico) |
| Webhooks reales | `figma_webhooks` (solo con confirmación) |

## Volcado a un cambio (`changes/<id>/figma/`)
- `README.md` índice (frame, archivo, enlaces, render, fecha), `index.json` interno.
- `frames/<frame>-<id>.md`: componentes usados, colores, tipografías, textos y estructura (auto-layout, tamaños…).
- `frames/<frame>-<id>.json`: resumen estructurado; `renders/<frame>-<id>.png`.
- `tokens.<ext>`, `components.md` y `design-changes.md` (vigilancia) si se generan.
Quien escriba la spec debe citar `figma/README.md` en «Fuentes». Volver a volcar un frame lo sobrescribe.

## Plan de Figma y degradación
- Variables API (`figma_tokens`) solo en Enterprise y con scope `file_variables:read`: si da 403/404 se usan los
  **estilos publicados**; si no hay, se indica en la nota.
- Componentes: librería publicada; si no hay, se recorren los componentes locales.
- Webhooks: requieren plan con webhooks, scope `webhooks:write` y endpoint **https público**. Sin eso, usa
  `figma_watch` y prográmalo con una automatización (p.ej. cada hora `figma_watch check`).
- Rate limit: el plugin reintenta respetando `Retry-After`; evita depth altos sobre archivos enteros.

## Escrituras y seguridad
- `figma_webhooks create|delete` modifican Figma: primero sin `confirm` (previsualización), pregunta al usuario con
  `question` y repite con `confirm: true`.
- El resto solo escribe ficheros locales (`changes/<id>/figma/`, `.atalaya/figma/`).
- Nunca muestres el token ni el passcode.

## Memoria
Guarda (draft) en `<asset>/frontend` con topic `figma/file` (qué archivo y páginas usa el activo) y
`figma/component-map` (componente Figma → componente de código, de `figma_drift.components.matched`).
