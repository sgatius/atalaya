---
name: atalaya-playwright-usage
description: Cómo usar las tools browser_* del plugin Playwright (Atalaya) - abrir el frontal en una pestaña nueva del navegador del usuario, leer con snapshot, interactuar, evidencias en changes/<id>/atalaya-playwright/ y acciones con confirmación.
---

# Uso de Playwright (Atalaya)

## Modos (los elige el usuario en la configuración)
- **launch** (por defecto): Chrome propio de Playwright con perfil persistente; no requiere nada. Si la app pide login,
  pide al usuario que inicie sesión en esa ventana (se conserva para la próxima vez).
- **extension** (recomendado): Chrome/Edge en curso del usuario vía extensión «Playwright MCP Bridge» → sus cookies y
  sesiones. La primera tool puede pedir aprobar la conexión (salvo token). Si el usuario se queja de tener que iniciar
  sesión, sugiérele este modo.
- **cdp**: navegador del usuario con `--remote-debugging-port`; también comparte sesión.

## Receta: probar un frontal
1. `browser_tabs` `{action:"list"}` y después `{action:"new"}` → pestaña nueva (no toques las del usuario).
2. `browser_navigate` a la URL del frontal (p. ej. la del proyecto en `atalaya_projects`/`atalaya_env status`).
3. `browser_wait_for` texto esperado; `browser_snapshot` (o `browser_find`) para obtener `ref` de elementos.
4. Interactúa con `browser_click`, `browser_type`, `browser_fill_form`, `browser_select_option`…
5. Verifica con `browser_snapshot`, `browser_console_messages`, `browser_network_requests`.
6. Evidencia: `browser_take_screenshot` (guárdala en `changes/<id>/atalaya-playwright/`).
7. Al acabar, cierra solo la pestaña que abriste (`browser_tabs` `{action:"close", index}`).

## Tools
| Necesidad | Tool |
|---|---|
| Pestañas (listar/nueva/cerrar/seleccionar) | `browser_tabs` |
| Navegar / atrás | `browser_navigate`, `browser_navigate_back` |
| Leer la página | `browser_snapshot`, `browser_find`, `browser_take_screenshot` |
| Interactuar | `browser_click`, `browser_type`, `browser_fill_form`, `browser_select_option`, `browser_press_key`, `browser_hover`, `browser_drag`, `browser_drop`, `browser_file_upload`, `browser_handle_dialog` |
| Esperar | `browser_wait_for` |
| Diagnóstico | `browser_console_messages`, `browser_network_requests`, `browser_network_request` |
| Ventana / media | `browser_resize`, `browser_emulate_media`, `browser_close` |
| JS | `browser_evaluate`, `browser_run_code_unsafe` (solo si el usuario lo pide) |

## Qué dejar en el cambio
`changes/<id>/atalaya-playwright/README.md` (URL, fecha, pasos, resultado esperado/obtenido, ficheros) y capturas.
Sin cookies, tokens ni cabeceras de autenticación (enmascara si aparecen en peticiones de red).

## Acciones con efecto
Enviar, guardar, borrar, emitir, pagar o subir ficheros: siempre con confirmación explícita del usuario, indicando
exactamente qué se pulsará y en qué entorno.
