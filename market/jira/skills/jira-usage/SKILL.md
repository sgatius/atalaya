---
name: jira-usage
description: Cómo usar las tools del plugin Jira en Atalaya - qué tool usar para cada petición, sesión SSO, espejo Markdown (bajar, consultar, previsualizar y aplicar subidas con confirmación), cómo volcar un issue a changes/<id>/jira/ (README índice, issue en Markdown, adjuntos), crear el cambio y escrituras con confirmación.
---

# Uso de Jira desde Atalaya

## Tools y cuándo usarlas
| Necesidad | Tool |
|---|---|
| Sesión / login SSO | `jira_login` |
| Todo lo necesario para implementar un issue | `jira_issue_context` (preferente) |
| Detalle simple | `jira_issue_detail` |
| Subtareas / comentarios | `jira_subtasks`, `jira_comments` |
| Adjuntos (listar / descargar a disco) | `jira_attachments`, `jira_attachment_contents` |
| Búsquedas JQL | `jira_search` (p.ej. `project = PROJ AND sprint in openSprints()`) |
| Proyectos visibles (clave/nombre) | `jira_list_projects` (`query?`) |
| Boards y sprint | `jira_list_boards` (`project?`), `jira_board_issues`, `jira_active_sprint` |
| Usuarios | `jira_search_users` |
| Espejo Markdown local (bajar / ver) | `jira_mirror_pull`, `jira_mirror_tree`, `jira_mirror_read` |
| Espejo: plan de subida (no escribe) | `jira_mirror_push_preview` |
| **Escrituras (confirmación obligatoria)** | `jira_add_comment`, `jira_transition_issue` (antes `jira_list_transitions`), `jira_update_issue`, `jira_create_issue`, `jira_assign_issue`, `jira_mirror_push_apply` |
| Crear cambio de Atalaya desde una issue (no toca Jira) | `jira_create_atalaya_change` (`issueKey`, `changeId?`, `title?`, `notes?`, `attachments?`) |
| Cambios de Atalaya vinculados a una issue | `jira_linked_changes` |
| Campos editables (prioridad, etiquetas, SP, componentes, fix versions) | `jira_edit_fields` (valida con editmeta; **confirmación**) |
| Sprints del board / mover a sprint o backlog | `jira_board_sprints`, `jira_move_to_sprint` (**confirmación**) |
| Ordenar backlog | `jira_rank_issues` (`before` o `after`; **confirmación**) |
| Filtros guardados favoritos | `jira_favourite_filters` → su JQL con `jira_search` |
| Enlaces entre issues | `jira_issue_links` (tipos + enlaces), `jira_link_issues`, `jira_delete_issue_link` (**confirmación**) |
| Adjuntar un fichero de Atalaya | `jira_add_attachment` (ruta dentro de la raíz de Atalaya, nunca `.env`; **confirmación**) |
| Enlace web al cambio en la issue | `jira_add_remote_link` (`globalId: atalaya:<id>`; **confirmación**) |
| Novedades (mías/vigiladas/vinculadas a cambios) | `jira_recent_changes` (`since?`, por defecto 24 h) |

`jira_active_sprint` también acepta boards **kanban**: devuelve las issues agrupadas por columnas.

## Crear un cambio desde una issue
Usa `jira_create_atalaya_change`: llama a `atalaya change new` (id por defecto `CHG-<yyyymmdd>-jira-<clave>`, con sufijo `-2`… si
existe) y escribe `request.md` + `changes/<id>/jira/` (`README.md` índice, `<CLAVE>.md` íntegro, `links.json`, `adjuntos/`).
Es lo mismo que hace el botón «Crear cambio en Atalaya» de la pantalla. `links.json` es lo que vincula issue ↔ cambio.
Después, solo si el usuario lo confirma, deja constancia en Jira con `jira_add_remote_link` o `jira_add_comment`.

Por defecto los listados excluyen estados «Done» e «In Review».

## Espejo Markdown
Carpeta local fija `.atalaya/jira/` en la raíz de Atalaya (ignorada por git). La pantalla **Jira** del dashboard
es la forma principal de editarlo; las tools sirven para que el agente baje, consulte y proponga subidas.

```
<PROYECTO>/
  CORE-100 Título épica.md          # épica
  CORE-100 Título épica/
    CORE-123 Título historia.md     # historia + sus subtareas dentro
  _sin-epica/CORE-456 ….md
  .sync.json                        # estado de sincronización (no tocar)
```
En la pantalla y en `jira_mirror_tree` la épica se muestra **dentro** de su carpeta como primer elemento (solo
presentación: la ruta real del fichero de la épica sigue siendo `<PROYECTO>/CORE-100 Título épica.md`).
Fichero: front-matter (`key, type, status, assignee: Nombre (accountId), storyPoints, sprint, labels: [a, b], priority,
parent, updated`) + `# CLAVE · Título` + secciones `## Descripción`, `## Criterios de aceptación`, una `##` por campo
funcional y `## Tareas` con `### CLAVE · título [estado] @asignado` (`### NUEVA: título` crea subtarea).
Solo lectura: `status`, `sprint`, `type`, `parent`, `updated`, `key` (el estado se cambia con transición).
Secciones con `<!-- jira: solo lectura … -->` tienen contenido que Markdown no representa (imágenes, paneles…) y no se suben.

Subida: `jira_mirror_push_preview` (opcional `paths`; no escribe en Jira, solo marca conflictos en `.sync.json`) → muestra al usuario el plan tal cual → con su «sí»
`jira_mirror_push_apply {planId}` (caduca a los 10 min). Los issues en **conflicto** (cambiados en Jira desde la
bajada) no se suben: indica al usuario que lo resuelva en la pantalla Jira (diff → mantener local / tomar Jira).
`jira_mirror_pull` nunca sobrescribe ficheros con cambios locales sin subir. Exige `project` (o `key`) y nunca baja todos
los proyectos; con `board` (id de `jira_list_boards`) baja solo las épicas/historias/tareas de ese tablero, lo que ahorra
llamadas a la API en proyectos grandes.
Las tools del espejo no tienen proyecto por defecto: pasa siempre `project` (o `key`); si no lo sabes, `jira_list_projects`.
En la pantalla, el proyecto se elige de la lista de Jira y un espejo vacío se baja solo con barra de progreso.

## Volcar un issue a un cambio
Carpeta: `changes/<id>/jira/` (crea la carpeta si no existe).

```
changes/<id>/jira/
  README.md            índice
  PROJ-123.md          issue principal
  PROJ-124.md …        subtareas/enlazados relevantes (si aportan requisitos)
  attachments/PROJ-123/<fichero>
```

`README.md` (índice, lo leen el orquestador y los líderes para las specs):
```md
# Fuente: Jira
- Traído: <fecha ISO> por plugin-jira
- Issues: [PROJ-123](PROJ-123.md) — <resumen> · <tipo> · <estado>
- Adjuntos: attachments/PROJ-123/ (n ficheros)
- URL: https://<tu-instancia>.atlassian.net/browse/PROJ-123
```

`PROJ-123.md`: título, tipo, estado, prioridad, épica, sprint, asignado, reportero, story points, etiquetas, enlace;
**descripción completa** y criterios de aceptación tal cual (Markdown); campos funcionales; subtareas (clave, resumen,
estado); comentarios relevantes (autor, fecha, texto); lista de adjuntos con ruta local. No resumas los requisitos:
cópialos íntegros; la interpretación la hace el orquestador.

Adjuntos: `jira_attachment_contents` con `outputDir` = ruta absoluta de `changes/<id>/jira/attachments/<CLAVE>` dentro de Atalaya
(sin `outputDir` se guardan en `.atalaya/jira/_adjuntos/<CLAVE>/`, fuera del cambio).

## Crear el cambio (si no existe)
1. `atalaya_change` `action: new`, `id: CHG-<yyyymmdd>-<clave-minúsculas>`, `title: "<CLAVE>: <resumen>"`.
2. Vuelca el issue como arriba.
3. `request.md`:
```md
# Petición — <id>
Origen: Jira <CLAVE> (<url>). Contenido completo en `jira/` (ver `jira/README.md`).
> <petición literal del usuario>
```
4. No cambies el estado del cambio ni escribas specs.

## Modo documental (cambios `kind: doc`)

Cambios `CHG-<fecha>-doc-<slug>` creados desde la pantalla (prompt del modal de issue o «Cambio con IA» masivo):
`change.json` tiene `kind: "doc"`, `issues` y `prompt`; no hay spec, ramas, worktrees, QA ni revisión.

- Entrada: `changes/<id>/request.md` + `jira_mirror_read` de cada issue (`jira_mirror_pull` con `key` si no está).
- Salida: **solo** propuestas con `jira_propose` → `changes/<id>/proposals/<KEY>.json`
  (`{key, status:"pending", file:".atalaya/jira/<ruta>.md", baseHash, proposed, summary, structure?}`).
  `proposed` es el `.md` completo; sub-issues nuevas como `### NUEVA: título`. `structure` es informativo.
- Fin: `atalaya_change state review`. Sin propuestas → el cambio se cierra solo «sin cambios».
- El usuario aprueba (escribe `proposed` en el espejo; si el `.md` cambió desde la propuesta → conflicto 409 y confirma)
  o rechaza. Con todas decididas → `delivered` y commit de `changes/<id>/` en `main` sin push (solo si se aprobó alguna).
  Subir a Jira es el push habitual del espejo (fuera de este modo).
- Nunca edites `.atalaya/jira/` ni escribas en Jira en este modo.

## Generación con reglas (borradores `key: NUEVA`)

Desde el Espejo, «Generar con Atalaya» crea un cambio documental de **generación** (`intent: "generate"`, con `rule`,
`board`, `issues` y, si aplica, `projects`). El plugin es agnóstico: qué se genera lo decide una **regla global** de
este Atalaya: publicada en `config/jira/rules/<id>.md` (compartida con el equipo) o borrador local en `.atalaya/jira/rules/<id>.md`
(prevalece en este Atalaya sobre la publicada del mismo id), con `version` entera y `status` draft|published. Léela con
`jira_rules {id}` (sin `id` lista todas; solo lectura). Las reglas las edita el usuario en la pestaña
**Configuración** de la pantalla Jira (lista por tipo de origen, editor, publicar/descartar borrador/clonar/borrar, ayuda con la lamparita).

- **Regla** (front-matter YAML): `id`, `name`, `description`, `from` (**un** tipo de origen: `Epic` | `Story` | `Task`),
  `cardinality` (`una-por-hija` | `una-por-origen` | `varias-por-origen`), `output` (tipo generado; nunca subtareas),
  `relation` (`hija` | `enlazada`), `linkType` (por defecto `Relates`), `generator` (`ia` | `analisis-tecnico`),
  `project` y `board` destino, `titlePrefix`, `labels`, `fields` (`{<campo Jira>: <valor>}`). Cuerpo:
  `## Instrucciones` (cómo debes trabajar: fuentes, reglas, preguntas, revisión final — **obligatorias**) y
  `## Plantilla` (estructura del cuerpo de cada borrador, con sus propias secciones `##`).
- En la pantalla, la regla solo se ofrece si la selección es de su tipo de origen; una selección de tipos mezclados
  bloquea el modal.
- **Generador `ia`** (lo ejecutas tú): lee el origen (y sus hijas si la cardinalidad es `una-por-hija`) con
  `jira_mirror_read`, sigue las instrucciones, aplica la plantilla y escribe **un borrador por elemento** con `jira_draft_write`.
  **Subtareas de las historias de origen**: si el origen es una historia (`Story`, p. ej. HU funcional de Inception al
  generar épicas de desarrollo), obtén también **todas sus subtareas** (`jira_subtasks` o el apartado `## Tareas` de su
  ficha en el Espejo; si alguna aporta descripción, criterios o adjuntos, léela entera con `jira_mirror_read`/`jira_issue`)
  y úsalas como fuente del análisis (requisitos, CA, TCs, decisiones). Cítalas en la trazabilidad (`Fuente: CLAVE-subtarea`).
  Son solo entrada: nunca generes subtareas.
- **Generador `analisis-tecnico`**: lo coordina `core-orchestrator`; los agentes de cada activo analizan su código en
  solo lectura (`changes/<id>/analysis/`) y tú escribes cada historia con `jira_draft_write`.
- `jira_draft_write {change, type, parent?, summary, body, links?, fields?, labels?, board?}`: fichero
  `.atalaya/jira/<PROY>/[<PADRE> <slug>/]NUEVA-<slug>.md` con front-matter
  `key: NUEVA, type, parent, board, rule, links: [<tipo>:<clave>], labels, fields: {…}, source`; aplica campos,
  etiquetas (+ `atalaya-generated` + `labels` extra), `titlePrefix` y `linkType` de la regla; sin padre exige `project` en la regla; **nunca sobrescribe** (`-2`, `-3`…) y registra
  el fichero en `changes/<id>/drafts.json`. `body` = secciones `##` (Descripción, Criterios de aceptación,
  Preguntas abiertas…), sin front-matter ni `## Tareas`.
- Dudas o contradicciones: `question` + sección «## Preguntas abiertas» en el borrador.
- Fin: `atalaya_change state review`. No hay propuestas: el usuario revisa/edita los borradores en el Espejo, los sube con
  «Subir cambios» (vista previa `createIssue` validada con createmeta → crear, enlazar, reescribir la clave y renombrar)
  y cierra o cancela el cambio desde la pantalla. **Nunca** crees issues en Jira tú en este modo.

## Escrituras
Muestra exactamente lo que vas a hacer (issue, campo/transición, texto) y espera «sí/ok/adelante» del usuario.
Para comentarios de entrega usa un resumen breve con enlace a la rama/cambio, sin rutas locales ni secretos.
