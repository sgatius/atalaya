# Playwright (Atalaya) — `atalaya-playwright`

**Deja que tus agentes prueben el frontal en un navegador de verdad.** Navegan, hacen clic, rellenan formularios,
leen la consola y las peticiones de red y te devuelven lo que ven, para verificar un cambio de UI o reproducir un bug
sin que tengas que hacerlo a mano. Funciona sin instalar nada y, con la extensión Playwright MCP Bridge, en tu propio
navegador con tus sesiones y SSO.

Qué resuelve: cerrar el ciclo de QA de frontales dentro de Atalaya. Por debajo expone el servidor oficial
**Playwright MCP** (`@playwright/mcp`, versión fijada); las acciones peligrosas (p. ej. ejecutar código Playwright)
solo con confirmación.

## Funciona desde el minuto cero
Por defecto (`MODE=launch`) **no hay que instalar nada**: abre un Chrome propio de Playwright con un **perfil
persistente** (`~/.atalaya/atalaya-playwright-profile`), igual que el MCP de Playwright configurado en opencode. Inicias
sesión una vez en esa ventana y se conserva entre usos.

## Recomendado: instala la extensión Playwright MCP Bridge (mucho más cómodo)
Si instalas la extensión **Playwright MCP Bridge** en Chrome/Edge y pones `MODE=extension`, el agente abre el frontal
en **una pestaña nueva de tu navegador en curso**, con **tus cookies, sesiones y SSO**: no hay que volver a iniciar
sesión en un navegador aparte ni ir cambiando de ventana.

- Por qué hace falta: Playwright **no puede engancharse por sí solo a un navegador ya abierto**; la extensión es el
  puente. El MCP de opencode sin flags tampoco usa tu navegador: abre el suyo, por eso funcionaba sin extensión.
- Opcional: configura `EXTENSION_TOKEN` (lo muestra la extensión) para no aprobar la conexión cada vez.
- Alternativa sin extensión: `MODE=cdp` con Chrome arrancado con `--remote-debugging-port=9222` y `CDP_ENDPOINT`.

| Modo | Navegador | Tus cookies/sesiones | Requisito |
|---|---|---|---|
| launch (defecto) | Chrome propio de Playwright, perfil persistente | no (sesión propia que se conserva) | ninguno |
| extension (recomendado) | tu Chrome/Edge abierto, pestaña nueva | sí | extensión Playwright MCP Bridge |
| cdp | tu Chrome con depuración remota | sí | `--remote-debugging-port` + `CDP_ENDPOINT` |

## Requisitos
- Node ≥ 20.
- Modo `extension`: extensión **Playwright MCP Bridge** instalada en Chrome/Edge.
- Modo `cdp`: navegador arrancado con `--remote-debugging-port=9222`.
- Modo `launch` (defecto): nada; si falta el navegador, `npx playwright install chrome`.

## Configuración
Ver `PROMPT.md` (tabla completa). Lo esencial: `MODE` (launch | extension | cdp).

## Desarrollo
```bash
npm install && npm run build
node dist/index.js        # servidor MCP por stdio (modo launch)
node dist/index.js --test-connection
```
