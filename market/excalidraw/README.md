# Excalidraw (plugin de Atalaya)

**Dibuja tu arquitectura donde trabajas.** Abre [Excalidraw](https://excalidraw.com) dentro del dashboard de Atalaya,
organiza los diagramas en carpetas y olvídate de guardar: se autoguardan como ficheros `.excalidraw` versionables junto
al resto del harness. Tus agentes pueden leerlos, generar diagramas nuevos a partir de una descripción y exportarlos a
SVG en `changes/<id>/excalidraw/` para incrustarlos en una spec.

Qué resuelve: los diagramas dejan de vivir en herramientas sueltas o capturas perdidas; quedan en Atalaya
(por defecto `<atalaya>/diagrams/`), con historial git y al alcance de humanos y agentes.

## Cómo funciona
- **Dentro de Atalaya** (requiere Atalaya con pantallas de plugins): con el plugin activo, Plugins → tarjeta Excalidraw →
  **Abrir Diagramas** (`#/plugins/excalidraw/diagramas`). El dashboard arranca el editor (`--ui`) en un puerto libre;
  no hace falta opencode.
- Independiente: `npm run serve` (o `node dist/index.js --serve --atalaya-root <ruta-atalaya>`) en `http://localhost:<PORT>`.
  Con `SERVE_UI=true` el proceso MCP también lo levanta mientras opencode esté abierto.
- Editor: panel lateral con el árbol de carpetas; clic en un diagrama lo abre en Excalidraw.
  - Modo oscuro y lienzo `#f5faff` por defecto (el tema elegido se recuerda); panel con la paleta oscura de Atalaya.
  - **Autoguardado**: 1,5 s tras el último cambio (máx. cada 10 s dibujando) y al salir de la pantalla. Un diagrama
    nuevo se guarda como `sin-titulo-<fecha>` suelto en la raíz (o en la carpeta seleccionada), marcado «sin nombre»; renómbralo pulsando su nombre o «Renombrar». Al volver a la
    pantalla se reabre el último diagrama.
  - Panel: buscador, carpetas con contador, **arrastrar y soltar** diagramas y carpetas (sobre una carpeta o en la
    raíz), acciones al pasar el ratón (nuevo diagrama/subcarpeta aquí, renombrar, borrar), renombrado en línea con
    doble clic. «+» crea en la carpeta seleccionada. Borrar una carpeta con diagramas pide confirmación.
  - `Ctrl/⌘+S` guarda al momento, `Alt+↑/↓` recorre los diagramas en orden.
  - Cada guardado escribe también `<nombre>.svg` (exportación en claro) junto al `.excalidraw`.
  - `?path=<carpeta/diagrama.excalidraw>` abre uno directo.
- Todo el código del editor va empaquetado en `dist/web` (sin CDN). El servidor solo escucha en `127.0.0.1`, rechaza
  peticiones de otros orígenes y no permite rutas fuera de la carpeta de diagramas.

## Configuración
| Clave | Por defecto | Descripción |
|---|---|---|
| `DIAGRAMS_DIR` | `diagrams` | Carpeta de diagramas, relativa a la raíz de Atalaya o absoluta |
| `PORT` | `4590` | Puerto del editor independiente (`--serve` / `SERVE_UI`) |
| `SERVE_UI` | `false` | Levantar también el editor desde el proceso MCP |

## Tools
`excalidraw_editor_url`, `excalidraw_list`, `excalidraw_read`, `excalidraw_save`, `excalidraw_export`,
`excalidraw_mkdir`, `excalidraw_delete`. `excalidraw_export` deja `changes/<id>/excalidraw/<nombre>.svg` para incrustarlo
en una spec (`![…](excalidraw/<nombre>.svg)`; el dashboard lo muestra en Specs → Vista previa). Las usa el agente `plugin-excalidraw` (skill `excalidraw-usage`).

## Desarrollo
```bash
npm install && npm run build      # tsc (servidor) + esbuild (editor → dist/web)
npm run serve                      # editor en http://localhost:4590
```
