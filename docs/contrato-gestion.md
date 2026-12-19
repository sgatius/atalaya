# Contrato de gestión v1

Cómo se conecta un **sistema de gestión de trabajo** a Atalaya: Jira, Azure DevOps, GitLab, GitHub, Redmine… El núcleo
de Atalaya y Claude solo hablan este contrato, así que añadir un sistema es añadir un plugin. Diseño general: SPEC §14.

## 1. El plugin adaptador

Es un plugin normal del market (`market/<id>/`, servidor MCP por stdio) que además declara en su `atalaya-plugin.json`:

```jsonc
"gestion": {
  "contrato": 1,
  "sistema": "jira",                    // identificador del sistema: jira | azure-devops | gitlab | github | redmine | …
  "nombre": "Jira",                     // nombre para mostrar
  "contenedor": "proyecto",             // cómo se llama en ese sistema lo que agrupa el trabajo (proyecto, repositorio…)
  "capacidades": ["epicas", "iteraciones", "estimacion", "camposPersonalizados", "transiciones", "consultaNativa"],
  "ambitoPor": ["todo", "epicas", "etiquetas", "area", "hito", "tablero", "consulta"],
  "prefijo": "jira_trabajo_"            // opcional; por defecto «<id con _ en vez de ->_trabajo_»
}
```

Y expone las herramientas de §3 con ese prefijo. Puede tener además todas las herramientas propias que quiera; Claude
las usa para lo que el contrato no cubre.

## 2. Modelo común

### Elemento

| Campo | Tipo | Notas |
|---|---|---|
| `clave` | texto | Identificador visible (`PRJA-123`, `#4521`, `grupo/proyecto#12`) |
| `url` | texto | Enlace para abrirlo en el sistema |
| `tipo` | `epica` · `historia` · `tarea` · `defecto` · `subtarea` · `otro` | Tipo común |
| `tipoNativo` | texto | Nombre en el sistema («Historia de Soporte») |
| `titulo` | texto | |
| `estado` | `por-hacer` · `en-curso` · `hecho` · `cancelado` | Estado común |
| `estadoNativo` | texto | |
| `responsable` | `{ id, nombre }` o `null` | |
| `prioridad` | texto o `null` | Nombre nativo |
| `estimacion` | número o `null` | Puntos, esfuerzo, peso: lo que use el sistema |
| `iteracion` | `{ id, nombre }` o `null` | Sprint, iteración o milestone actual |
| `padre` | `{ clave, titulo, tipo }` o `null` | Épica o elemento padre |
| `etiquetas` | texto[] | |
| `creado` · `actualizado` · `resuelto` | fecha ISO o `null` | |
| `descripcion` | texto Markdown | Solo en `detalle` |
| `extra` | objeto | Campos sin equivalente común: `{ "<nombre>": valor }` |

### Ámbito

Lo que acota el trabajo de un grupo o proyecto de la cartera. Lo construye Atalaya a partir del campo `trabajo` del nodo;
el adaptador lo traduce a su lenguaje (JQL, WIQL, filtros…).

```jsonc
{
  "contenedor": "PRJA",
  "por": "epicas",                  // uno de los ambitoPor que declara el plugin
  "valores": ["PRJA-12", "PRJA-40"],
  "consulta": "…",                  // solo con por = consulta (lenguaje nativo)
  "excluir": { "por": "epicas", "valores": ["PRJA-12"] }   // opcional: «sin clasificar» de un grupo
}
```

## 3. Herramientas

Todas devuelven un único bloque de texto con **JSON** (y `isError: true` con un mensaje claro si fallan). Las que
escriben en el sistema aceptan `dryRun: true`, que devuelve lo que se enviaría sin enviarlo.

| Herramienta | Entrada | Salida |
|---|---|---|
| `<prefijo>sesion` | — | `{ valida, url, mensaje }`; si no es válida, cómo iniciarla |
| `<prefijo>contenedores` | — | `{ contenedores: [{ clave, nombre }] }`: los espacios que ve el usuario (la app los lista al configurar un proyecto) |
| `<prefijo>valores` | `{ por, contenedor?, texto? }` | `{ valores: [{ valor, nombre, contenedor? }], hayMas, aviso? }`: épicas, etiquetas, áreas, hitos o tableros para acotar (del espacio o de todos) |
| `<prefijo>buscar` | `{ ambito, texto?, estado?, tipo?, max?, completo?, desdeMinutos? }` (`completo`: para el espejo, hasta 2000 y con `descripcion`; `desdeMinutos`: solo lo cambiado en ese tiempo); `estado` es uno común o `abiertos` (por hacer y en curso) | `{ elementos: Elemento[], total, truncado, consultaNativa }` (`truncado`: había más que `max`; con `desdeMinutos` añade `incremental: true`; sin esa marca el espejo toma la respuesta como la foto entera) |
| `<prefijo>detalle` | `{ clave, comentarios? }` | `{ elemento, comentarios: [{ autor, fecha, texto }], hijos: Elemento[] }` |
| `<prefijo>crear` | `{ contenedor, tipo, titulo, descripcion?, padre?, etiquetas?, prioridad?, responsable?, campos?, dryRun? }` | `{ clave, url }` o, con `dryRun`, `{ simulacion: true, envio }` |
| `<prefijo>actualizar` | `{ clave, titulo?, descripcion?, etiquetas?, prioridad?, campos?, dryRun? }` | `{ clave, cambiados: [...] }` o `{ simulacion: true, envio }` |
| `<prefijo>comentar` | `{ clave, texto }` (Markdown) | `{ id, fecha }` |
| `<prefijo>estados` | `{ clave }` | `{ estadoNativo, estado, transiciones: [{ id, nombre, destino }] }` |
| `<prefijo>cambiar_estado` | `{ clave, transicion }` (id o nombre) | `{ estadoNativo, estado }` |
| `<prefijo>iteraciones` | `{ contenedor, tablero? }` | `{ iteraciones: [{ id, nombre, estado: activa · futura · cerrada, inicio, fin }] }` |
| `<prefijo>metadatos` | `{ contenedor, tipo? }` | `{ tipos: [{ nombre, comun, subtarea }], prioridades: [...], campos: [{ id, nombre, tipo, obligatorio, enTipos, opciones: [{ id, valor }] }] }` |

- **`tipo` en `crear`:** acepta el tipo común (`historia`) o el nativo (`Historia de Soporte`).
- **`campos`:** son campos **nativos ya traducidos** (por ejemplo `{"customfield_10964": {"id": "19635"}}` en Jira). Se
  obtienen del catálogo con `pm_campos` (§4). El adaptador comprueba que se pueden enviar en ese tipo de elemento
  antes de llamar al sistema.
- **Validar antes de escribir:** con o sin `dryRun`, el adaptador comprueba contra el sistema (tipos, campos que se
  pueden enviar, opciones, obligatorios) y, si algo no vale, falla **sin escribir** y dice qué.
- **Confirmación:** escribir en el sistema exige siempre la confirmación del PM. Primero `dryRun`, después la llamada
  real. Las `pm_trabajo_*` lo hacen obligatorio: sin `confirmado: true` simulan.

## 4. Catálogos de campos

`config/sistemas/<conexión>/<contenedor>.json` describe los campos personalizados de un contenedor: id, nombre,
opciones con id/valor/alias, en qué tipos están y cómo se escriben (`escritura`):

| `escritura` | Se envía como | Ejemplo |
|---|---|---|
| `opcion-id` | `{"<campo>": {"id": "<id opción>"}}` | Lista de selección de Jira |
| `opcion-valor` | `{"<campo>": {"value": "<valor>"}}` | Jira, por valor |
| `valor` | `{"<campo>": "<valor>"}` | Campos de texto o selección de Azure DevOps |

Se genera con `<prefijo>metadatos` y se consulta con la herramienta `pm_campos` de Atalaya.

## 5. Qué hace Atalaya con todo esto

- **`config/conexiones.json`** (compartido, sin secretos) dice qué conexiones hay: `{ "jira-equipo": { "sistema":
  "jira", "nombre": "Jira del cliente", "url": "https://ejemplo.atlassian.net" } }`.
- **Cada nodo de la cartera** dice con qué conexión y contenedor trabaja, y cómo se acota (`trabajo`).
- **`pm-core`** ofrece a Claude herramientas comunes (`pm_trabajo_buscar`, `pm_trabajo_crear`…) que:
  1. resuelven el nodo;
  2. eligen el plugin activo del sistema de su conexión;
  3. traducen los nombres de campos con el catálogo;
  4. llaman a `<prefijo><acción>` a través de la pasarela.
- **La pasarela no enseña a Claude** las herramientas del contrato (`<prefijo>*`): Claude usa las comunes, y para lo que
  no cubren, las propias del plugin (p. ej. `jira_rank_issues`).
- **`pm_conexiones`** lista las conexiones, el plugin que atiende cada una y, con `comprobar`, su `<prefijo>sesion`.
- **La app** (fase C) sincroniza y calcula métricas llamando al mismo contrato.

## 6. Cómo añadir un sistema

1. Crea el plugin en `market/<id>/` (como cualquier otro: manifiesto, MCP por stdio, configuración y secretos).
2. Añade el bloque `gestion` con su `sistema` y lo que admite (`ambitoPor`, `capacidades`).
3. Implementa las 12 herramientas de §3 con el modelo común de §2. La referencia es `market/jira/src/trabajo.ts` (y sus
   pruebas en `market/jira/test/trabajo.test.mjs`).
4. Instálalo, crea su conexión en **Plugins → Conexiones** y asígnala a los grupos o proyectos que lo usen.

Ni la cartera, ni pm-core, ni la app cambian.
