---
name: campos-personalizados
description: Cómo crear o editar elementos de trabajo (historias, épicas, defectos…) en el sistema de gestión del proyecto (Jira, Azure DevOps…) rellenando sus campos personalizados (Producto, Equipo de trabajo, Aplicación, Id proyecto / Trabajo, País / Entidad…) por su nombre, con pm_trabajo_crear, pm_trabajo_actualizar y pm_campos. Úsala siempre que vayas a crear o editar un elemento (p. ej. una issue de PRJA).
---

# Crear y editar trabajo con campos personalizados

El PM dice los valores por su nombre («Producto ALFA Generales», «País Norte»). El sistema necesita sus ids (en
Jira, `{"customfield_10964": {"id": "19635"}}`). Atalaya los traduce con el **catálogo de campos** del contenedor:
`config/sistemas/<conexión>/<contenedor>.json` (hoy, `config/sistemas/jira-equipo/PRJA.json`).

## Flujo para crear

1. **Resuelve el nodo** con `pm_nodo` (o `pm_contexto`): de él salen la conexión, el sistema y el contenedor.
2. **Mira qué pide ese tipo:** `pm_campos {nodo, tipo: "Historia"}` devuelve los campos, cuáles son obligatorios en cada
   tipo, las prioridades y los avisos. En PRJA, **Producto es obligatorio** en Épica, Historia e Historia de Soporte.
3. **Simula:** `pm_trabajo_crear {nodo, tipo, titulo, descripcion, padre, prioridad, campos: {"Producto": "ALFA Generales",
   "País": "Norte"}}` **sin** `confirmado`. Los campos van **por su nombre**: la herramienta los traduce y el plugin
   del sistema comprueba contra el sistema (tipos, opciones, obligatorios) sin escribir nada.
   - Si un valor es **ambiguo** o **no existe**, la herramienta falla sin enviar nada: enseña las opciones al PM y
     pregúntale. **No inventes ids.**
   - Si el PM da un valor sin decir el campo («Norte»), `pm_campos {nodo, valor: "Norte"}` dice en qué campos
     aparece (en PRJA, País / Entidad y Id proyecto / Trabajo). Usa el que corresponda.
   - `tipo` acepta el común (`historia`, `epica`, `defecto`, `subtarea`) o el nativo («Historia de Soporte»). Si hay
     varios nativos del mismo tipo común, el plugin elige el estándar o te pide que digas cuál.
   - `padre`: la épica (o la historia de una subtarea). `prioridad`: por su nombre («2-Should have»).
4. **Enseña la simulación al PM** y espera su confirmación explícita.
5. **Repite la misma llamada con `confirmado: true`.** Devuelve la clave y el enlace.

## Flujo para editar

- `pm_trabajo_actualizar {clave, nodo, titulo?, descripcion?, etiquetas?, prioridad?, campos?}`: primero sin
  `confirmado` (simula contra lo que el sistema deja editar) y, tras confirmar con el PM, con `confirmado: true`.
- Comentarios y cambios de estado igual: `pm_trabajo_comentar`, `pm_trabajo_estados` → `pm_trabajo_cambiar_estado`.
- Para vaciar un campo opcional: `campos: {"<campo>": null}`. Producto no se puede vaciar en PRJA.

## Herramientas propias del sistema

Para lo que las `pm_trabajo_*` no cubren (sprints, enlaces, adjuntos…) usa las del plugin (`jira_*`). Si piden los
campos ya traducidos (p. ej. `customFields` de `jira_create_issue`), sácalos con
`pm_campos {nodo, campo: "Producto", valor: "ALFA Generales"}`: su respuesta trae `campos`, el objeto nativo listo.

## Avisos de PRJA (también los devuelve la herramienta)

- **País / Entidad no tiene Sur.** No pongas otro país: pregunta al PM.
- **Id proyecto:** usa «Id proyecto / Trabajo» (`customfield_10760`). «Id Proyecto / Mejora» (`customfield_11494`) no
  está en las pantallas de PRJA.
- **Campos que no están en la pantalla de un tipo** no se pueden enviar al crearlo: por ejemplo, Aplicación y País /
  Entidad en una Épica.
- **Si el sistema rechaza una opción** que está en el catálogo, este puede estar desactualizado: dilo y propón
  regenerarlo con los metadatos del sistema.

Un catálogo de ejemplo está en `config/ejemplo/`.
