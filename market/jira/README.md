# Plugin Jira para Atalaya

**Trabaja tu Jira sin salir de Atalaya.** Conéctate con tu cuenta corporativa (SSO), baja las épicas, historias y tareas de tu
proyecto como ficheros **Markdown**, edítalas con calma (o deja que lo hagan tus agentes) y **sincronízalas de vuelta**
con una previsualización campo a campo antes de escribir nada. Desde la misma pantalla gestionas el **backlog**
(filtrar, crear, asignar, comentar, mover de estado) y el **tablero de sprint** arrastrando tarjetas. Los agentes de
Atalaya usan las mismas capacidades vía MCP para leer el contexto de un issue, volcarlo a un cambio o actualizar Jira
(siempre con tu confirmación).

Origen: un MCP de Jira interno (v1.2.0), empaquetado como plugin Atalaya.

## Instalar y configurar (en Atalaya)

1. Dashboard → **Plugins** → **Market** → *Jira* → **Instalar** (o **Actualizar**).
2. Abre su tarjeta y rellena la **URL de Jira** (obligatoria, sin valor por defecto), p.ej.
   `https://<tu-instancia>.atlassian.net`; el resto es opcional. Sin URL el plugin arranca pero cada tool responde
   «Configura la URL de Jira en Plugins → Jira». No hace
   falta configurar proyectos: el selector de la pantalla lista los que ves en Jira.
3. **Activar** y reiniciar opencode. La pantalla aparece como **Jira** en el menú del plugin.
4. Conéctate (ver abajo). **Probar conexión** indica si hay sesión válida.

### Cómo conectarse: dos formas

**A. Login SSO (recomendada).** Deja `SESSION_TOKEN` vacío.
1. En la pantalla **Jira**, pulsa **Iniciar sesión (SSO)** (o pide a un agente «conéctame a Jira» → `jira_login`).
2. Se abre Chrome/Edge con el login de tu organización: entra con tu cuenta como siempre.
3. Al terminar, la sesión se guarda sola en `.atalaya/jira/.session.json` dentro de Atalaya (permisos 0600,
   ignorada por git; si existía la de versiones anteriores en `~/.config/` se mueve automáticamente). Cuando caduque,
   repite el paso.
   Si no tienes Chrome ni Edge: `cd plugins/jira && npx playwright install chromium`.

**B. Copiar la cookie de un navegador con Jira abierto** (si el SSO no te funciona).
1. Abre tu Jira (la URL configurada) en tu navegador y comprueba que estás dentro.
2. Abre las herramientas de desarrollo (**F12**).
3. Ve a **Application** (Chrome/Edge) o **Almacenamiento** (Firefox) → **Cookies** → la URL de tu Jira.
4. Busca la cookie **`tenant.session.token`** y copia su **Value**.
5. En Atalaya, tarjeta del plugin → campo **Cookie de sesión** (`SESSION_TOKEN`, secreto) → pega y guarda → **Probar conexión**.
   La cookie caduca: cuando deje de funcionar, repite.

Prioridad: una sesión guardada por el login SSO gana sobre `SESSION_TOKEN` (que Atalaya guarda en su `.env` como
`PLUGIN_JIRA_SESSION_TOKEN`, nunca en el repo).

## Configuración

| Campo | Variable MCP | Por defecto |
|---|---|---|
| `BASE_URL` (obligatoria) | `JIRA_BASE_URL` | — (p.ej. `https://<tu-instancia>.atlassian.net`) |
| `SESSION_TOKEN` (secreto, opcional) | `JIRA_SESSION_TOKEN` | — (ver «Cómo conectarse») |
| `STORY_POINTS_FIELD` | `JIRA_STORY_POINTS_FIELD` | `customfield_10016` |
| `ACCEPTANCE_FIELD` | `JIRA_ACCEPTANCE_FIELD` | — (= sección «Criterios de aceptación» dentro de la descripción) |

Fijo, sin configuración:
- **Espejo Markdown** en `<raíz de Atalaya>/.atalaya/jira/` (ignorado por git; el plugin deja además un `.gitignore` con `*`).
- **Adjuntos** descargados en `<raíz de Atalaya>/.atalaya/jira/_adjuntos/<ISSUE>/` (la tool admite `outputDir`, p.ej.
  `changes/<id>/jira/adjuntos`, para volcarlos a un cambio).
- **Proyecto**: se elige en la pantalla entre los proyectos que ves en Jira (buscador, favoritos ☆); se recuerda el último.
- **Tablero**: se elige entre los boards del proyecto (si hay uno solo, se elige solo); se recuerda el último por proyecto.
- Campos funcionales: los de por defecto del plugin.

## Pantalla

- **Selector de proyecto** (cabecera): proyectos visibles en Jira ordenados por nombre, con buscador y favoritos.
- **Espejo Markdown**: en disco `<PROYECTO>/<ÉPICA>.md` + carpeta `<ÉPICA>/` con un `.md` por historia; en la pantalla
  el árbol ocupa todo el ancho y cada épica es una carpeta con su propio `.md` como primer elemento. Al pulsar un
  fichero se abre un modal en **modo lectura** (Markdown renderizado); «Editar» abre el **editor por bloques** (desde 2.8.0: metadatos, título, cada sección y cada subtarea en bloques plegables, con barra de formato tipo procesador de textos y sin caracteres Markdown; el botón «Markdown» muestra el texto crudo). Las subtareas van
  dentro del fichero de su historia como `### CLAVE · título [estado] @asignado`; `### NUEVA: título` crea una subtarea al
  subir). Editor con vista previa y edición por sección; **Guardar** solo escribe en local. **Bajar** (proyecto, épica o
  historia) nunca pisa cambios locales sin subir. **Subir** muestra una previsualización campo a campo y solo escribe en
  Jira tras confirmar; si el issue cambió en Jira desde la última bajada queda **en conflicto**: diff local↔Jira y
  «Mantener local» / «Tomar Jira» / «Editar a mano». Formato: ver `PROMPT.md` › Formato del espejo.
  Si el espejo del proyecto está vacío, la primera bajada se lanza sola (o con el botón «Bajar ahora») en segundo plano
  con barra de progreso; mientras tanto puedes usar Backlog y Tablero.
- **Backlog**: filtros (tipo, estado, asignado, épica, sprint, texto o JQL), tabla agrupable por sprint, épica o estado;
  al pulsar una fila (o una tarjeta del tablero) se abre el **modal de issue**: descripción, subtareas, enlaces, adjuntos,
  comentarios, campos editables y acciones (todo lo que escribe en Jira, con confirmación). Atajos: `/` buscar, `j`/`k`
  moverse, Enter abrir, Esc cerrar. Enlaces directos `#issue/CLAVE` y `#file/<ruta>`.
- **Tablero**: board scrum → sprint activo por columnas (si no hay sprint activo, se avisa); board kanban → columnas
  configuradas del board con sus issues. Arrastrar una tarjeta aplica la transición (con confirmación).
- **Búsqueda del backlog**: una clave (`ABC-123`) abre esa issue; texto libre busca en el proyecto; JQL se usa tal cual
  si marcas «JQL» o si escribes operadores (`=`, `AND`, `ORDER BY`…).
- **Gestión (2.4.0)**, todo lo que escribe en Jira con previsualización y confirmación:
  - **Crear cambio en Atalaya** desde el detalle: `atalaya change new` + `request.md` citando la issue + volcado en
    `changes/<id>/jira/` (con `links.json`); el detalle lista los **cambios vinculados** y ofrece dejar constancia en Jira
    (enlace web «Atalaya · <id>» o comentario).
  - **Editar campos** (prioridad, etiquetas, story points, componentes, fix versions) según `editmeta`; asignado con 👤.
  - **Sprint / backlog**: mover la issue a un sprint activo o futuro del board elegido, o al backlog.
  - **Ordenar backlog** arrastrando filas (rank antes de la fila destino).
  - **Filtros guardados**: favoritos de Jira y filtros locales (💾 guarda el JQL actual).
  - **Enlaces** entre issues (crear con tipo y sentido, borrar) y **subir adjuntos** (máx. 20 MB desde la pantalla).
  - **Novedades** 🔔: issues tuyas, vigiladas o vinculadas a cambios de Atalaya actualizadas desde tu última visita
    (sondeo cada 5 min; «Marcar como visto»).

- **Cambios con IA (2.6.0)**, cambios documentales (`kind: doc`) sin spec, ramas, QA ni revisión:
  - En el modal de la issue, cuadro «Pide un cambio a la IA…» (antes de «Asignar…»; Ctrl/⌘+Enter) → crea el cambio
    `CHG-<fecha>-doc-<slug>` y lanza el agente `plugin-jira` (visible en Ejecuciones del dashboard; «Ver ejecución»).
  - Casillas en Backlog y Tablero + «Cambio con IA (N)»: un solo cambio y una sola ejecución para todas las issues.
  - El agente deja **propuestas** (`changes/<id>/proposals/`); el modal muestra el diff con Aprobar/Rechazar (conflicto
    si el `.md` cambió). Insignia «IA» en árbol, backlog y tablero. Modal del cambio con «Aprobar/Rechazar todas».
  - Aprobar escribe en el espejo local; subir a Jira es el push habitual. Al decidir todas: `delivered` + commit de
    `changes/<id>/` en `main` sin push (solo si se aprobó alguna). Requiere abrir la pantalla desde el dashboard
    (`ATALAYA_DASHBOARD_URL`).

### Generación con reglas (2.11.0)

- **Configuración** (pestaña): reglas de generación de este Atalaya con **versión** (v1, v2… sube al publicar) y estado:
  **Publicada** (`config/jira/rules/<id>.md`, compartida con el equipo al sincronizar) o **Borrador** (`.atalaya/jira/rules/<id>.md`,
  solo en tu Atalaya; toda regla nueva o clonada nace borrador v1). Editar una publicada crea un borrador local con el mismo id
  que se usa en tu Atalaya hasta «Publicar» (o «Descartar borrador»). Avisa si el equipo tiene una versión más nueva
  (`origin/main`, sin hacer fetch). Lista agrupada por tipo de origen (Épica, Historia,
  Tarea), editor (formulario + Instrucciones + Plantilla), crear, clonar (pide el nombre) y borrar con validación; la lamparita abre
  la ayuda (qué es una regla, sus partes, cómo se configura y un ejemplo).
- «Generar con Atalaya» (Espejo, con issues marcadas): solo ofrece las reglas cuyo tipo de origen coincide con la
  selección (tipos mezclados → modal bloqueado: «No puedes seleccionar tipos de issue diferentes»; sin reglas → aviso
  con enlace a Configuración), el tablero destino en un combo con los tableros del proyecto de la regla (sin sesión, el
  de la regla) y, si la regla es `analisis-tecnico`, los proyectos que analizarán los agentes (solo modo código). Se
  crea un cambio documental `intent: generate`.
- Los agentes escriben **borradores** `key: NUEVA` en el Espejo (marca «Borrador» en el árbol); nada se crea en Jira.
- «Subir cambios» los muestra como «Crear <tipo>» (campos validados con createmeta: campo o valor no válido → aviso y no
  se crea); al confirmar se crean, se enlazan con el origen y el fichero pasa a tener la clave real.
- Épicas borrador sin padre: antes de la vista previa, un modal pregunta si cada una va dentro de otra épica existente
  (clave validada: existe y es Épica; se guarda como `parent` del borrador, `POST /api/draft/parent`). Solo campo Padre:
  si Jira no admite esa jerarquía, la épica no se crea y se muestra su error.
- El Espejo alterna entre tableros bajados de cualquier proyecto («Ver tablero»), separado del tablero a bajar.
- `GET|PUT|DELETE /api/rules[?id=]`, `GET /api/mirror/boards`, `GET /api/atalaya/projects`, `POST /api/ai-change` con
  `intent: "generate"`, `POST /api/ai-change/:id/close|cancel`.

## Tools (48)

Lectura: `jira_login`, `jira_list_projects`, `jira_list_boards`, `jira_board_issues`, `jira_issue_detail`, `jira_subtasks`, `jira_comments`,
`jira_attachments`, `jira_attachment_contents`, `jira_search`, `jira_issue_context`, `jira_active_sprint` (scrum y kanban),
`jira_list_transitions`, `jira_search_users`, `jira_mirror_tree`, `jira_mirror_read`, `jira_mirror_push_preview`,
`jira_linked_changes`, `jira_board_sprints`, `jira_favourite_filters`, `jira_issue_links`, `jira_recent_changes`, `jira_rules`.

Escriben en local: `jira_mirror_pull` (espejo), `jira_create_atalaya_change` (`changes/<id>/`), `jira_propose`
(`changes/<id>/proposals/`, modo documental), `jira_draft_write` (borrador `key: NUEVA` en el espejo +
`changes/<id>/drafts.json`, generación con reglas).

Modifican Jira: `jira_transition_issue`, `jira_create_issue`, `jira_add_comment`, `jira_update_issue`,
`jira_assign_issue`, `jira_mirror_push_apply`, `jira_edit_fields`, `jira_move_to_sprint`, `jira_rank_issues`,
`jira_link_issues`, `jira_delete_issue_link`, `jira_add_attachment`, `jira_add_remote_link`.

## Contrato de gestión de Atalaya (2.19.0)

El plugin es además el **adaptador de Jira** del contrato de gestión v1 de Atalaya (bloque `gestion` del manifiesto;
contrato en `docs/contrato-gestion.md` de Atalaya). `src/trabajo.ts` añade 10 tools `jira_trabajo_*` (`sesion`,
`buscar`, `detalle`, `crear`, `actualizar`, `comentar`, `estados`, `cambiar_estado`, `iteraciones`, `metadatos`) que
hablan el modelo común:

- **Ámbito → JQL:** épicas con `parentEpic`, etiquetas con `labels`, áreas con `component`, hitos con `fixVersion`,
  tablero con su filtro, o la consulta tal cual; `excluir` para lo «sin clasificar» de un grupo.
- **Tipos y estados comunes:** por jerarquía y nombre del tipo, y por la categoría del estado.
- **Antes de escribir:** valida con `createmeta` o `editmeta` (campos, opciones, obligatorios sin valor por defecto) y
  falla sin escribir si algo no vale. Con `dryRun` solo simula.

Atalaya no enseña estas tools a Claude: las usa desde sus `pm_trabajo_*`, que resuelven el nodo de la cartera.

## Desarrollo

```bash
npm install && npm run build
npm test                                # node:test con cliente Jira simulado (sin red)
node dist/index.js --test-connection    # comprueba la sesión
ATALAYA_UI_PORT=4600 node dist/index.js --ui --atalaya-root ../..   # pantalla en http://127.0.0.1:4600
npm run login                           # login SSO desde terminal
```
