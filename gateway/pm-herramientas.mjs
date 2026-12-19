// Catálogo de las herramientas de pm-core: nombre, descripción y parámetros que ve Claude. Su código, en pm-core.mjs.
import * as cartera from "../tools/cartera.mjs";
import * as eventos from "../tools/eventos.mjs";
import * as campos from "../tools/campos.mjs";
import * as memoria from "../tools/memoria.mjs";
import * as cambios from "../tools/cambios.mjs";
import * as informe from "../tools/informe.mjs";
import * as raid from "../tools/raid.mjs";
import * as actas from "../tools/actas.mjs";

const objeto = (props = {}, required = []) => ({ type: "object", properties: props, ...(required.length ? { required } : {}), additionalProperties: false });
const DRY = { confirmado: { type: "boolean", description: "Solo después de que el PM haya visto la simulación y confirmado en esta conversación. Sin él, la herramienta SIMULA (valida contra el sistema y enseña lo que enviaría) y no escribe nada" } };
const DONDE = {
  nodo: { type: "string", description: "Grupo o proyecto de la cartera (id, nombre o alias): de él salen la conexión y el contenedor" },
  conexion: { type: "string", description: "Opcional: id de la conexión (pm_conexiones) si no hay nodo y hay más de una" },
};
const CLAVE = { clave: { type: "string", description: "Clave del elemento en su sistema (p. ej. PRJA-123, #4521)" } };
const CAMPOS = { campos: { type: "object", description: "Campos personalizados por su NOMBRE y valor tal como los dice el PM (p. ej. {\"Producto\": \"<valor>\", \"País\": \"<valor>\"}). Se traducen con el catálogo (pm_campos); si un nombre o valor no está o es ambiguo, la herramienta falla sin escribir y hay que preguntar al PM", additionalProperties: true } };
const ESCRIBE = { readOnlyHint: false, destructiveHint: false, openWorldHint: true };
const LEE = { readOnlyHint: true, openWorldHint: true };

export const HERRAMIENTAS = [
  {
    name: "pm_cartera",
    description: "Árbol de la cartera del PM: grupos (programas o clientes) y proyectos que existen hoy (lo eliminado no cuenta), con su id, tipo y cómo se acota su trabajo (por épicas, etiquetas, áreas…). Úsala para saber qué proyectos lleva el PM o cómo están agrupados.",
    inputSchema: objeto(),
    annotations: { readOnlyHint: true },
  },
  {
    name: "pm_nodo",
    description: "Ficha de un grupo o proyecto de la cartera, buscándolo por id, nombre o alias (sin importar mayúsculas ni tildes): configuración efectiva con lo heredado de su grupo (cliente, conexión y contenedor en su sistema de gestión, rituales, umbrales), hijos con su ámbito y su ámbito de trabajo (qué parte del sistema de gestión —Jira, Azure DevOps, GitLab…— es suya). Úsala SIEMPRE antes de hablar de un proyecto; para ver su trabajo usa después pm_trabajo_buscar con el mismo nodo.",
    inputSchema: objeto({ nodo: { type: "string", description: "Id, nombre o alias del grupo o proyecto " } }, ["nodo"]),
    annotations: { readOnlyHint: true },
  },
  {
    name: "pm_contexto",
    description: "Grupo o proyecto que el PM tiene abierto ahora mismo en la app Atalaya. Úsala cuando el PM diga «este proyecto» o «este programa» sin nombrarlo.",
    inputSchema: objeto(),
    annotations: { readOnlyHint: true },
  },
  {
    name: "pm_conexiones",
    description: "Sistemas de gestión de trabajo que usa el PM (Jira, Azure DevOps, GitLab…): cada conexión con su URL, el plugin que la atiende y si está activo, y los catálogos de campos que hay. Con comprobar: true, además comprueba la sesión de cada sistema activo (y si su URL coincide con la del plugin).",
    inputSchema: objeto({ comprobar: { type: "boolean", description: "Comprobar también la sesión con cada sistema activo" } }),
    annotations: LEE,
  },
  {
    name: "pm_trabajo_buscar",
    description: "Elementos de trabajo (épicas, historias, tareas, defectos…) de un grupo o proyecto, en su sistema de gestión y acotados por su ámbito (sus épicas, etiquetas, área…). Devuelve el modelo común: clave, tipo, título, estado (por-hacer, en-curso, hecho, cancelado), responsable, iteración, padre… y la consulta nativa usada. Un grupo no tiene trabajo propio: se busca en cada uno de sus proyectos (cada uno en su espacio) y se devuelve por proyecto.",
    inputSchema: objeto({
      nodo: DONDE.nodo,
      texto: { type: "string", description: "Opcional: texto a buscar en título o descripción" },
      estado: { type: "string", enum: ["por-hacer", "en-curso", "hecho", "cancelado", "abiertos"], description: "Opcional: estado común (abiertos = por-hacer + en-curso)" },
      tipo: { type: "string", description: "Opcional: tipo común (epica, historia, tarea, defecto, subtarea) o nativo" },
      max: { type: "integer", minimum: 1, maximum: 200, description: "Máximo de elementos (por defecto 50)" },
    }, ["nodo"]),
    annotations: LEE,
  },
  {
    name: "pm_trabajo_detalle",
    description: "Detalle de un elemento de trabajo por su clave: todos sus datos en el modelo común, descripción, comentarios e hijos.",
    inputSchema: objeto({ ...CLAVE, ...DONDE, comentarios: { type: "boolean", description: "Incluir comentarios (por defecto sí)" } }, ["clave"]),
    annotations: LEE,
  },
  {
    name: "pm_trabajo_crear",
    description: "Crea un elemento de trabajo en el sistema de gestión del nodo (en su contenedor). Primero SIMULA (sin confirmado): enseña al PM el resultado, y solo si lo confirma en esta conversación repite la llamada con confirmado: true. Los campos personalizados van por su nombre en «campos».",
    inputSchema: objeto({
      ...DONDE,
      contenedor: { type: "string", description: "Opcional: contenedor (p. ej. proyecto de Jira) si no es el del nodo" },
      tipo: { type: "string", description: "Tipo común (epica, historia, tarea, defecto, subtarea) o nativo (p. ej. «Historia de Soporte»)" },
      titulo: { type: "string" },
      descripcion: { type: "string", description: "Markdown" },
      padre: { type: "string", description: "Opcional: clave del padre (épica, o historia en una subtarea)" },
      etiquetas: { type: "array", items: { type: "string" } },
      prioridad: { type: "string", description: "Opcional: nombre de la prioridad en el sistema" },
      responsable: { type: "string", description: "Opcional: id o correo del responsable" },
      ...CAMPOS, ...DRY,
    }, ["tipo", "titulo"]),
    annotations: ESCRIBE,
  },
  {
    name: "pm_trabajo_actualizar",
    description: "Cambia título, descripción, etiquetas, prioridad o campos personalizados de un elemento. Primero SIMULA (sin confirmado); solo con la confirmación del PM, confirmado: true.",
    inputSchema: objeto({
      ...CLAVE, ...DONDE,
      contenedor: { type: "string", description: "Opcional: contenedor del elemento, para traducir sus campos (por defecto el del nodo)" },
      titulo: { type: "string" }, descripcion: { type: "string", description: "Markdown" },
      etiquetas: { type: "array", items: { type: "string" } }, prioridad: { type: "string" },
      ...CAMPOS, ...DRY,
    }, ["clave"]),
    annotations: ESCRIBE,
  },
  {
    name: "pm_trabajo_comentar",
    description: "Añade un comentario (Markdown) a un elemento. Primero SIMULA (sin confirmado); solo con la confirmación del PM, confirmado: true.",
    inputSchema: objeto({ ...CLAVE, ...DONDE, texto: { type: "string", description: "Comentario en Markdown" }, ...DRY }, ["clave", "texto"]),
    annotations: ESCRIBE,
  },
  {
    name: "pm_trabajo_estados",
    description: "Estado actual de un elemento (común y nativo) y a qué estados puede pasar (transiciones).",
    inputSchema: objeto({ ...CLAVE, ...DONDE }, ["clave"]),
    annotations: LEE,
  },
  {
    name: "pm_trabajo_cambiar_estado",
    description: "Cambia el estado de un elemento con una de sus transiciones (id o nombre; ver pm_trabajo_estados). Primero SIMULA (sin confirmado); solo con la confirmación del PM, confirmado: true.",
    inputSchema: objeto({ ...CLAVE, ...DONDE, transicion: { type: "string", description: "Id o nombre de la transición o del estado destino" }, ...DRY }, ["clave", "transicion"]),
    annotations: ESCRIBE,
  },
  {
    name: "pm_trabajo_iteraciones",
    description: "Iteraciones (sprints, milestones…) del contenedor de un grupo o proyecto: nombre, estado, inicio y fin.",
    inputSchema: objeto({ nodo: DONDE.nodo, tablero: { type: "string", description: "Opcional: tablero, si el sistema tiene varios" } }, ["nodo"]),
    annotations: LEE,
  },
  {
    name: "pm_campos",
    description: "Catálogo de campos personalizados del contenedor de un nodo (o de conexion + contenedor): ids, opciones con sus ids, en qué tipos de elemento se pueden enviar y cuáles son obligatorios. Sin campo ni valor devuelve el catálogo; con campo, sus opciones; con campo y valor, la opción exacta y «campos», el objeto nativo listo para enviar; con solo valor, busca en todos los campos. pm_trabajo_crear y pm_trabajo_actualizar ya traducen solos: úsala para consultar opciones o resolver dudas, y para las herramientas propias del sistema (p. ej. customFields de jira_create_issue). Respeta sus avisos: nunca inventes un id.",
    inputSchema: objeto({
      nodo: { type: "string", description: "Grupo o proyecto de la cartera (id, nombre o alias)" },
      conexion: DONDE.conexion,
      contenedor: { type: "string", description: "Opcional: contenedor (p. ej. PRJA) si no es el del nodo" },
      campo: { type: "string", description: "Opcional: nombre, alias o id del campo (p. ej. «Producto», «país», «customfield_10964»)" },
      valor: { type: "string", description: "Opcional: nombre, alias o id de la opción que dice el PM " },
      tipo: { type: "string", description: "Opcional: tipo de elemento que se va a crear (p. ej. «Historia», «Épica») para saber si el campo se puede enviar o es obligatorio" },
    }),
    annotations: { readOnlyHint: true },
  },
  {
    name: "pm_memoria_leer",
    description: "Memoria de un grupo o proyecto: las notas guardadas de conversaciones anteriores (decisiones, acuerdos, riesgos, pendientes). En un grupo incluye las de sus proyectos. Léela antes de opinar sobre un proyecto.",
    inputSchema: objeto({ nodo: { type: "string", description: "Id, nombre o alias" }, buscar: { type: "string", description: "Opcional: solo las notas que contengan este texto" } }, ["nodo"]),
    annotations: { readOnlyHint: true },
  },
  {
    name: "pm_memoria_guardar",
    description: "Guarda una nota corta en la memoria de un grupo o proyecto. Úsala sin que te lo pidan cuando en la conversación salga algo que convenga recordar (una decisión, un acuerdo, un riesgo, un pendiente, un dato del proyecto), y dilo en una línea. Una idea por nota. Nunca guardes contraseñas, tokens ni datos personales sensibles, ni copies listados del sistema de gestión.",
    inputSchema: objeto({ nodo: { type: "string", description: "Id, nombre o alias" }, titulo: { type: "string" }, texto: { type: "string", description: "Markdown breve" } }, ["nodo", "titulo", "texto"]),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "pm_cambios",
    description: "Cambios documentales del PM (peticiones sobre issues: «Cambio con IA» o «Crear cambio» de la pantalla de Jira). Sin id, la lista; con id, la petición, las issues y el estado de sus propuestas o borradores.",
    inputSchema: objeto({ id: { type: "string", description: "Id del cambio (CHG-…)" } }),
    annotations: { readOnlyHint: true },
  },
  {
    name: "pm_cambio_estado",
    description: "Cambia el estado de un cambio. Al terminar tus propuestas o borradores pásalo a «review»; el PM aprueba, rechaza, entrega o cancela en la app.",
    inputSchema: objeto({ id: { type: "string" }, estado: { type: "string", enum: ["in_progress", "review"] } }, ["id", "estado"]),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "pm_documentos",
    description: "Documentos que el PM ha copiado de OneDrive/SharePoint a Atalaya (sources/). Sin ruta, la lista; con ruta, el contenido de los de texto (Word, Excel o PDF: léelos desde la pestaña Code o con las herramientas de OneDrive).",
    inputSchema: objeto({ ruta: { type: "string", description: "Opcional: ruta que devuelve la lista" } }),
    annotations: { readOnlyHint: true },
  },
  {
    name: "pm_espejo",
    description: "Foto local (solo lectura) del trabajo de un proyecto, o de los proyectos de un grupo, tal como se sincronizó por última vez: recuento por estado, novedades y elementos. No consulta el sistema: úsala para saber cómo va un proyecto y di de cuándo es la foto. Con «clave», el detalle guardado de un elemento.",
    inputSchema: objeto({ nodo: { type: "string" }, estado: { type: "string", enum: ["por-hacer", "en-curso", "hecho", "cancelado"] }, texto: { type: "string" }, clave: { type: "string" } }, ["nodo"]),
    annotations: { readOnlyHint: true },
  },
  {
    name: "pm_metricas",
    description: "Cifras calculadas de un grupo o proyecto sobre sus fotos locales: avance, bloqueadas, en revisión, paradas, cerradas y nuevas en 4 semanas (por proyecto y total), story points, qué requiere atención, ritmo semanal y avance por épica, la diferencia con hace una semana y la evolución de 12 semanas. Para «¿vamos mejor o peor?»: si un valor es null no hay historial de entonces, dilo. ÚSALA para «¿cómo va …?»: no cuentes los elementos a mano. Di de cuándo son las fotos.",
    inputSchema: objeto({ nodo: { type: "string" } }, ["nodo"]),
    annotations: { readOnlyHint: true },
  },
  {
    name: "pm_mi_semana",
    description: "Mi semana del PM en toda la cartera, sobre las fotos locales: qué requiere atención (bloqueadas, paradas), lo bloqueado/cerrado/creado y los cambios de estado de los últimos 7 días, notas apuntadas, cambios por revisar y avisos de fotos viejas. ÚSALA para «¿qué tengo esta semana?» o «¿en qué me fijo?».",
    inputSchema: objeto(),
    annotations: { readOnlyHint: true },
  },
  {
    name: "pm_informe",
    description: "Borrador del informe de estado de un grupo o proyecto (Markdown con las cifras ya calculadas, completado, bloqueos, parado, épicas y lo apuntado). Úsalo cuando el PM pida un informe o preparar un seguimiento: parte de él, redacta la valoración y los próximos pasos, no cambies las cifras y deja el estado verde/ámbar/rojo a decisión del PM. Con «nombre» devuelve un informe ya guardado.",
    inputSchema: objeto({ nodo: { type: "string" }, dias: { type: "integer", enum: [7, 14, 30] }, nombre: { type: "string", description: "Informe guardado a releer" } }, ["nodo"]),
    annotations: { readOnlyHint: true },
  },
  {
    name: "pm_informe_guardar",
    description: "Guarda en Atalaya el informe redactado (Markdown completo) para que el PM lo revise y exporte desde la ficha. Crea uno nuevo; no pisa los anteriores. Úsalo cuando el PM quiera conservarlo.",
    inputSchema: objeto({ nodo: { type: "string" }, texto: { type: "string" } }, ["nodo", "texto"]),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "pm_raid",
    description: "Registro RAID: riesgos, incidencias, supuestos, dependencias y decisiones de un grupo o proyecto (incluye los de sus proyectos) o, sin nodo, de toda la cartera, con severidad, vencidas y críticas sin acción. Úsala para «¿qué riesgos tengo?» o «¿qué decidimos?».",
    inputSchema: objeto({ nodo: { type: "string" }, tipo: { type: "string", enum: Object.keys(raid.TIPOS) }, incluirCerrados: { type: "boolean" } }),
    annotations: { readOnlyHint: true },
  },
  {
    name: "pm_raid_guardar",
    description: "Anota o actualiza un riesgo, incidencia, supuesto, dependencia o decisión. Cuando en la conversación salga uno, propónlo con esta herramienta: sin confirmado queda «propuesto» y el PM lo acepta en la app; con confirmado: true (solo si el PM te ha dicho que lo anotes) queda abierto. Para actualizar o cerrar una entrada existente («id») hace falta confirmado: true. Antes mira pm_raid para no duplicar. Probabilidad e impacto de 1 (bajo) a 3 (alto); no los inventes si el PM no da pie.",
    inputSchema: objeto({
      nodo: { type: "string" }, id: { type: "string", description: "Entrada existente (p. ej. R-2)" }, tipo: { type: "string", enum: Object.keys(raid.TIPOS) },
      titulo: { type: "string" }, descripcion: { type: "string" }, probabilidad: { type: "integer", enum: [1, 2, 3] }, impacto: { type: "integer", enum: [1, 2, 3] },
      responsable: { type: "string" }, accion: { type: "string", description: "Mitigación o siguiente paso" }, fechaLimite: { type: "string", description: "AAAA-MM-DD" },
      claves: { type: "array", items: { type: "string" }, description: "Issues relacionadas" }, acta: { type: "string", description: "Acta de la que sale" }, estado: { type: "string", enum: ["abierto", "cerrado"] }, confirmado: { type: "boolean" },
    }, ["nodo"]),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "pm_acta",
    description: "Actas de reunión de un grupo o proyecto. Sin nombre, la lista; con nombre, su texto. Para sacar acciones, decisiones y riesgos de un acta: léela, mira pm_raid para no duplicar y propón cada uno con pm_raid_guardar (tipo accion, decision o riesgo; acta: <nombre>).",
    inputSchema: objeto({ nodo: { type: "string" }, nombre: { type: "string" }, parte: { type: "integer", minimum: 1, description: "Las actas largas (transcripciones) vienen en partes" } }, ["nodo"]),
    annotations: { readOnlyHint: true },
  },
  {
    name: "pm_acta_guardar",
    description: "Guarda el acta o las notas de una reunión que el PM te pase (texto tal cual). Las líneas marcadas como acción quedan propuestas en el registro; el resto de acciones, decisiones y riesgos que veas propónlos con pm_raid_guardar.",
    inputSchema: objeto({ nodo: { type: "string" }, titulo: { type: "string" }, fecha: { type: "string", description: "AAAA-MM-DD (por defecto hoy)" }, texto: { type: "string" } }, ["nodo", "titulo", "texto"]),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "pm_actividad",
    description: "Últimas acciones registradas en Atalaya (herramientas usadas por la IA y sesiones de la pestaña Code), de la más reciente a la más antigua.",
    inputSchema: objeto({ limite: { type: "integer", minimum: 1, maximum: 100, description: "Cuántos eventos (por defecto 20)" } }),
    annotations: { readOnlyHint: true },
  },
  {
    name: "pm_abrir_app",
    description: "Abre la app Atalaya (el panel del PM: cartera, plugins, actividad, tutorial) en su navegador, arrancándola si no está en marcha. Con «nodo», abre directamente la ficha de ese grupo o proyecto. Úsala cuando el PM pida abrir Atalaya, el panel o la ficha de un proyecto.",
    inputSchema: objeto({ nodo: { type: "string", description: "Opcional: id, nombre o alias del grupo o proyecto cuya ficha abrir" } }),
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
];
