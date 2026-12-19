# Excalidraw (excalidraw)

> Receta para recrear el plugin (generada al mover el plugin de atalaya-plugins al market de Atalaya, v0.2.0). Mantenla al pedir cambios.

## Objetivo

Editor Excalidraw embebido en Atalaya: dibuja, guarda y navega diagramas organizados en carpetas.

Editor [Excalidraw](https://excalidraw.com) embebido en Atalaya para dibujar, guardar y recorrer diagramas organizados en
carpetas. Los diagramas se guardan como ficheros `.excalidraw` dentro de Atalaya (por defecto `<atalaya>/diagrams/`), así se
pueden versionar con el resto del harness y los agentes pueden leerlos y generarlos.

## Sistema y API

- Dependencias de runtime: `@modelcontextprotocol/sdk@^1.27.1`, `zod@^4.3.6`.
- Requisito: Node.js ≥ 20
- Requisito: Navegador moderno para el editor (http://localhost:<puerto>)
- Detalle de endpoints y comportamiento: `README.md` y `src/`.

## Autenticación y configuración

| key | tipo | obligatorio | secreto | descripción |
|---|---|---|---|---|
| `DIAGRAMS_DIR` | string | no | no | Carpeta de diagramas — Relativa a la raíz de Atalaya (o absoluta). Cada subcarpeta es una carpeta del navegador de diagramas. (por defecto `diagrams`) |
| `PORT` | number | no | no | Puerto del editor independiente — Solo para el modo independiente (npm run serve) o SERVE_UI. Dentro de Atalaya la pantalla usa un puerto libre asignado por el dashboard. (por defecto `4590`) |
| `SERVE_UI` | boolean | no | no | Servir también el editor desde el MCP — Normalmente no hace falta: la pantalla «Diagramas» del dashboard lo arranca. Actívalo para tener el editor en http://localhost:<puerto> mientras opencode esté abierto. (por defecto `false`) |

Variables que recibe el MCP (`env`): `EXCALIDRAW_DIAGRAMS_DIR`←DIAGRAMS_DIR, `EXCALIDRAW_PORT`←PORT, `EXCALIDRAW_SERVE_UI`←SERVE_UI.

## Tools

- `excalidraw_editor_url` — Devuelve la URL del editor web (y de un diagrama concreto) y arranca el servidor si no está levantado.
- `excalidraw_list` — Lista el árbol de carpetas y diagramas (.excalidraw) guardados en Atalaya.
- `excalidraw_read` — Lee un diagrama: resumen de sus elementos y textos, o el JSON completo.
- `excalidraw_save` — Crea o sobrescribe un diagrama .excalidraw en una carpeta (modifica ficheros de diagramas).
- `excalidraw_mkdir` — Crea una carpeta de diagramas (modifica ficheros de diagramas).
- `excalidraw_delete` — Borra un diagrama o una carpeta vacía (modifica ficheros de diagramas).

Las que modifican el sistema externo lo indican en su descripción y el agente pide confirmación explícita antes de usarlas.

## Pantalla

- `diagramas` «Diagramas» (/): Dibuja y recorre los diagramas de Atalaya organizados en carpetas

Proceso UI: `node ${pluginDir}/dist/index.js --ui --atalaya-root ${atalayaRoot}`, HTTP en 127.0.0.1:$ATALAYA_UI_PORT, todo empaquetado sin CDN.

## Agente y skill

- Agentes: `agents/excalidraw.md`; skills: `skills/excalidraw-usage`; artefactos en `changes/<cambio>/excalidraw/`.

## Build y pruebas

- Build: `npm ci --no-audit --no-fund` → `npm run build`. MCP: `node ${pluginDir}/dist/index.js --atalaya-root ${atalayaRoot}`.
- Probar conexión: `node ${pluginDir}/dist/index.js --atalaya-root ${atalayaRoot} --test-connection`.
- Verificación: `node bin/atalaya plugin validate excalidraw --strict`, compilar e `initialize` + `tools/list` por stdio.

## Historial

- 0.2.0: versión importada desde el repo atalaya-plugins (CHG-20261106-plugins-internos).
- 0.3.0: modo oscuro + lienzo `#f5faff` por defecto, panel con paleta de Atalaya, autoguardado (borradores con nombre
  temporal, guardado al salir, reapertura del último), sidecar SVG al guardar, `GET/PUT /api/svg` y tool
  `excalidraw_export` (SVG en `changes/<id>/excalidraw/` para specs; render propio en `src/svg.ts` si no hay sidecar al día).
- 0.3.1: panel rehecho: drag & drop (diagramas y carpetas, raíz), acciones por fila, renombrado en línea, crear en la
  carpeta seleccionada, buscador, contador, iconos SVG; `DELETE /api/entry?recursive=1` borra carpetas que solo tengan
  diagramas/SVG.
- 0.3.2: los borradores nuevos quedan sueltos (raíz o carpeta seleccionada), sin carpeta `borradores/`, marcados «sin nombre».
