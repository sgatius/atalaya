# Figma (plugin de Atalaya)

Conecta Figma con los agentes de Atalaya para usar el diseño como fuente del desarrollo.

- **Lectura**: abrir URLs, estructura del archivo, resumen de nodos (layout, estilos, textos, componentes), renders.
- **Volcado** a `changes/<id>/figma/` (README índice, Markdown y JSON por frame, PNG).
- **Design system**: tokens (Variables API o estilos publicados → JSON / CSS vars / Tailwind), componentes y variantes,
  y deriva con el código.
- **Comentarios y versiones**.
- **Vigilancia** de cambios de diseño por sondeo (`figma_watch`) y **webhooks** (con confirmación).
- **Pantalla «Figma»** en el dashboard: archivos enlazados por activo, frames con miniaturas, «Traer al cambio» y
  «Crear cambio desde frame».

## Configuración
| Clave | Tipo | Notas |
|---|---|---|
| `TOKEN` | secreto | Personal Access Token (Figma → Settings → Security) |
| `TIMEOUT_MS` | número | 30000 por defecto |
| `MAX_RETRIES` | número | 3 por defecto (429/5xx) |

Datos locales (personales, no versionados): `.atalaya/figma/` (enlaces, vigilancia, caché de renders y miniaturas).

Receta completa para regenerarlo: [PROMPT.md](PROMPT.md).
