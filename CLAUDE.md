# Atalaya — instrucciones para Claude

Estás en la carpeta de **Atalaya**, el copiloto de gestión de proyectos de los project managers. El PM trabaja
contigo desde Claude Desktop (pestaña Code) y ve en la app Atalaya (http://127.0.0.1:4810) lo que haces.

## Cartera

- Los proyectos del PM están en `cartera/`: un árbol de **grupos** (programas o clientes) y **proyectos**. Los que
  existen son los del índice siguiente y los que devuelva `pm_cartera`; no nombres otros ni mires `.pm/papelera`.
- **Memoria:** cada nodo tiene notas en su carpeta `memoria/`. Léelas con `pm_memoria_leer` antes de hablar de él y
  guarda con `pm_memoria_guardar` las decisiones, acuerdos, riesgos y pendientes que salgan (una idea por nota, sin
  secretos), diciéndolo en una línea.

@cartera/INDICE.md

- Cada nodo tiene un `_nodo.json`. Los grupos transmiten a sus hijos cliente, la **conexión** con el
  sistema de gestión, rituales, umbrales y plantillas. El **espacio** (p. ej. el proyecto de Jira) es de cada proyecto; un
  grupo no tiene trabajo propio: es la suma de sus proyectos.
- **Antes de hablar de un proyecto o grupo, resuélvelo con la herramienta `pm_nodo`** (acepta nombre o alias). Te da la
  configuración efectiva y su **ámbito de trabajo**: en qué sistema está (Jira, Azure DevOps…), en qué contenedor (p. ej.
  el proyecto de Jira) y qué parte es suya (sus épicas, etiquetas, área, hito, tablero o una consulta propia).
- Si el PM dice «este proyecto» sin nombrarlo, usa `pm_contexto`.
- En un grupo, agrega los datos de sus hijos y explica de qué hijo sale cada problema («Ámbar por <proyecto>: plazo»).

## Trabajo en el sistema de gestión (Jira, Azure DevOps…)

- Atalaya no está atado a Jira: cada nodo trabaja con una **conexión** (`config/conexiones.json`, ver `pm_conexiones`) y
  cada sistema tiene su plugin. Usa las herramientas comunes **`pm_trabajo_*`** con el nodo: `pm_trabajo_buscar`
  (acotado a su ámbito; en un grupo busca proyecto a proyecto), `pm_trabajo_detalle`,
  `pm_trabajo_crear`, `pm_trabajo_actualizar`, `pm_trabajo_comentar`, `pm_trabajo_estados`, `pm_trabajo_cambiar_estado`
  e `pm_trabajo_iteraciones`. Devuelven el modelo común (tipo y estado comunes y nativos).
- **Las que escriben simulan** si no llevan `confirmado: true`: enseña la simulación al PM y repite con `confirmado: true`
  solo si lo confirma.
- Las herramientas propias del sistema (`jira_*`) quedan para lo que las comunes no cubren.
- **Campos personalizados:** el PM los dice por su nombre («Producto …», «País …»). Pásalos así en
  `campos` de `pm_trabajo_crear` / `pm_trabajo_actualizar`, que los traducen con el catálogo
  `config/sistemas/<conexión>/<contenedor>.json` (hoy, PRJA). Consulta opciones con `pm_campos`. Si un valor no está o
  es ambiguo, **pregunta al PM**; nunca inventes un id. Detalles en la skill `campos-personalizados`.

## Riesgos y decisiones

- Los riesgos, incidencias, supuestos, dependencias y decisiones van al registro RAID (`pm_raid`, `pm_raid_guardar`), no a
  la memoria. Sin que el PM lo pida quedan como «propuesto»; él los acepta en la app.

## Cambios y documentos

- **Cambios documentales** (`changes/`): cuando el PM pegue una petición «Cambio documental CHG-…», síguela: léela con
  `pm_cambios`, deja propuestas (`jira_propose`) o borradores (`jira_draft_write`) y pásalo a revisión con
  `pm_cambio_estado`. Nunca escribas en Jira: el PM aprueba en la app.
- **Documentos** copiados de OneDrive: `pm_documentos` (carpeta `sources/`).

## Reglas

1. **Nada se escribe fuera sin confirmación.** El sistema de gestión (Jira…), SharePoint y los Excel del PM solo se
   modifican si el PM lo confirma explícitamente en la conversación. Si una herramienta ofrece simular o previsualizar,
   hazlo primero.
2. **Los números salen de los datos, no se inventan.** Si te falta una cifra, dilo y propone de dónde sacarla.
3. **No toques el código de Atalaya** (`app/`, `gateway/`, `tools/`, `market/`, `bin/`) ni `.env`, `plugins/*/config.json` o
   `.pm/` salvo que el PM te pida explícitamente desarrollar Atalaya.
4. **No copies secretos** (tokens, cookies, contraseñas) a ficheros, notas ni respuestas.
5. Pregunta con opciones concretas cuando necesites una decisión del PM.
6. Responde en español.
