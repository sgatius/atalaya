# Spec: Atalaya — copiloto de gestión de proyectos sobre Claude Enterprise

> **Es el documento de diseño, no la descripción de lo que hay.** Para eso: [README](README.md), [manual](docs/MANUAL.md) y
> [contrato de gestión](docs/contrato-gestion.md). Al 2026-12-08 **no existen** Excel (aparcado hasta hablarlo con la PM),
> economía, semáforo, comité, los agentes `pm-*` ni las vistas en el chat que aquí se proponen.
>
> **Estado:** borrador v0.3 (2026-12-02).
> - **Novedades:** cartera con grupos y programas (§5), niveles de integración con Claude Desktop (§3) y cómo se
>   alimenta la app (§4).
> - **Base:** revisión de `atalaya-main` v1.3.0.
> - **Nombre:** **Atalaya** (decidido el 2026-12-03). Hasta entonces se llamó «Atalaya PM», nombre de trabajo derivado de
>   Atalaya, que es otra aplicación. El icono (una atalaya con su luz) se genera con `installer/icon/generate-icon.mjs`.

## 1. Objetivo

Herramienta para los **project managers** con el mismo concepto que Atalaya: plugins MCP, pantallas propias,
memoria y agentes. Cambian dos cosas:

- **Motor:** Claude, con la licencia **Claude Enterprise** y la app que ya tienen los PM (Claude Desktop). Sin API
  key.
- **Dominio:** la gestión de una **cartera de proyectos agrupados**, no el código. Incluye Jira, riesgos, informes,
  economía, recursos y Excel.

Principios:

- **Local-first:** todo corre en el portátil del PM.
- **Los números los calcula la app y Claude redacta, analiza y propone:** las cifras son deterministas y auditables, y
  Claude las obtiene de la app, no se las inventa.
- **Nada se escribe en un sistema externo sin confirmación:** Jira, SharePoint y Excel del cliente.
- **Lo que propone la IA queda como «propuesto»** hasta que el PM lo acepta.
- **Los plugins son los mismos para la IA y para las pantallas.**

## 2. Qué se reaprovecha de atalaya-main

### 2.1 Piezas del núcleo

| Pieza de Atalaya | En Atalaya | Esfuerzo |
|---|---|---|
| `market/*`: 7 plugins MCP con pantalla HTTP propia | Se copian **todos** con el mismo manifest `atalaya-plugin.json` (ver 2.2) | Bajo |
| `tools/plugins.mjs`, `plugin-catalog.mjs`, `plugin-validate.mjs`, `secrets.mjs` | Igual: market, instalar, configurar, secretos en `.env`, probar y activar | Bajo |
| `dashboard/server/plugin-ui.mjs` (pantallas de plugin en iframe) | Igual | Nulo |
| Carcasa del dashboard: React+Vite, temas, layout y vistas Plugins, Memoria, Documentos, Ayuda y Actualizaciones | App visual de Atalaya | Medio |
| Vista **Ejecuciones** (árbol de sesiones con herramientas) | Vista **Actividad**, alimentada por eventos (§4.3) | Medio |
| Vista **Seguimiento** (bandeja «Pendiente de ti») | **Mi semana** (§6.2) | Medio |
| `dashboard/server/opencode.mjs` (`OpenCodeBridge`), vista Pendientes | Solo en el nivel 3 (§3.2). En los niveles 1 y 2, el chat, los permisos y las preguntas los gestiona Claude Desktop | — |
| `.opencode/plugins/atalaya`: tools `memory_*`, `atalaya_*` | Servidor MCP `pm-core` (§6.5) | Medio |
| `.opencode/agents`, `.opencode/skills`, `AGENTS.md` | `.claude/agents`, `.claude/skills`, `CLAUDE.md` en la carpeta de trabajo (nivel 2), más skills de organización (nivel 1) | Medio |
| `agent-memory/` (notas Markdown + índice FTS con `node:sqlite`) | Conocimiento con ámbito cartera, grupo o proyecto (§5.6) | Bajo |
| `installer/` (Windows, sin administrador) | Instala la app y la extensión; comprueba Node y Git | Bajo |
| `teamSync` (git del equipo) | Fase 3 | — |

**Se descarta** lo que es de software factory: Código, ramas y worktrees, `core-git`, QA y revisión, toolbox,
entorno (`env/`), descubrimiento de repos y specs de código.

### 2.2 Plugins (todos)

Los plugins ya son **servidores MCP estándar por stdio** (`@modelcontextprotocol/sdk`) más una pantalla HTTP opcional
(`--ui`). Solo hay que renombrar la raíz (`--atalaya-root` → `--app-root`, `.atalaya/` → `.pm/`) y resolver estos puntos de
acoplamiento:

| Plugin | Para qué le sirve a un PM | Acoplamiento a Atalaya que hay que adaptar |
|---|---|---|
| **jira**: 40 tools; pantalla con espejo Markdown, backlog, tablero y reglas de generación | Núcleo: tableros, issues, comentarios, sprints, crear y editar | `atalaya change new` (`src/gestion.ts`); «Cambio con IA» vía `/api/ai-change` y `ATALAYA_DASHBOARD_URL` (`src/http.ts`) pasa a «Pedir a Claude» (§3.4); rutas `.atalaya/jira` y `config/jira/rules` |
| **onedrive** (OneDrive, SharePoint y Teams con cookies SSO, sin registro de app) | Excel y documentos del cliente en SharePoint | `onedrive_atalaya_add/update/linked` pasan a «Documentos del nodo» |
| **atalaya-notes** | Notas y actas de reunión | Ninguno (renombrar a «Notas») |
| **excalidraw** | Diagramas: organigrama, arquitectura y roadmap visual | Mínimo |
| **figma** | Revisar diseños con el cliente | `figma_dump_to_change` |
| **jenkins** | Estado de builds y despliegues para el informe | Ninguno |
| **atalaya-playwright** | Automatizar portales sin API (imputaciones, herramientas del cliente) | Mínimo |
| **excel** (nuevo) | §8 | — |

**Login de Jira:** se copia tal cual.

1. Playwright abre Chrome o Edge y el usuario hace el SSO corporativo.
2. El plugin captura la cookie `tenant.session.token` y comprueba `/rest/api/3/myself`, que también cubre el MFA de
   step-up.
3. Guarda la sesión con permisos 0600 en `<carpeta>/.pm/jira/.session.json`. La comparten el chat, la pestaña Code y
   la app.

Si el SSO falla, queda el pegado manual de la cookie.

**API de datos que ya existe:** la pantalla de Jira expone una API HTTP local que la app puede reutilizar para
sincronizar sin IA:

- `/api/session`, `/api/login`;
- `/api/projects`, `/api/boards`;
- `/api/backlog` (filtros y JQL);
- `/api/people`, `/api/issue`;
- `/api/filters`, `/api/notifications`;
- `/api/sprint/move`, `/api/rank`.

Para las métricas hay que añadir sprints cerrados con lo comprometido y lo completado.

**Multi-instancia (necesario por §5.3):** un PM trabaja con el Jira de tu empresa y con el de cada cliente. El plugin pasa de
una `BASE_URL` a **varias conexiones con nombre**, cada una con su sesión SSO. Es un cambio acotado en `config.ts`,
`session.ts` y el selector de la pantalla.

## 3. Motor y sesiones: cómo trabajan juntas la app y Claude

### 3.1 Lo verificado (2026-12-02)

| Hecho | Fuente |
|---|---|
| Los PM tienen **Claude Desktop** (aquí, 6.28899.6.0) con Chat, Cowork y pestaña Code. Las **extensiones están permitidas** en la empresa | Este equipo; confirmado por el usuario |
| Las conversaciones del **Chat y de Cowork** viven en la cuenta de Claude (nube). En local, Desktop solo guarda metadatos: tareas programadas y el plugin de skills de la organización en formato `.claude-plugin`. **No hay API documentada** para que otra app las lea o les envíe mensajes | Este equipo + documentación |
| Las extensiones `.mcpb` se instalan con un clic y traen Node integrado. Los secretos de `user_config` se cifran en el Administrador de credenciales de Windows. El admin las publica para la organización | Help Center «local MCP servers», spec MCPB 0.3 |
| La **pestaña Code** es Claude Code en local sobre una carpeta. Carga `CLAUDE.md`, `.mcp.json`, skills y **hooks** del proyecto | Docs de Claude Code (desktop) |
| **Hooks:** hay eventos `SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `SubagentStart/Stop`, `Stop` y `SessionEnd`, entre otros. Hay tipos `command` y **`http`**, que envía el JSON del evento por POST a una URL. Se definen en `.claude/settings.json` del proyecto o en un plugin | Docs de hooks |
| Las **transcripciones** de Code están en `~/.claude/projects/<carpeta>/<sesión>.jsonl`. Su formato es **interno** y cambia entre versiones, así que solo sirven como respaldo. Las sesiones se reanudan por id | Docs de sesiones |
| El Claude Code integrado en Desktop, ejecutado fuera de la app, devuelve `loggedIn: false` | Este equipo |
| *Sampling* MCP en Desktop (que una tool pida a Claude una respuesta) | **No confirmado; no se usa** |

### 3.2 Tres niveles de integración

| | **Nivel 1:** Chat y Cowork + extensión | **Nivel 2:** pestaña Code sobre la carpeta Atalaya | **Nivel 3:** motor dentro de la app |
|---|---|---|---|
| **Para quién** | Todos los PM | El PM que trabaja a fondo con la IA (licencia con Claude Code) | Opcional, tras confirmar la política |
| **Dónde se conversa** | Claude Desktop | Claude Desktop, pestaña Code | En la app, como en Atalaya |
| **Qué ve la app** | Cada llamada a nuestras herramientas y todo lo que Claude guarda | Además, **las sesiones completas en vivo** por hooks: petición, herramientas, subagentes, fin de turno, con su id | Todo: chat en streaming, aprobaciones e historial |
| **Lanzar desde la app** | Preparar la petición y llevarla a Desktop (§3.4) | Igual | Sí, directamente |
| **Agentes y skills** | Skills de organización, prompts MCP e `instructions` de la pasarela | `.claude/agents` y `.claude/skills` de la carpeta (lo más parecido a Atalaya con OpenCode) | Como el nivel 2 |
| **Requisitos** | Extensión «Atalaya» | Licencia con pestaña Code | `claude auth login` aparte y confirmar con Anthropic el uso del login de claude.ai desde una app propia (nota del Agent SDK) |

### 3.3 Recomendación

- **Desde el principio: niveles 1 y 2.** Usan las mismas piezas (pasarela MCP + hooks → registro de eventos) y ninguno
  tiene duda de política.
- **Nivel 3 como módulo opcional** detrás de una interfaz `Engine`. Como la vista Actividad ya se alimenta de eventos,
  añadirlo solo supone una fuente de eventos más y una caja de texto. Si la empresa consiguiera API key, o Claude en Bedrock,
  Vertex o Foundry, este nivel sería directo.

### 3.4 De la app a Claude

- **Botón «Pedir a Claude»:** está en una issue, en un riesgo, en un nodo o en el informe. Monta la petición con su
  contexto (nodo, claves de Jira, ficheros), la copia y abre Claude Desktop. Hay que comprobar en la fase 0 si existe
  un enlace profundo que deje el texto ya escrito.
- **Peticiones recurrentes:** las ponen los prompts MCP de `pm-core` en el menú de Claude («Informe semanal de…»,
  «Revisar riesgos de…»). La app solo recuerda cuándo tocan.
- **Propuestas de la IA:** riesgos, acciones o cambios de issue llegan a la app como «propuestos» y se aceptan o
  rechazan allí (§4.2).

### 3.5 Descartado

Automatizar claude.ai en el navegador: frágil y contra los términos de uso. OpenCode: lo excluye el requisito.

## 4. Cómo se alimenta la app

### 4.1 Cuatro fuentes y un solo almacén (la carpeta de trabajo)

| Fuente | Qué aporta | ¿Necesita IA? |
|---|---|---|
| **Sincronizador de la app** | Jira de cada nodo (§5.3), cada N minutos y bajo demanda, por la API de la pantalla del plugin. Calcula métricas y guarda una **foto semanal** (§6.4). Importa Excel/CSV de horas y presupuesto con mapeos guardados. Trae documentos de OneDrive/SharePoint | No |
| **El PM en la app** | Fichas, RAID, hitos, equipo y economía, con edición en tabla tipo hoja | No |
| **Claude, vía `pm-core`** (cualquier nivel) | Elementos estructurados: riesgos detectados, acciones de un acta, borrador de informe, CR, decisiones y notas de conocimiento. Llevan `origen: ia` y, si hay sesión, su id | Sí |
| **Registro de eventos** | Qué ha hecho la IA, cuándo y sobre qué nodo (§4.3) | — |

### 4.2 Ciclo de lo que escribe la IA

`propuesto` → (el PM revisa en la app o en el chat) → `aceptado` | `rechazado`.

- **Visibilidad:** lo propuesto se ve marcado con la insignia «IA» y no cuenta en informes ni agregados hasta que se
  acepta.
- **Escrituras externas (Jira, SharePoint, Excel del usuario):** siguen el patrón de dos pasos de Atalaya, previsualizar
  con un plan y aplicar con un `planId` confirmado.

### 4.3 Registro de eventos

`.pm/eventos/AAAA-MM-DD.jsonl` es un fichero de solo añadir: funciona aunque la app esté cerrada, y si está abierta
la avisa en vivo. Lo alimentan:

- **La pasarela MCP (niveles 1, 2 y 3):** una línea por llamada, con la herramienta, sus parámetros resumidos (sin
  secretos), el nodo, la duración y si fue bien o mal. En el nivel 1 MCP no recibe el id de la conversación, así que
  la actividad se agrupa por nodo y por tiempo.
- **Los hooks del nivel 2:** `.claude/settings.json` de la carpeta llama a `node bin/pm hook`, que escribe el evento
  y avisa a la app. Envía `SessionStart`, `UserPromptSubmit`, `PostToolUse`, `SubagentStart/Stop`, `Stop` y
  `SessionEnd` con `session_id`. Con eso, la vista Actividad reconstruye cada sesión como la vista Ejecuciones de
  Atalaya.
- **El stream del motor (nivel 3).**

**Vista Actividad:** por nodo o por sesión; «qué ha hecho la IA hoy»; enlaces a lo que creó o modificó.

## 5. Cartera: grupos y proyectos

### 5.1 Modelo

La cartera es un **árbol de nodos** de dos tipos:

- **Grupo:** contenedor del que se **hereda** configuración y que **agrega** los datos de sus hijos. Puede ser un
  programa, un cliente o una cuenta. Los grupos se pueden anidar.
- **Proyecto:** la unidad que se gestiona, con plan, hitos, equipo, economía, RAID propio y ámbito de Jira.

```
Mi cartera
├─ PROGRAMA ALFA                grupo · cliente ALFA · programa de rollouts
│  ├─ NORTE                  proyecto · rollout · T&M
│  ├─ SUR                   proyecto · rollout · precio cerrado
│  └─ ESTE                     proyecto · rollout · arranque Q1
└─ INDEPENDIENTE                    proyecto suelto (puede pasar a grupo si crece)
```

- **Proyectos sueltos:** un proyecto puede estar en la raíz.
- **De proyecto a grupo:** un proyecto se convierte en grupo cuando se divide, y el proyecto original pasa a ser su
  primer hijo.
- **Identificadores:** cada nodo tiene un **id estable**, independiente del nombre y de la carpeta. Mover o
  renombrar no rompe referencias (dependencias, riesgos compartidos, eventos).
- **Profundidad:** no hay límite técnico; la interfaz está pensada para tres niveles (cliente → programa → proyecto).

### 5.2 Herencia del grupo a sus hijos

Cada dato se define en el grupo y el hijo lo puede sobrescribir:

| Dato | Ejemplo en PROGRAMA ALFA |
|---|---|
| Cliente y contactos (sponsor, PMO del cliente) | ALFA |
| Conexión Jira y proyecto Jira base | Jira del cliente, proyecto `ALFA` |
| Calendario de rituales | Seguimiento semanal los martes y comité el último jueves de mes |
| Plantillas (informe, RAID, Excel) y destinatarios | Plantilla de informe ALFA |
| Perfiles y tarifas | Tarifas del contrato marco |
| Umbrales de alerta | Presupuesto al 80 % o riesgo crítico sin acción en 7 días |
| Equipo común | Arquitecto y QA compartidos entre países |
| Carpeta raíz de SharePoint | `/sites/ALFA/Proyectos` |

### 5.3 Ámbito de Jira por nodo

- **Caso real: reparto por épicas.** ALFA es un proyecto de Jira y cada país es una o varias **épicas**:
  - **Ámbito de un proyecto:** su lista de épicas, con sus historias, tareas y subtareas.
  - **Ámbito del grupo:** el proyecto Jira completo.
  - **Transversales:** las épicas que no están asignadas a ningún hijo.
  - **Encaje con el plugin:** el espejo de Jira ya se organiza por épicas, así que encaja tal cual.
- **Formas de definir la parte de un proyecto:**
  - **`epicas`** (por defecto): por ejemplo `["ALFA-12", "ALFA-40"]`;
  - **`jql`**: por componente, etiqueta o campo «País»;
  - **proyecto y tablero propios.**
- **Asistente de mapeo:** la app lista las épicas del proyecto Jira del grupo, el PM las arrastra a cada país y la app
  propone el reparto por el nombre de la épica.
- **Sin clasificar:** las épicas o issues sin épica que no caen en ningún hijo van a una bandeja «sin clasificar»
  (higiene del backlog).

### 5.4 Agregación en los grupos

| Qué | Cómo se agrega |
|---|---|
| **Estado RAG** | Por defecto, el peor de los hijos; se puede configurar ponderado por presupuesto. **Siempre explica el porqué**, por ejemplo «Ámbar por SUR: plazo» |
| **Economía** | Suma de presupuesto, real y EAC; margen ponderado; desglose por hijo |
| **Hitos** | Cronograma combinado con un carril por país y comparación de fases equivalentes entre rollouts |
| **RAID** | Los transversales del grupo más los de los hijos, con filtro. Un riesgo o una dependencia puede afectar a **varios** proyectos |
| **Jira** | Métricas por hijo y totales |
| **Equipo** | Personas compartidas entre proyectos, con **conflictos de capacidad** (Juan al 60 % en NORTE y al 70 % en SUR) |
| **Informe de programa** | Resumen ejecutivo del grupo, una sección por proyecto y los temas transversales |

### 5.5 Operaciones

- **Organizar:** crear grupo, mover nodos arrastrando, convertir un proyecto en grupo, archivar.
- **Crear a partir de otro (rollouts):** ESTE se crea desde NORTE. Se copian los hitos con las fechas
  desplazadas, la estructura de Jira, el RAID típico, los rituales y las plantillas. No se copian los datos reales.
- **Dependencias entre proyectos:** por ejemplo, ESTE depende de la release 2 de NORTE. Si la fecha de origen se
  mueve, la app avisa.
- **Vistas sin mover nada:** agrupar o filtrar por cliente, estado RAG, tipo de contrato, país, fase o etiquetas
  libres.
- **Traspaso:** exportar un nodo completo (ficha, RAID, decisiones, informes, conocimiento) para entregárselo a otro
  PM.

### 5.6 Conocimiento y confidencialidad por ámbito

- **Ámbito de las notas:** cartera, grupo o proyecto. Lo aprendido en NORTE con ámbito ALFA lo encuentra después
  ESTE.
- **Lecciones aprendidas:** las del cierre de un proyecto suben al grupo.
- **Separación por cliente:** las búsquedas y el contexto que `pm-core` da a Claude se limitan al ámbito pedido. Al
  preguntar por ALFA no aparece nada de INDEPENDIENTE.

### 5.7 En el chat

- **Nombres:** `pm-core` resuelve nombres y alias («Alfa», «Nor») y sus tools aceptan `incluirHijos`.
- **Ejemplo:** «¿Cómo va ALFA?» devuelve el agregado con el detalle por país y la explicación del semáforo.
- **Nodo activo:** `pm_contexto` devuelve el nodo que el PM tiene abierto en la app, para que «este proyecto»
  funcione en el chat.

## 6. Producto: qué necesita el PM y qué le damos

### 6.1 Ciclo de vida

| Etapa | Qué hace el PM | Qué aporta Atalaya |
|---|---|---|
| **Arranque** | Charter, plan, equipo, Jira, rituales | Crear desde plantilla o desde un proyecto hermano, asistente de mapeo de Jira, línea base de hitos |
| **Semana a semana** | Seguimiento, riesgos, informe, reuniones | Mi semana, métricas, RAID con propuestas de la IA, informe en minutos, actas que se convierten en acciones |
| **Mes a mes** | Comité, cierre económico, forecast | Paquete de comité (PPT + Excel aatalaya), forecast y desviaciones |
| **Cambios** | CR | Registro, impacto en plazo y coste, redacción |
| **Cierre** | Aceptación, lecciones aprendidas, cierre económico | Checklist de cierre y lecciones a la memoria del grupo |

### 6.2 Mi semana (pantalla de inicio)

Bandeja de **lo que requiere atención** en toda la cartera, agrupada por nodo:

- hitos en los próximos 14 días;
- riesgos vencidos o sin acción;
- acciones atrasadas;
- issues bloqueadas o estancadas;
- sprint en riesgo;
- informes que tocan según los rituales;
- novedades de Jira desde la última visita;
- **propuestas de la IA pendientes de aceptar**;
- desviaciones económicas.

Cada elemento lleva el botón «Pedir a Claude» con su contexto.

### 6.3 Módulos

| Módulo | Qué hace | Fase |
|---|---|---|
| **Cartera** | Árbol de grupos y proyectos, herencia, agregación, vistas, mover y archivar (§5) | MVP |
| **Mi semana** | §6.2 | MVP |
| **Ficha del nodo** | Cliente, contrato, fechas, presupuesto, equipo, enlaces y ámbito de Jira | MVP |
| **Jira** (plugin) | Tableros a los que tiene acceso el usuario, backlog, sprint, detalle, comentarios, crear y editar; multi-instancia | MVP |
| **Métricas de entrega** | Velocidad, burndown y burnup, predictibilidad, lead y cycle time, bugs y envejecimiento, por nodo y agregadas | MVP |
| **Fotos semanales** | Histórico para tendencias y «qué ha cambiado desde la semana pasada» | MVP |
| **RAID + decisiones** | Riesgos, acciones, incidencias, dependencias y decisiones (fecha, quién, por qué); transversales del grupo; propuestas de la IA | MVP |
| **Informes** | De proyecto y **de programa**; Claude redacta el borrador con los datos de la app; exporta a Excel, Word, PPT o correo | MVP |
| **Excel** | Exportar, importar y trabajar libros con IA (§8) | MVP |
| **Actas** (plugin Notas) | Acta → acciones al RAID y a Jira, con confirmación | MVP |
| **Actividad** | §4.3 | MVP |
| **Economía** | Presupuesto, horas (importadas), EAC/ETC, margen, forecast mensual y facturación por hitos o T&M | Fase 2 |
| **Recursos** | Asignaciones % por persona y semana, capacidad compartida entre proyectos, heatmap | Fase 2 |
| **Plantillas de proyecto** | Rollout, evolutivo ágil, mantenimiento/AMS (SLA de Jira Service Management), precio cerrado o T&M | Fase 2 |
| **Dependencias y línea base** | Entre proyectos; plan inicial frente a actual | Fase 2 |
| **Cambios de alcance (CR)** | Registro, impacto y redacción | Fase 2 |
| **Comité** | Presentación generada a partir del informe y las métricas | Fase 2 |
| **Vistas en el chat** | MCP Apps: tablero, RAID o semáforo de un grupo como widgets dentro de Claude Desktop | Fase 2 |
| **Rituales automáticos** | Tareas programadas (Cowork o pestaña Code) que dejan el borrador del informe antes de la reunión | Fase 3 |
| **Vista de dirección** | Varias carteras y PM | Fase 3 |

### 6.4 Mejoras sobre la forma actual de trabajar (Excel + Jira + PPT)

- **Historia:** Jira solo da el presente. Las fotos semanales y la línea base permiten tendencias, desviaciones y «qué
  ha cambiado».
- **Higiene del backlog:** issues sin estimar, sin épica, sin responsable, estancadas más de N días o fuera del ámbito
  de cualquier proyecto.
- **Decisiones con memoria:** «¿Por qué se retrasó Este?» se responde con las decisiones y los riesgos fechados,
  citando la fuente.
- **Respuestas rápidas con fuente:** «¿Cuándo sale Este?» devuelve la fecha, el hito, su confianza y los riesgos
  que la amenazan.
- **Informe consolidado** de un programa de varios países en un solo paso, en lugar de copiar y pegar tres informes.
- **Rollouts:** cada país nuevo arranca con lo aprendido en los anteriores.
- **Capacidad real:** las personas compartidas entre proyectos se ven juntas.

### 6.5 Herramientas de `pm-core`

Sustituye a las tools `memory_*` y `atalaya_*` de Atalaya:

- **Cartera:** `pm_cartera` (árbol), `pm_nodo` (leer la ficha con lo heredado), `pm_contexto` (nodo activo en la
  app).
- **Estado y métricas:** `pm_estado` (RAG con explicación, `incluirHijos`), `pm_metricas` (calculadas por la app),
  `pm_novedades` (desde la última foto).
- **RAID y planificación:** `pm_raid` (listar y proponer), `pm_decision` (registrar), `pm_hitos`.
- **Informes:** `pm_informe` (datos del informe, guardar borrador y exportar).
- **Conocimiento:** `pm_buscar` y `pm_guardar_nota` (con ámbito).
- **Excel y app:** `pm_exportar_excel`, `pm_abrir_app` (arranca la app si no está en marcha y la abre en el navegador, o la ficha de un nodo; hecho).
- **Trabajo, en cualquier sistema de gestión (hecho, §14):** `pm_conexiones`, `pm_trabajo_buscar`, `_detalle`,
  `_crear`, `_actualizar`, `_comentar`, `_estados`, `_cambiar_estado`, `_iteraciones` y `pm_campos`. Resuelven el nodo,
  eligen el plugin del sistema de su conexión y hablan el modelo común. `pm_campos` traduce los nombres que da el PM
  (Producto, Equipo, Aplicación, Id proyecto, País / Entidad…) a ids nativos con el catálogo del contenedor
  (`config/sistemas/<conexión>/<contenedor>.json`; hay uno de PRJA, sacado de PRJA-5457 con `editmeta` y
  `createmeta`, y su ejemplo en `config/ejemplo/`). Las instrucciones de la pasarela, `CLAUDE.md` y
  la skill `campos-personalizados` obligan a usarlas.

Prompts MCP: «Informe semanal», «Informe de programa», «Revisar riesgos», «Preparar comité», «Acta a acciones».

### 6.6 Agentes y skills

- **Nivel 2**, en `.claude/` de la carpeta de trabajo:
  - **Agentes:** `pm-orquestador`, `pm-informes`, `pm-riesgos`, `pm-economia`, `pm-planificacion` y `plugin-<id>`.
  - **Skills:** `informe-estado`, `raid`, `evm`, `excel-plantillas` y las de los plugins.
- **Nivel 1:** las mismas skills como skills de organización, y el uso de las herramientas en las `instructions` de la
  pasarela.

## 7. Arquitectura

```
┌──────────────────────── Claude Desktop (licencia Enterprise de la empresa) ────────────────────────┐
│  Chat / Cowork  (nivel 1)                     Pestaña Code sobre la carpeta  (nivel 2)       │
│     │ skills de organización                     │ CLAUDE.md · .claude/agents · skills       │
│     │ extensión «Atalaya» (.mcpb)                │ .mcp.json          │ hooks → bin/pm hook  │
└─────┼────────────────────────────────────────────┼────────────────────┼──────────────────────┘
      ▼                                            ▼                    │
┌──────────── pasarela MCP Atalaya ───────────────────┐                 │
│ pm-core · jira · excel · onedrive · notas · …       │  (solo plugins activos en la app;
│ registra cada llamada en .pm/eventos/                │   list_changed al activar)
└──────────────────────┬───────────────────────────────┘                 │
                       ▼                                                 ▼
          ┌──────────────── carpeta de trabajo (Atalaya/) ────────────────────────────────┐
          │ cartera/ (nodos)  conocimiento/  plugins/  templates/  .pm/ (eventos, fotos,  │
          │ sesiones SSO, espejo Jira)  .env                                              │
          └───────────────────────────────▲──────────────────────────────────────────────┘
                                          │
┌───────────────── app Atalaya · http://127.0.0.1:4810 ───────────────────────────────────────┐
│ Mi semana · Cartera · Nodo (ficha, Jira, métricas, RAID, informes) · Excel · Actividad       │
│ Plugins (market, config, secretos, activar) · pantallas de plugin en iframe                  │
│ Sincronizador (Jira por nodo, fotos semanales, importaciones) · [nivel 3: Engine opcional]   │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
```

### 7.1 La pasarela

- **Configuración:** una extensión `.mcpb` con un solo campo `user_config` de tipo `directory`, la carpeta de
  trabajo. En el nivel 2 la misma pasarela se declara en `.mcp.json`.
- **Arranque:** lanza `pm-core` y los MCP de los plugins activos (`plugins/<id>`, con sus secretos de `.env` vía
  `childEnv`, como `atalaya plugin run`).
- **Tools:** reexpone las tools de esos MCP con su prefijo.
- **Cambios en la app:** al activar o desactivar un plugin, emite `tools/list_changed`, sin reinicios.
- **A vigilar:** el número de tools (Jira 40, OneDrive 21, Jenkins 21, Playwright 25). Solo se exponen los plugins
  activos y, si hace falta, se agrupan por perfil.

## 8. Excel

1. **Exportar** cualquier vista con ExcelJS y **plantillas corporativas** (`templates/excel/`): RAID, informe de
   proyecto y de programa, plan de recursos y seguimiento económico. Incluyen estilos, fórmulas, formato condicional,
   validaciones y tablas.
2. **Importar** Excel existentes. Claude propone cómo encajan las columnas la primera vez y el PM revisa la
   previsualización. El mapeo se guarda para que las importaciones siguientes sean deterministas.
3. **Trabajar el Excel con IA** con el plugin nuevo **`excel`** (MCP + pantalla):
   - **Tools:** `excel_describe`, `excel_read_range`, `excel_write_range`, `excel_add_sheet`,
     `excel_apply_template`, `excel_add_table`, `excel_conditional_format` y `excel_from_jql`.
   - **Dónde trabaja:** sobre ficheros locales, o de SharePoint y OneDrive con el plugin `onedrive`.
   - **Confirmación:** escribir se hace siempre en dos pasos, previsualizar y aplicar.
4. **Limitación conocida:** ExcelJS **pierde gráficos y tablas dinámicas** al reescribir un libro existente.
   - **Libros generados por la app:** gráficos como imagen.
   - **Libros del usuario con gráficos:** se escribe en una copia o en una hoja nueva, y se avisa.
   - **En fase 1:** prueba técnica de edición conservando el resto del fichero (manipulación directa del OOXML).
   - **En fase 2:** edición en vivo en Excel Online (Microsoft Graph) a través del plugin `onedrive`.
5. Si la empresa tiene habilitado el **complemento de Claude para Excel**, es la vía directa para pedirle cosas a la IA
   *dentro* de Excel. Atalaya no compite con él: prepara los datos, las plantillas y el contexto.

## 9. Datos

```
Atalaya/                                   (por defecto %USERPROFILE%\Atalaya)
├─ cartera/
│  ├─ programa-alfa/
│  │  ├─ _nodo.json                       tipo: grupo · id · herencia · ámbito Jira · rituales
│  │  ├─ raid.json  decisiones.json       transversales del programa
│  │  ├─ informes/
│  │  ├─ norte/
│  │  │  ├─ _nodo.json                    tipo: proyecto
│  │  │  ├─ raid.json  hitos.json  equipo.json  economia.json  decisiones.json
│  │  │  └─ informes/  actas/  documentos/
│  │  ├─ sur/ …
│  │  └─ este/ …
│  └─ independiente/
│     └─ _nodo.json …
├─ conocimiento/                          notas Markdown con ámbito (cartera | grupo | proyecto)
├─ templates/  plugins/
├─ CLAUDE.md  .claude/  .mcp.json         nivel 2: agentes, skills, hooks, pasarela
└─ .pm/                                   eventos/, fotos/, sesiones SSO, espejo de Jira, índice SQLite
   .env                                   secretos (0600, solo tools/secrets.mjs)
```

- **Formato:** ficheros JSON y Markdown legibles. El índice SQLite (`node:sqlite`) se regenera a partir de ellos.
- **Referencias:** entre nodos se hacen siempre por id (§5.1).
- **Datos de cliente:** no salen del equipo salvo hacia Claude (licencia Enterprise) y hacia los sistemas conectados.
- **Sincronización de equipo (fase 3):** git (como el `teamSync` de Atalaya) o una carpeta de SharePoint.

## 10. Fases

1. **Fase 0, esqueleto y prueba de concepto.**
   - **Qué incluye:**
     - carcasa de la app con el sistema de plugins y los 7 plugins copiados;
     - pasarela + `pm-core` mínimo (cartera con grupos, solo lectura) empaquetados como extensión;
     - registro de eventos y vista Actividad;
     - carpeta de trabajo con `.claude/` y hooks.
   - **Hitos:**
     - en el chat de Claude Desktop, «conéctame a Jira y enséñame mis tableros» funciona con el SSO;
     - esa actividad aparece en la app;
     - una sesión de la pestaña Code se ve en vivo en la app.
   - **Qué hay que comprobar:**
     - el SSO lanzado desde la extensión;
     - `list_changed`;
     - las tools en Cowork;
     - los agentes en la pestaña Code;
     - el enlace profundo a Desktop.
2. **Fase 1, MVP:**
   - cartera con grupos completa (herencia, ámbito de Jira, agregación, vistas);
   - Mi semana;
   - Jira multi-instancia;
   - métricas y fotos semanales;
   - RAID y decisiones con propuestas de la IA;
   - informes de proyecto y de programa;
   - Excel (exportar e importar);
   - actas;
   - skills de organización.
3. **Fase 2:** economía y forecast, recursos compartidos, plantillas de proyecto y «crear desde otro», dependencias y
   línea base, CR, comité, MCP Apps y Excel Online.
4. **Fase 3:** rituales automáticos, vista de dirección, sincronización de equipo y nivel 3 (motor en la app) si se
   aprueba.

## 10 bis. Instalación, manual y tutorial (añadido 2026-12-02)

- **Instalador de doble clic:** `Instalar Atalaya.cmd` lanza `installer/windows/Instalar-Atalaya.ps1` (PowerShell
  visible, sin administrador). Hace 7 pasos:
  1. Node.js ≥ 22.13 (con winget, solo para el usuario, si falta) y comprobación de Claude Desktop.
  2. Copia a `%USERPROFILE%\Atalaya` conservando los datos del PM.
  3. `npm ci` y la web.
  4. Plugins básicos (`pm plugin ensure jira atalaya-notes`).
  5. Extensión `.mcpb` con la carpeta ya rellenada.
  6. Accesos en el Escritorio y en el menú Inicio.
  7. Abrir la app y la instalación de la extensión.
- **Actualizar** es volver a ejecutarlo; los datos se conservan.
- **Registro** en `%LOCALAPPDATA%\Atalaya\instalador`. Códigos de salida: 0 / 2 / 3, como en Atalaya.
- **Manual de usuario:** `docs/MANUAL.md`, de la instalación al día a día y las preguntas frecuentes. La app lo
  muestra en Ayuda → Manual.
- **Tutorial**, como las lecciones de Atalaya:
  - **Bienvenida** la primera vez.
  - **Seis lecciones** con diagrama animado paso a paso: cómo encaja todo, cartera, Jira por épicas, chat o Code,
    actividad y plugins.
  - **«Primeros pasos»** en Inicio, que se marcan solos a partir del estado real: extensión usada, cartera, Jira
    activo, sesión SSO, primera pregunta y sesión de la pestaña Code.

## 11. Decisiones

### 11.1 Tomadas (2026-12-02)

| Decisión | Consecuencia |
|---|---|
| Las extensiones de Claude Desktop están permitidas en la empresa | Nivel 1 viable |
| Los PM tienen la pestaña Code | Nivel 2 desde la fase 0 |
| Un programa como ALFA se reparte en Jira **por épicas** | El ámbito por defecto de un proyecto es su lista de épicas (§5.3) |
| Horas y costes salen **de un Excel** | Importador de Excel con mapeo guardado (§8.2), base del módulo Economía |
| Manual, tutorial e instalador de doble clic | §10 bis |
| Eliminar con papelera y cartera de ejemplo marcada | §12.1 |
| Conexión con Claude Desktop: A (configuración MCP) por defecto, B (extensión, también publicada por el admin) y C (pestaña Code) | §13 |
| Nombre **Atalaya** e icono propio | Carpeta `%USERPROFILE%\Atalaya`, «Instalar Atalaya.cmd», acceso «Atalaya», servidor MCP `atalaya`, variables `ATALAYA_*` |

### 11.2 Abiertas

1. **Nivel 3:** preguntar al admin de Claude Enterprise, o a Anthropic, si una app interna puede usar Claude Code con
   el login de cada empleado.
2. **Instancias de Jira** que se usan: la empresa y clientes.
3. **Ejemplos reales:**
   - el Excel de horas y costes;
   - las plantillas de informe de proyecto y de programa;
   - el RAID.

## 12. Estado de la fase 0 (2026-12-02)

### 12.1 Hecho y probado en local

| Pieza | Cómo se ha probado |
|---|---|
| Pasarela MCP + `pm-core` (cartera) + registro de eventos | Prueba automática con plugin de prueba: tools, eventos, `list_changed` al desactivar. Prueba de humo con el plugin **Jira real**: 44 tools, conexión en 0,6 s, sin llamar a Jira |
| Cartera con grupos | Pruebas automáticas: herencia, ámbito por épicas, sin clasificar, crear, editar, mover, errores. Probada también desde la web (editar épicas de NORTE) |
| Eliminar, papelera y cartera de ejemplo | Pruebas automáticas. Eliminar mueve a `.pm/papelera/` y un grupo con contenido exige confirmación. Restaurar vuelve a su grupo, o a la raíz, y no duplica ids. La cartera de ejemplo lleva `ejemplo: true` (también se lo dice `pm-core` a Claude). «Vaciar» conserva lo del PM. Crear el ejemplo no pisa ids reales |
| Hooks de la pestaña Code | Eventos de ejemplo por stdin. Pruebas automáticas, incluida la lectura de la última respuesta en la transcripción |
| App (API + web) | `curl`: API y protecciones de Host y Origin. Navegador: bienvenida, tutorial, cartera, plugins, manual y actividad en directo |
| Extensión `.mcpb` | `mcpb validate/pack`. Desempaquetada y lanzada como lo haría Claude Desktop, desde varios directorios: responde con las tools |
| Instalador | `-SoloComprobar`; instalación completa en carpeta temporal (23 s, código 0); reinstalación encima como actualización, conservando la cartera |
| Núcleo de plugins (de Atalaya) | Sus pruebas: 28 pasan. Las 9 de funciones exclusivas de Atalaya se omiten con la marca «[solo Atalaya]» |

### 12.2 Pendiente de comprobar en Claude Desktop

Requiere al PM y su cuenta:

1. Instalar `dist/atalaya.mcpb` en Claude Desktop y que el chat vea las tools («¿Qué proyectos llevo en Atalaya?»).
2. `jira_login` lanzado desde la extensión abre Chrome o Edge para el SSO. Claude Desktop es una app MSIX; su proceso
   hijo debe poder abrir el navegador.
3. `tools/list_changed`: al activar un plugin en la app, Claude Desktop lo ve sin reiniciar (en el chat y en Cowork).
4. **Pestaña Code** sobre la carpeta:
   - aprobar `.mcp.json` y los hooks;
   - que los hooks se ejecuten en Windows (`node "$CLAUDE_PROJECT_DIR/bin/pm" hook`);
   - que la sesión aparezca en Actividad.
5. Si la pestaña Code carga además la extensión de Desktop, verás las tools **duplicadas** (extensión + `.mcp.json`).
   Si pasa, se quita una de las dos vías para la pestaña Code.
6. Si existe un enlace profundo para abrir Claude Desktop con la petición escrita (§3.4).
7. La primera ejecución de la prueba de la extensión cerró la conexión («Connection closed»). No se reprodujo en las
   seis siguientes; hay que vigilarlo en la instalación real.

### 12.3 Fuera de la fase 0

Pasan a la fase 1:

- **Plugins:**
  - renombrar `.atalaya/` a `.pm/` dentro de los plugins (hoy Jira guarda su sesión en `.atalaya/jira/`);
  - sustituir en Jira el «Cambio con IA» y el «Crear cambio en Atalaya»;
  - agentes de plugin en `.claude/agents`;
  - Jira multi-instancia.
- **Producto:** Mi semana, agregación en grupos, métricas y fotos, RAID, informes y el plugin `excel`.

## 13. Conexión con Claude Desktop (revisado 2026-12-03)

Al probarlo en el equipo de un PM se vio que **Windows no asocia `.mcpb` con Claude Desktop** (la versión de la tienda
de Windows no lo registra). El doble clic en la extensión muestra «Abrir con…» sin Claude. Quedan tres formas, en
este orden de preferencia. Se usa solo una, porque con dos Claude ve las tools repetidas:

| Forma | Cómo | Notas |
|---|---|---|
| **A. MCP en `claude_desktop_config.json`** (por defecto) | La registra el instalador (paso 5), el botón «Conectar» de la app o `pm claude registrar`. Hay que reiniciar Claude Desktop | `tools/claude-desktop.mjs`: localiza el fichero (tienda: `%LOCALAPPDATA%\Claude-Data\claude_<id>\`; clásica: `%APPDATA%\Claude\`). Copia de seguridad, solo toca `mcpServers["atalaya"]`, escritura atómica y no toca un JSON roto. `pm claude estado/quitar`. Manual paso a paso en MANUAL §4 |
| **B. Extensión `.mcpb`** | Claude Desktop → Ajustes → Extensiones → Ajustes avanzados → Instalar extensión. La app enseña el fichero seleccionado en el Explorador. **El admin puede publicarla para toda la organización**: `npm run ext:pack -- --org` → `dist/atalaya-org.mcpb` | El lanzador usa la carpeta configurada o, si está vacía o no vale, `%USERPROFILE%\Atalaya`. Así un único paquete vale para todos |
| **C. Pestaña Code sobre la carpeta** | `.mcp.json` del proyecto | Plan B si la organización no permite extensiones ni MCP locales en Desktop. Solo fallaría si la política de Claude Code bloquea los MCP de proyecto |

- **Trazabilidad:** la pasarela registra por qué vía la arrancaron (`lanzador`: `config`, `extension`, `code` o
  `directo`) y la app lo muestra en Inicio.
- **Comprobado el 2026-12-06** en el equipo del desarrollador (Claude Desktop de la tienda, licencia Enterprise de
  la empresa):
  - Claude Desktop carga la forma A tras reiniciar: hay 4 arranques con `lanzador: config`;
  - no reescribe el fichero eliminando la entrada;
  - la pestaña Code también recibe el servidor de la configuración.
- **Pendiente:** qué hace la política de Enterprise con la forma A en los equipos de los PM.

## 14. Sistemas de gestión: Atalaya agnóstico (fase A hecha el 2026-12-06; estado en 14.8)

**Objetivo.** Jira es el sistema de la empresa, pero otros PM trabajan con Azure DevOps, GitLab, GitHub, Redmine u otros. El
núcleo de Atalaya no debe saber de ninguno. Cada sistema entra como un **plugin adaptador**, con las piezas de abajo.

### 14.1 Qué está hoy atado a Jira

| Dónde | Qué | Cómo queda |
|---|---|---|
| `tools/cartera.mjs` | Campo `jira` del nodo (`proyecto`, `epicas`, `jql`, `tablero`), `ambitoJira()` con `parentEpic`, herencia de `jira.conexion/proyecto` | Campo **`trabajo`** agnóstico (14.4); el nodo no conoce la sintaxis de ningún sistema |
| `tools/jira-campos.mjs`, `config/jira/`, `pm_jira_campos` | Catálogo de campos de PRJA | **`pm_campos`** y `config/sistemas/<conexión>/<contenedor>.json`, con el mismo esquema (14.5) |
| `gateway/pm-core.mjs`, instrucciones de la pasarela, `CLAUDE.md`, skill `jira-campos` | Instrucciones que nombran Jira y JQL | Hablan de «tu sistema de gestión» y de las tools comunes `pm_trabajo_*` (14.3) |
| Web: ficha y formulario de Cartera, Inicio, tutorial | «Ámbito en Jira», «Activar el plugin de Jira», lección «Jira por épicas» | «Ámbito de trabajo (Jira)», «Conecta tu sistema de gestión» y lección genérica, con Jira como ejemplo |
| Instalador | `-Plugins "jira,atalaya-notes"` por defecto | Se mantiene para la empresa; cada equipo elige sus plugins |
| `market/jira` | Plugin con 40 tools nativas | Sigue igual y además implementa el **contrato de gestión** (14.3) |

Los plugins, la pasarela, los secretos, las pantallas y la conexión con Claude ya son agnósticos.

### 14.2 Modelo común de trabajo

Lo que usa el núcleo: sincronizador, métricas, fotos semanales, Mi semana, agregación por grupos y RAID.

| Concepto | Campos comunes | Ejemplos de origen |
|---|---|---|
| **Elemento** | `clave`, `url`, `tipo`, `tipoNativo`, `titulo`, `estado`, `estadoNativo`, `responsable`, `estimacion`, `iteracion`, `padre`, `etiquetas`, `creado`, `actualizado`, `resuelto`, `extra` | Jira issue · ADO work item · GitLab issue/epic · GitHub issue · Redmine issue |
| **Tipo** (`tipo`) | `epica` · `historia` · `tarea` · `defecto` · `subtarea` · `otro` | Historia (Jira), User Story/PBI (ADO), issue (GitLab) |
| **Estado** (`estado`) | `por-hacer` · `en-curso` · `hecho` · `cancelado` | `statusCategory` (Jira), categoría de estado (ADO), opened/closed + etiquetas (GitLab) |
| **Iteración** | `id`, `nombre`, `inicio`, `fin`, `estado` | Sprint (Jira), Iteration (ADO, GitLab), Milestone (GitHub, Redmine) |

- **Mapeo:** cada adaptador traduce de su modelo al común. Lo que no encaja va a `extra`, para Claude y las pantallas,
  sin perderse.
- **Métricas:** se calculan siempre sobre el modelo común. Si un sistema no tiene estimación o iteraciones, la métrica
  se degrada: rendimiento por número de elementos en lugar de velocidad por puntos. La app lo dice.

### 14.3 Contrato de gestión (lo que implementa cada plugin adaptador)

**Manifiesto.** El plugin lo declara en `atalaya-plugin.json`:

```jsonc
"gestion": {
  "contrato": 1,
  "sistema": "jira",                       // jira | azure-devops | gitlab | github | redmine | …
  "capacidades": ["epicas", "iteraciones", "estimacion", "camposPersonalizados", "transiciones", "consultaNativa"],
  "ambitoPor": ["epicas", "consulta", "etiquetas", "tablero"]   // cómo puede acotar un nodo (14.4)
}
```

**Herramientas.** Expone, además de las suyas, estas tools MCP con nombre fijo y prefijo del plugin. Reciben y devuelven
el modelo común:

| Tool (`<id>_trabajo_*`) | Qué hace |
|---|---|
| `_buscar` | Elementos de un ámbito (14.4) o de una consulta nativa, paginados |
| `_detalle` | Un elemento completo, con comentarios, hijos y enlaces |
| `_crear` / `_actualizar` | Con campos comunes + `campos` nativos ya traducidos (14.5). Primero `dryRun` |
| `_comentar` | Comentario en Markdown (cada adaptador lo convierte: ADF en Jira, HTML en ADO…) |
| `_estados` / `_cambiar_estado` | Estados o transiciones disponibles, y aplicar una |
| `_iteraciones` | Iteraciones de un contenedor (activas, futuras, cerradas) con sus fechas |
| `_metadatos` | Tipos, estados y campos personalizados con sus opciones. Con esto se genera o refresca el catálogo (14.5) |
| `_sesion` | Si hay sesión válida y cómo iniciarla (SSO, token…) |

**Quién usa el contrato:**
- **Claude**, a través de tools comunes de `pm-core` que resuelven el nodo, eligen el plugin de su sistema y llaman a
  su `<id>_trabajo_*`:
  - `pm_trabajo_buscar {nodo}`;
  - `pm_trabajo_crear {nodo, …}`.

  Para lo avanzado siguen disponibles las tools nativas de cada plugin (`jira_rank_issues`, etc.).
- **La app**: el sincronizador llama al contrato como cliente MCP, reutilizando el código de la pasarela. No necesita
  una API HTTP distinta por sistema.

**El plugin de Jira.** Implementa el contrato envolviendo su `jira-client` actual, sin perder ninguna de sus 40 tools.

### 14.4 Ámbito de un nodo, agnóstico

El campo `jira` del nodo pasa a ser `trabajo`:

```json
{ "trabajo": { "conexion": "jira-equipo", "contenedor": "PRJA", "por": "epicas", "valores": ["PRJA-12", "PRJA-40"] } }
```

- **`conexion`:** apunta a una conexión de `config/conexiones.json`, compartida con el equipo y sin secretos. Por
  ejemplo, `{"jira-equipo": {"sistema": "jira", "url": "https://ejemplo.atlassian.net"}}`. Las sesiones y tokens
  siguen en `.env` y en `.pm/`, que son locales.
- **`contenedor`:** proyecto de Jira, proyecto o equipo de ADO, grupo o proyecto de GitLab, repositorio de GitHub…
- **`por`:** cómo se acota. Cada adaptador traduce `por` + `valores` a su filtro nativo; si no admite ese `por`, la app
  no lo ofrece.

| `por` | Jira | Azure DevOps | GitLab | GitHub |
|---|---|---|---|---|
| `epicas` | `parentEpic in (…)` | hijos de Epic/Feature | épicas (Premium) | sub-issues de una issue padre |
| `etiquetas` | `labels in (…)` | Tags | labels (también con alcance) | labels |
| `area` | componente | Area Path | — | — |
| `hito` | fixVersion | Iteration Path | milestone | milestone |
| `consulta` | JQL | WIQL | filtros de la API | búsqueda |

- **Herencia:** el grupo pone `conexion` y `contenedor`; cada proyecto, su `por` y sus `valores`. Igual que hoy.
- **Varios sistemas en una cartera:** un nodo puede usar otro sistema distinto del de su grupo. Por ejemplo, un
  cliente con Azure DevOps dentro de una cartera con Jira. La agregación funciona igual porque usa el modelo común.
- **Migración:** al leer, `jira: {proyecto, epicas, jql}` se interpreta como `trabajo` con conexión Jira. Se reescribe
  solo cuando el PM edita el nodo.

### 14.5 Catálogos de campos, por sistema

- **Ruta:** `config/sistemas/<conexión>/<contenedor>.json`. Mantiene el esquema actual: campos, opciones con id, valor
  y alias, `enTipos`, prioridades y avisos.
- **`escritura` por campo:** dice cómo se escribe el valor en ese sistema:
  - `opcion-id`: `{"<campo>": {"id": "<opción>"}}` (listas de Jira);
  - `opcion-valor`: `{"<campo>": {"value": "<valor>"}}`;
  - `valor`: el valor de texto, `{"Custom.Producto": "ALFA Generales"}` (ADO) o un campo libre.
  - GitLab, sin campos personalizados, usaría etiquetas con alcance (`producto::generales`): se decidirá en la fase B.
- **`pm_campos`** sustituye a `pm_jira_campos`, que se ha retirado. Resuelve nombre → valor y devuelve en `campos` el
  objeto nativo. `pm_trabajo_crear` y `pm_trabajo_actualizar` traducen solos los campos que reciben por nombre. Elige el
  catálogo por el nodo o por conexión y contenedor. Los catálogos antiguos de `config/jira/<CLAVE>.json` se siguen
  leyendo como de la única conexión de Jira.
- **Refresco:** `<id>_trabajo_metadatos` devuelve tipos, prioridades y campos con el mismo esquema que el catálogo
  (hecho). Falta la orden que lo guarda (`pm catalogo actualizar <nodo>` o un botón en la app) conservando los alias.

### 14.6 Plan por fases

| Fase | Qué | Resultado |
|---|---|---|
| **A. Capa común con Jira** | Modelo común y contrato v1. Jira implementa `jira_trabajo_*`. Cartera con `trabajo` y `conexiones` (con migración de `jira`). `pm_trabajo_*` y `pm_campos`. Textos agnósticos en la app, las instrucciones y el tutorial | Todo funciona igual para la empresa, pero el núcleo ya no sabe de Jira |
| **B. Segundo sistema** | Un adaptador más para validar el contrato: **Azure DevOps** (habitual en clientes Microsoft) o **GitLab** (lo usa la empresa) | Se ve si el contrato aguanta un sistema distinto; se ajusta antes de seguir |
| **C. Sincronizador y métricas** | La app sincroniza por el contrato (fotos semanales, métricas, Mi semana) para cualquier sistema | Fase 1 de producto sin depender de Jira |
| **D. Más sistemas** | GitHub, Redmine… y un sistema **«local»** (elementos en la propia cartera) para PM sin herramienta | Cada uno es solo un plugin del market |

### 14.7 Decisiones abiertas

1. **Segundo sistema** para validar el contrato: Azure DevOps o GitLab. Depende de lo que usen los clientes y
   equipos de la empresa.
2. **Excel / SharePoint como sistema de gestión:** si algunos PM llevan el backlog solo en Excel, se haría como adaptador
   o con el sistema «local» más importación.
3. **Autenticación por sistema:** SSO por navegador (como Jira), token personal u OAuth. Cada plugin declara la suya
   en su configuración, como hoy.
4. **Dos conexiones del mismo sistema** (el Jira de tu empresa y el del cliente): hoy hay un plugin por sistema con una URL.
   Haría falta que el plugin admita varias instancias o que la conexión le pase su URL y su sesión.

### 14.8 Estado de la fase A (2026-12-06)

**Hecho y probado (tests en verde):**
- **Contrato v1** en `docs/contrato-gestion.md`; `tools/gestion.mjs` descubre los adaptadores por el bloque `gestion` de
  su manifiesto y dice si un sistema está listo (`estadoSistema`).
- **Conexiones** en `config/conexiones.json` (`tools/conexiones.mjs`), con API y pestaña **Plugins → Conexiones** en la
  app. No se puede quitar una conexión que usa algún nodo.
- **Cartera con `trabajo`** y migración del antiguo `jira` (se lee como `trabajo` y se reescribe al editar). Si hay una
  sola conexión, se usa por defecto; con nodos antiguos, la única de Jira. `ambitoTrabajo` sustituye a `ambitoJira`: da
  el ámbito común o qué falta (`incompleto`), y en los grupos lo «sin clasificar» (`excluir`).
- **pm-core:** `pm_conexiones`, `pm_trabajo_*` y `pm_campos`. Llaman a `<prefijo><acción>` del plugin a través de la
  pasarela, que **oculta a Claude** las tools del contrato (solo ve las comunes y las propias del plugin). Las que
  escriben **simulan** si no llevan `confirmado: true` (dryRun del adaptador, o simulación local en comentar y cambiar de
  estado). Con un campo que no se puede traducir, no llaman al sistema.
- **Plugin de Jira 2.19.0:** `src/trabajo.ts` con las 10 tools `jira_trabajo_*`: ámbito → JQL (`parentEpic`, `labels`,
  `component`, `fixVersion`, filtro del tablero, consulta), tipos y estados comunes, validación con `createmeta` y
  `editmeta` (claves, opciones, obligatorios sin valor por defecto) antes de escribir, y metadatos con el esquema del
  catálogo. Probado con el simulador de Jira del plugin.
- **App y textos:** ficha y formulario de Cartera («Ámbito de trabajo»), primeros pasos («Conectar tu sistema de
  gestión», «Decir qué trabajo es de cada proyecto»), lección 3 del tutorial, bienvenida, instrucciones de la pasarela,
  `CLAUDE.md`, skill `campos-personalizados` y manual.

**Validación contra Jira:** el desarrollo **no prueba contra el Jira real del cliente**, ni en lectura, aunque el plugin
esté configurado (decisión del 2026-12-06). La confianza sale del simulador de Jira del plugin, que conviene ampliar con
casos reales (respuestas de `createmeta`, `editmeta` y búsqueda con la forma de las de Jira Cloud), y del uso del PM:
todo lo que escribe simula primero y valida contra Jira antes de enviar.

**Cambio del 2026-12-07 (decisión del PM, sustituye a lo dicho arriba sobre grupos):** un grupo solo tiene nombre, alias,
cliente y conexión; no tiene contenedor, filtro, contrato, estado ni «sin clasificar», y su trabajo es la suma de sus
proyectos. Cada proyecto elige su espacio de la lista que da `<prefijo>contenedores`; sin sesión, la app pide el login.

**Pendiente:**
- Orden o botón para guardar el catálogo desde `_metadatos` (14.5).
- Fase B (segundo sistema) y fase C (sincronizador y métricas por el contrato).
