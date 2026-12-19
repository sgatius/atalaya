# Manual de Atalaya

Este manual cubre todo lo que hace falta para usar Atalaya: instalarlo, arrancarlo y trabajar con él cada día. Está pensado para project managers y no necesita conocimientos técnicos.

Si tienes prisa:
1. Haz doble clic en **«Instalar Atalaya.cmd»**.
2. Cierra Claude Desktop del todo y vuelve a abrirlo (el instalador ya lo ha conectado con Atalaya).
3. Sigue los «Primeros pasos» que aparecen en la pantalla de Atalaya.

---

## 1. Qué es Atalaya

Atalaya es tu copiloto para gestionar proyectos con la IA de Claude, con una licencia Claude Enterprise. Tiene dos partes que trabajan juntas:

| Parte | Qué es | Dónde la ves |
|---|---|---|
| **El servidor MCP de Atalaya** (la conexión con Claude) | Le da a Claude tus herramientas: tu cartera de proyectos, tu sistema de gestión (Jira u otro), SharePoint, notas… | Dentro de **Claude Desktop**: en el chat, en Cowork y en la pestaña Code |
| **La app Atalaya** | Tu panel: organizas la cartera, conectas los plugins y ves todo lo que ha hecho la IA | En el navegador, en `http://127.0.0.1:4810` |

Lo que conviene saber desde el principio:

- **Hablas con la IA en Claude Desktop**, la app que ya usas. No hay que instalar otra IA ni conseguir claves.
- **Todo se queda en tu portátil**, dentro de tu carpeta de Atalaya. Solo sale lo que Claude necesita para responderte y lo que se envía a los sistemas que conectas (tu sistema de gestión, SharePoint).
- **Nada se escribe en tu sistema de gestión (Jira…) ni en SharePoint sin que lo confirmes.** Claude te enseña lo que va a hacer y espera a que digas que sí.

> **Qué puedes hacer hoy:** organizar tu cartera, ver cómo va cada proyecto (Mi semana, métricas, issues y evolución),
> llevar riesgos, decisiones y memoria, sacar acciones de las actas, preparar informes y leer OneNote. Lo que todavía no
> está, como Excel, va en el apartado 16. Tu versión sale en el menú, debajo de «Atalaya».

---

## 2. Antes de empezar

Necesitas:

- **Un portátil con Windows 10 u 11.** No hace falta ser administrador.
- **Claude Desktop**, con la sesión iniciada con tu cuenta corporativa. Si no lo tienes, instálalo desde el Portal de empresa o desde claude.ai/download.
- **Acceso a tu sistema de gestión** (por ejemplo, Jira) con tu cuenta corporativa.
- **Conexión a internet.** Si trabajas fuera de la oficina, conecta antes la VPN si tu empresa lo exige para Jira o npm.
- **Unos 5 minutos.**

No hace falta instalar nada más a mano. Si falta **Node.js** (el motor que mueve Atalaya), el instalador lo instala solo, únicamente para tu usuario.

---

## 3. Instalación (doble clic)

1. Copia la carpeta de Atalaya que te han pasado a tu portátil (por ejemplo, descomprímela en *Descargas*).
2. Dentro de ella, haz **doble clic en «Instalar Atalaya.cmd»**.
3. Se abre una ventana negra que va contando lo que hace en 7 pasos. Normalmente tarda **entre 1 y 3 minutos**:
   1. Comprueba Node.js y Claude Desktop (si falta Node.js, lo instala con winget).
   2. Copia Atalaya a **`C:\Users\<tu usuario>\Atalaya`**.
   3. Instala sus dependencias y prepara la web.
   4. Instala los plugins básicos: **Jira** y **Notas**.
   5. **Conecta Atalaya con Claude Desktop**: lo añade como servidor MCP en la configuración de Claude Desktop (forma A del apartado 4), con copia de seguridad del fichero. Genera además la extensión, por si prefieres esa vía.
   6. Crea el acceso **«Atalaya»** en el Escritorio y en el menú Inicio.
   7. Abre Atalaya en el navegador.
4. Al final verás **«¡Listo!»** y los siguientes pasos. Pulsa una tecla para cerrar la ventana.
5. **Cierra Claude Desktop del todo y vuelve a abrirlo.** También hay que cerrarlo desde su icono en el área de notificación, junto al reloj: Claude Desktop solo carga Atalaya al arrancar.

**Si al final aparece «Queda pendiente»**, la ventana explica qué falta. Por ejemplo: «No se encuentra Claude Desktop». Resuélvelo y vuelve a hacer doble clic en el instalador: es seguro repetirlo.

**Si aparece «El instalador ha fallado»**, la ventana indica dónde está el registro (en `%LOCALAPPDATA%\Atalaya\instalador`). Mándalo a quien te dio Atalaya.

**Si la ventana se cierra o dice que PowerShell no ha podido ejecutar el instalador**, tu equipo no deja ejecutar guiones de PowerShell. Pide a IT que lo permita.

### Opciones del instalador (para usuarios avanzados)

Se escriben detrás del nombre al lanzarlo desde una consola, por ejemplo:
`"Instalar Atalaya.cmd" -Destino D:\Atalaya -Plugins "jira,atalaya-notes,onedrive"`

| Opción | Qué hace | Por defecto |
|---|---|---|
| `-Destino <carpeta>` | Dónde se instala | `%USERPROFILE%\Atalaya` |
| `-Plugins "a,b"` | Plugins que instala o actualiza | `jira,atalaya-notes` |
| `-Puerto <n>` | Puerto de la app | `4810` |
| `-SoloComprobar` | Solo revisa el equipo, sin instalar nada | — |
| `-NoInstalarHerramientas` | No usa winget; si falta Node.js, lo dice | — |
| `-SinAccesoDirecto` | No crea los accesos | — |
| `-NoAbrir` | No abre nada al terminar | — |
| `-SinRegistrarClaude` | No añade Atalaya a la configuración de Claude Desktop (para usar la extensión o la pestaña Code) | — |

Códigos de salida:

| Código | Significado |
|---|---|
| 0 | Todo listo |
| 1 | PowerShell no pudo ejecutar el instalador |
| 2 | Queda algo pendiente (se explica al final) |
| 3 | Ha fallado (indica la ruta del registro) |

---

## 4. Conectar Atalaya con Claude Desktop

Para que Claude pueda usar tu cartera, tu sistema de gestión y el resto de plugins, Claude Desktop tiene que cargar el **servidor MCP de Atalaya**. Puede hacerlo de tres formas.

**Usa solo una.** Con dos a la vez Claude vería las herramientas repetidas.

| Forma | Cuándo usarla | ¿Necesita extensiones? | Qué tienes que hacer |
|---|---|---|---|
| **A. MCP en la configuración de Claude Desktop** | Siempre que se pueda. **Recomendada** | No | Nada: lo hace el instalador. O pulsa **«Conectar»** en Inicio. Después, reiniciar Claude Desktop |
| **B. Extensión de Claude Desktop** | Si tu organización prefiere extensiones o el admin la publica para todos | Sí | Instalarla desde Ajustes → Extensiones |
| **C. Pestaña Code sobre tu carpeta** | Si tu organización **no permite extensiones ni MCP locales**, o para trabajo largo | No | Abrir la carpeta en la pestaña Code |

En Atalaya → Inicio → paso 1 → **«Otras formas»** tienes las tres, con sus botones.

### Cómo saber qué forma usar

1. **¿Tu organización permite extensiones de escritorio?** Pregúntalo a quien administra Claude en tu organización.
   - **Sí, y el admin ha publicado «Atalaya»:** usa **B**. Aparece en Claude Desktop → Ajustes → Extensiones y se instala con un clic.
   - **En cualquier otro caso:** usa **A**. No depende de las extensiones.
2. **¿A no funciona** (por ejemplo, Claude Desktop no carga Atalaya tras reiniciarlo)? Usa **C**: no requiere instalar nada en Claude Desktop.

### A. MCP en la configuración de Claude Desktop (recomendada)

Claude Desktop puede cargar servidores MCP locales que se declaran en su fichero de configuración, `claude_desktop_config.json`.

**Automático.** El instalador ya lo hace en el paso 5. Si no lo hizo, o si quieres repetirlo:
- En Atalaya → Inicio → **«Conectar»**.
- O, en una consola dentro de tu carpeta de Atalaya: `node bin\pm claude registrar`.

En los dos casos:
- se hace una **copia de seguridad** del fichero (`…antes-de-atalaya-<fecha>.bak`);
- se añade solo la entrada `atalaya`, sin tocar nada más;
- después hay que **cerrar Claude Desktop del todo** (también desde el área de notificación) **y volver a abrirlo**.

Para ver el estado: `node bin\pm claude estado`.

**A mano.** Si prefieres hacerlo tú, o el automático no encuentra el fichero:

1. Averigua dónde está Node.js. En una consola, `where node` te da una ruta como `C:\Program Files\nodejs\node.exe`.
2. Abre la configuración de Claude Desktop: **Ajustes → Desarrollador → «Editar configuración»**. Se abre la carpeta con `claude_desktop_config.json`; ábrelo con el Bloc de notas.
   - En la versión de la tienda de Windows suele estar en `%LOCALAPPDATA%\Claude-Data\claude_<id>\`.
   - En la clásica, en `%APPDATA%\Claude\`.
3. Añade dentro de `"mcpServers"` la entrada `atalaya`. Si `"mcpServers"` no existe, créalo. **No borres lo que ya haya.** Las barras van dobles (`\\`):

```json
{
  "mcpServers": {
    "atalaya": {
      "command": "C:\\Program Files\\nodejs\\node.exe",
      "args": ["--no-warnings", "C:\\Users\\<tu usuario>\\Atalaya\\gateway\\index.mjs"],
      "env": {
        "ATALAYA_ROOT": "C:\\Users\\<tu usuario>\\Atalaya",
        "ATALAYA_LANZADOR": "config"
      }
    }
  }
}
```

4. Guarda, cierra Claude Desktop del todo y vuelve a abrirlo.

Para **quitarlo**:
- En Atalaya → Inicio → «Otras formas» → **Quitar**.
- O con `node bin\pm claude quitar`.
- O borrando a mano la entrada `atalaya`.

### B. Extensión de Claude Desktop

**Si el admin la ha publicado para la organización:** Claude Desktop → **Ajustes → Extensiones**, busca «Atalaya» y pulsa **Instalar**. Deja vacío «Carpeta de Atalaya» si instalaste en la carpeta por defecto.

**Si no, desde el fichero:**
1. En Atalaya → Inicio → «Otras formas» → **«Mostrar el fichero»**. Se abre su carpeta con `atalaya.mcpb` seleccionado (está en `Atalaya\dist\`).
2. En Claude Desktop: **Ajustes → Extensiones → Ajustes avanzados → «Instalar extensión…»** y elige ese fichero.
3. Comprueba que «Carpeta de Atalaya» es tu carpeta y pulsa **Instalar**.

> **Ojo:** hacer **doble clic** en el `.mcpb` no funciona. Windows no lo asocia con Claude Desktop y te enseña una lista de programas donde no aparece Claude.

Si instalas la extensión, **quita la forma A** (Inicio → «Otras formas» → Quitar) para no tener las herramientas repetidas.

**Para el administrador de Claude en tu organización:**
- Puede publicar la extensión para toda la organización desde la administración de Claude: extensiones de escritorio propias, disponible para Owners de Team y Enterprise.
- El paquete se genera en una carpeta de Atalaya con `npm run ext:pack -- --org` y queda en `dist\atalaya-org.mcpb`.
- La carpeta es opcional. Si se deja vacía, la extensión usa `C:\Users\<usuario>\Atalaya`.

### C. Pestaña Code sobre tu carpeta (sin extensiones)

Tu carpeta de Atalaya ya trae su propia configuración MCP (`.mcp.json`), que la pestaña Code de Claude Desktop carga sola:

1. Claude Desktop → pestaña **Code** → abre una **carpeta local** → tu carpeta de Atalaya (`C:\Users\<tu usuario>\Atalaya`).
2. La primera vez, acepta usar el servidor **atalaya** y los ajustes del proyecto.
3. Trabaja normalmente. Además, en esta forma la app ve las **sesiones completas** (Actividad → Sesiones).

Solo dejaría de funcionar si tu organización también bloquea los servidores MCP de los proyectos en Claude Code.

### Comprobar que Claude ve Atalaya

Abre un chat nuevo (o una sesión de la pestaña Code) y escribe:

> ¿Qué proyectos llevo en Atalaya?

Claude usará la herramienta `pm_cartera`. En Atalaya → **Inicio**, el paso «Conectar Atalaya con Claude Desktop» se marcará e indicará por qué vía entró Claude (configuración o extensión). En **Actividad** verás la llamada.

Actualizar Atalaya **no** obliga a repetir la conexión, sea cual sea la forma.

---

## 5. Arrancar y parar Atalaya

Hay dos cosas que «se arrancan», y son independientes:

| Qué | Cómo se arranca | ¿Hace falta para usar la IA? |
|---|---|---|
| **El servidor MCP de Atalaya** (lo que usa Claude) | **Solo**: lo arranca Claude Desktop al abrirse (formas A y B) o al abrir la carpeta en la pestaña Code (forma C) | Sí, y no tienes que hacer nada |
| **La app Atalaya** (tu panel en el navegador) | **Sola**, en segundo plano y sin ventana, cuando Claude Desktop carga Atalaya. Se para al cerrar Claude Desktop | **No.** Claude puede usar tu cartera y tu sistema de gestión con la app cerrada |

Con Claude Desktop abierto, la app está siempre en **http://127.0.0.1:4810**; guárdala en favoritos. Si se cae, vuelve a arrancarse sola en unos segundos.

**Para que no arranque sola:** Atalaya → Inicio → paso 1 → «Ver» u «Otras formas» → desmarca **«Arrancar esta web sola con Claude Desktop»**.

**Formas de abrir la app:**
- **En el navegador:** http://127.0.0.1:4810, mientras Claude Desktop esté abierto.
- **Pídeselo a Claude:** «**Abre Atalaya**» o «abre la ficha de Norte en Atalaya». Si la app no estaba en marcha, Claude la arranca y la abre en tu navegador.
- **Sin Claude Desktop:** doble clic en el acceso **«Atalaya»** del Escritorio, o búscalo en el menú Inicio de Windows. Su icono es una torre de vigía con su luz.
  - Se abre una ventana pequeña minimizada en la barra de tareas: es el motor de la app.
  - El navegador se abre en **http://127.0.0.1:4810**.
  - Si ya estaba abierta, solo se abre el navegador.
- Si ya está en marcha, basta con abrir **http://127.0.0.1:4810** en el navegador (puedes guardarlo en favoritos).
- **Para usuarios avanzados:** en una consola dentro de tu carpeta, `node bin\pm app --abrir`. Con `--port 4820` usa otro puerto.

**Para parar la app:**
- Si arrancó sola, se para al cerrar Claude Desktop.
- Si la abriste con el acceso, cierra su ventana «Atalaya» de la barra de tareas.

Lo que Claude haga mientras la app está cerrada queda registrado y lo verás en Actividad al abrirla. Si algo falla al arrancar, el registro está en `.pm\app.log`, dentro de tu carpeta.

---

## 6. Primer uso: bienvenida, tutorial y primeros pasos

El menú de la izquierda tiene dos bloques: arriba lo del día a día (Inicio, Cartera, Riesgos, Memoria y las pantallas que
añadan los plugins, como Microsoft 365) y debajo lo ocasional (Cambios, Actividad, Plugins y Ayuda). Se puede dejar solo con iconos con la flecha redonda de su borde; Atalaya lo recuerda.

### Apariencia: modo y colores

En **Apariencia**, abajo en el menú, eliges el modo (**Claro**, **Oscuro** o **Como el equipo**, que sigue a Windows) y los
colores de cada uno:

| Modo | Colores |
|---|---|
| Claro | Niebla, Cielo, Salvia, Arena y Papel |
| Oscuro | Grafito, Medianoche, Bosque, Brasa y Carbón |

- El cambio se ve al momento y cada modo recuerda sus colores. Se guarda en ese navegador.
- Verde, ámbar y rojo significan lo mismo en todos, y los gráficos no cambian de color.
- Las pantallas de Jira, Microsoft 365 y Notas usan los mismos colores si el plugin está actualizado. Excalidraw tiene su propio
  modo claro u oscuro.

La primera vez que abres Atalaya aparece una **bienvenida** con dos opciones.

**El tutorial** (Ayuda → Tutorial) tiene doce lecciones cortas con un diagrama animado:
1. Cómo encaja todo.
2. Tu cartera: grupos y proyectos.
3. Tu sistema de gestión y el ámbito de cada proyecto.
4. El espejo: la foto de cada proyecto.
5. Seguimiento: Mi semana, grupos, evolución e informes.
6. Memoria de cada proyecto.
7. Riesgos y decisiones.
8. Cambios con IA sobre issues.
9. Cómo pedírselo a Claude.
10. ¿Chat o pestaña Code?
11. Ver lo que ha hecho la IA.
12. Plugins.

Se avanza con «Siguiente» o con las flechas del teclado. Al final de algunas lecciones hay una frase para probar en Claude.

**Los primeros pasos** (pantalla de Inicio) son una lista que se marca sola según avanzas, con un botón para cada paso.
Cuando están todos, se pliegan e Inicio muestra tu cartera:

| Paso | Cómo se completa |
|---|---|
| Conectar Atalaya con Claude Desktop | Se marca cuando Claude usa Atalaya por primera vez, y dice por qué vía. Botones «Conectar» y «Otras formas» (apartado 4) |
| Crear tu cartera | Se marca cuando tienes al menos un grupo o proyecto tuyo. La cartera de ejemplo no cuenta |
| Conectar tu sistema de gestión (Jira, Azure DevOps…) | Se marca cuando tienes una conexión y el plugin de su sistema está activo (apartado 8) |
| Decir qué trabajo es de cada proyecto | Se marca cuando todos tus proyectos tienen su ámbito de trabajo completo (apartado 7) |
| Primera pregunta a Claude sobre tu cartera | Pregúntale algo sobre tu cartera en Claude Desktop |
| Trabajar en la pestaña Code sobre tu carpeta | Ver el apartado 9 |

---

## 7. Tu cartera: grupos y proyectos

La cartera es el corazón de Atalaya: dónde organizas **todos tus proyectos**.

### Grupos y proyectos

- **Grupo:** agrupa proyectos. Puede ser un programa, un cliente o una cuenta, por ejemplo **PROGRAMA ALFA**. Un grupo puede contener proyectos y también otros grupos (subgrupos).
- **Proyecto:** lo que gestionas día a día, por ejemplo **NORTE**, **SUR** o **ESTE** dentro de ALFA.
- Un proyecto también puede ir **suelto**, sin grupo, como **INDEPENDIENTE**.

```
PROGRAMA ALFA        (grupo)
├─ NORTE          (proyecto)
├─ SUR           (proyecto)
└─ ESTE             (proyecto)
INDEPENDIENTE            (proyecto)
```

### Crear, editar y mover

- **Nuevo grupo / Nuevo proyecto**, arriba a la derecha de Cartera. Eliges dónde va («Dentro de»).
- Desde un grupo puedes crear directamente un **Proyecto** o un **Subgrupo** dentro de él.
- **Editar:** abre un nodo y pulsa «Editar». Puedes cambiar:
  - el nombre;
  - los **alias** (otros nombres con los que lo mencionas al hablar con Claude, por ejemplo «nor»);
  - el cliente, el contrato y el estado;
  - el **trabajo**: con qué conexión y espacio trabaja y qué parte es suya (ver «El trabajo de cada proyecto»).
- **Mover:** arrastra un nodo sobre un grupo. Para sacarlo a la raíz, suéltalo en el hueco libre del árbol.
- **Agrupar más tarde:** si creaste proyectos sueltos y luego ves que van juntos, crea el grupo y márcalos en
  «Incluir proyectos que ya existen sin grupo»; o edita un proyecto y elige su **Grupo**. Conservan memoria y espejo.
- **Un proyecto que crece:** edítalo y cambia su tipo a *Grupo*. Así podrás meterle subproyectos.
- **Eliminar:** abre el nodo, pulsa **⋯** (junto a «Editar») y elige **Eliminar**. Puedes **moverlo a la papelera** (se puede restaurar) o
  **eliminarlo definitivamente**: borra su carpeta (configuración, memoria, foto e historial de cifras), los cambios sobre
  sus issues y lo suyo que hubiera en la papelera; en un grupo, con todos sus proyectos. No se borran el registro de
  Actividad ni tus conversaciones con Claude.
  - Si es un grupo con contenido, Atalaya te enseña lo que contiene y te pide confirmación para eliminarlo todo.
  - Solo se quita de tu cartera: tu sistema de gestión (Jira…) y SharePoint no se tocan.

### La papelera

Lo que eliminas no se borra: va a la **papelera**, que está debajo del árbol, en Cartera.

- Con **Restaurar** vuelve a su grupo, con todo lo que contenía.
- Si su grupo ya no existe, vuelve a la raíz de la cartera.
- Si mientras tanto creaste otro con el mismo identificador, Atalaya no lo restaura para no duplicarlo, y te lo dice.

### La cartera de ejemplo

Si quieres practicar antes de crear la tuya, en Inicio o en Cartera pulsa **«Probar con el ejemplo»** o **«Crear la cartera de ejemplo»**. Se crean PROGRAMA ALFA (con NORTE, SUR y ESTE) y INDEPENDIENTE.

- **Son datos inventados:** el espacio ALFA y las épicas no son los tuyos, y los rituales, umbrales y contratos son de muestra.
- **Van marcados:** en el árbol llevan «ej.» y en su ficha la etiqueta **ejemplo**. Claude también sabe que son de ejemplo.
- **Para quitarlos:** pulsa **«Vaciar cartera de ejemplo»** (en Inicio o en el aviso de Cartera). Se van a la papelera, así que puedes restaurarlos.
- **Lo tuyo no se toca:**
  - Si metiste un proyecto tuyo dentro de un grupo de ejemplo, ese grupo se conserva con tu proyecto. Muévelo después adonde quieras.
  - Editar un nodo de ejemplo no le quita la marca: para trabajar de verdad, mejor crea tus propios grupos y proyectos.
  - Si ya tienes un grupo tuyo con el mismo identificador (por ejemplo, tu ALFA real), el ejemplo no lo pisa: simplemente no crea esa parte.

### Herencia: lo que el grupo pasa a sus proyectos

Lo que defines en un grupo lo **heredan** sus proyectos, a menos que un proyecto lo cambie para sí mismo. Se hereda:
- el cliente;
- la **conexión** con tu sistema de gestión (el espacio es de cada proyecto);
- los rituales (seguimiento semanal, comité…);
- los umbrales de alerta;
- las plantillas.

En la ficha verás la marca **«heredado de PROGRAMA ALFA»** junto a esos datos.

### El trabajo de cada proyecto (ámbito)

El trabajo de tus proyectos está en un **sistema de gestión**: hoy Jira, mañana quizá Azure DevOps, GitLab u otro.

- **Un grupo** tiene nombre, alias, cliente (opcional) y conexión. No tiene trabajo propio: es **la suma de sus
  proyectos**, y al preguntar por él Claude consulta cada uno en su espacio y te dice de cuál sale cada cosa.
- **Un proyecto** dice en qué **espacio** está su trabajo (en Jira, el proyecto: `PRJA`, `PRJB`…) y qué parte es suya.

En la ficha, **Editar → Trabajo**:

| Campo | Qué es |
|---|---|
| **Conexión** | El sistema (apartado 8). Se hereda del grupo; si solo tienes una, no hace falta elegirla |
| **Espacio** (solo proyectos) | Se elige de la lista de los que ves en el sistema. Si no hay sesión, pulsa **Iniciar sesión** |
| **Qué parte del espacio** | Todo el espacio, épicas, etiquetas, áreas, hitos, un tablero o una consulta propia (avanzado) |

Las épicas, etiquetas, áreas, hitos y tableros se eligen de una lista que se filtra al escribir: la del espacio elegido
o, si no hay espacio, la de todos (los hitos necesitan espacio). La consulta propia se escribe a mano.

Ejemplo: en el grupo PROGRAMA ALFA, NORTE usa el espacio `PRJA` con sus épicas y SUR el espacio `PRJB`
entero.

### Mi semana

Es lo primero de **Inicio**. Arriba, cuatro cifras de toda la cartera: **bloqueadas**, **paradas**, **riesgos vencidos** y
**cerradas en 7 días**. Pulsa una para ir a su lista. El color solo aparece cuando algo pide atención:

| Color | Cuándo |
|---|---|
| Rojo en bloqueadas | Alguna lleva 7 días o más sin cambios (se puede cambiar) |
| Ámbar en paradas | Alguna lleva 28 días o más sin cambios (se puede cambiar) |
| Rojo en riesgos vencidos | Hay alguno con la fecha límite pasada |

Los 7 y 28 días se cambian con el engranaje de **Mi semana**, o con «cambiar» en el Resumen de una ficha. Valen para toda la
cartera y se cuentan desde el último cambio de la issue: si alguien la edita, la cuenta vuelve a empezar.

Debajo: avisos (proyectos sin foto o con foto vieja), cambios por revisar, una tabla por proyecto con
lo cerrado y lo nuevo en 7 días, lo que **se ha bloqueado**, lo que **requiere atención** y lo apuntado en memoria. Sale
de las fotos del espejo. «Copiar para Claude» copia la petición para que te lo priorice.

- **Requiere atención** se puede filtrar por la persona asignada, con cuántas tiene cada una (también en el Resumen de cada
  grupo o proyecto).
- Los **riesgos propuestos** se aceptan o descartan ahí mismo.

### Cómo va un grupo

La ficha de cada grupo o proyecto tiene cinco pestañas: **Resumen** (cómo va; es la que se abre), **Issues** (la foto del
sistema de gestión y la sincronización), **Seguimiento** (riesgos, actas y memoria), **Informes** y **Configuración** (datos,
ámbito de trabajo y, en un grupo, su contenido).

El **Resumen**, calculado sobre las fotos del espejo de sus proyectos, muestra: una **comparativa por proyecto**
(avance con su barra, story points, bloqueadas, en revisión, paradas, cerradas y nuevas en 4 semanas), **qué requiere atención**, el
**ritmo** de 12 semanas (creadas y cerradas) y el **avance por épica**. No cuentan las épicas ni lo descartado;
«bloqueada» es un estado o etiqueta de bloqueo y «parada», en curso sin cambios en 14 días.

### Riesgos y decisiones (RAID)

En el menú **Riesgos** (toda la cartera) y en cada ficha anotas **riesgos, incidencias, supuestos, dependencias y
decisiones**. Un riesgo lleva probabilidad e impacto (severidad = producto, de 1 a 9), responsable, acción y fecha límite.

- La lista se agrupa **por proyecto** (primero los que tienen más cosas vencidas o sin acción), **por gravedad** o sin agrupar;
  Atalaya recuerda lo que elijas. Cada grupo dice cuántos hay vencidos, sin acción y por aceptar, y se puede plegar.
- Se señala lo **vencido** y lo crítico (severidad 6 o más) **sin acción**; también salen en Mi semana.
- Lo que Claude detecta en una conversación queda **propuesto**: lo aceptas o lo descartas. Si le dices «anótalo», entra
  ya abierto.
- Los abiertos y las decisiones del periodo salen en el informe.

### Actualizar el seguimiento pidiéndoselo a Claude

No hace falta rellenar nada a mano: en Claude Desktop puedes decirle, por ejemplo:

| Quieres | Pídelo así |
|---|---|
| Anotar un riesgo | «Anota como riesgo en Sur que el proveedor va con retraso» |
| Cambiar o cerrar uno | «Cierra el riesgo R-2 de Sur» (te lo enseña y lo confirmas) |
| Guardar una reunión | «Guarda estas notas como acta de Norte y saca las acciones» |
| Recordar algo | «Apunta en Norte que el comité se mueve al jueves» |
| Guardar un informe | «Redacta el informe de Sur de las dos últimas semanas y guárdalo» |

Lo que Claude detecta por su cuenta queda **propuesto** hasta que lo aceptas. El seguimiento **no se actualiza solo** con
los cambios de Jira: las cifras sí (con la sincronización), pero riesgos, actas y memoria cambian cuando tú o Claude lo anotáis.

### Actas que se convierten en acciones

En la pestaña **Seguimiento**, **Actas → Nueva acta**: pega las notas de la reunión o pulsa **Subir transcripción** (`.vtt` o `.docx` de
Teams, `.srt`, `.txt`): se quitan los tiempos y quedan las intervenciones por persona. En una transcripción las acciones
van en lo hablado, así que usa «Copiar para Claude: sacar acciones».

- Las líneas «**Acción:** …», «**TODO:** …», «Pendiente: …» o «- [ ] …» se detectan solas, con **@responsable** y fecha
  (`15/01`), y quedan **propuestas** en Riesgos y decisiones para que las aceptes.
- Para lo escrito en prosa, «**Copiar para Claude: sacar acciones**»; o pásale las notas directamente: «guarda estas notas
  como acta de Sur y saca las acciones».
- Las acciones vencidas salen en Mi semana y las abiertas, en el informe.

### Informes de estado

En la pestaña **Informes** de un grupo o proyecto, **Generar informe** (últimos 7, 14 o 30 días) crea un documento con las
cifras, lo completado, bloqueos, trabajo parado, épicas abiertas y lo apuntado en memoria. El **estado general** y la
**valoración** quedan en blanco para ti.

- **Editar** antes de enviar; los cambios se guardan.
- **Copiar** (con formato, para el correo), **Word** o **PDF / imprimir**.
- Cada informe queda guardado en la ficha; generar otro no pisa los anteriores.
- Con Claude: «redacta el informe de PROGRAMA ALFA con tu valoración y guárdalo».

### Evolución en el tiempo

Cada sincronización guarda las cifras del día de cada proyecto. En la ficha de un grupo o proyecto verás la evolución de
12 semanas, y en Mi semana y la vista de grupo, la diferencia con hace una semana. El avance (total y cerradas) se
reconstruye hacia atrás de forma aproximada; bloqueadas, en revisión y paradas existen desde que se empieza a guardar.
Si cambias el ámbito de un proyecto, su historial empieza de nuevo.

### El espejo: estado del proyecto

En la pestaña **Issues** de cada proyecto, **Estado en el sistema de gestión** muestra una foto local de su ámbito (sus épicas,
tablero…): recuento por estado, novedades desde la foto anterior y cada elemento con su descripción. Es de **solo
lectura**: desde Atalaya no se actualiza el sistema por esta vía.

- **Filtrar por estado:** pulsa Por hacer, En curso, Hecho o Cancelado, con cuántos hay de cada uno; «Todas» quita el
  filtro. También puedes buscar por clave, título o persona.
- **Agrupar por épica** (marcado de serie) junta cada elemento bajo su épica, con una barra de avance y cuántos hay hechos
  (lo cancelado no cuenta); las subtareas van
  debajo de su historia. Lo que no cuelga de ninguna queda en «Sin épica».
- **Sincronizar ahora** la trae entera en el momento.
- Las sincronizaciones automáticas traen solo lo cambiado desde la anterior, y una vez al día la foto entera. Hasta esa
  completa, algo que salga del ámbito (movido, borrado, otra épica) puede seguir apareciendo.
- **Sincronizar solo cada…** viene apagado; al activarlo vale para todos los proyectos (15 min, 30 min —recomendado—,
  1 h o 4 h) mientras Atalaya esté en marcha. Si no hay sesión, lo indica y no abre el navegador.
- Se guarda en la carpeta `espejo` del proyecto. No incluye comentarios ni adjuntos.

### Memoria de cada grupo y proyecto

Claude guarda en notas cortas lo que conviene recordar (decisiones, acuerdos, riesgos, pendientes) y te lo dice al
hacerlo. También puedes pedírselo: «apunta en SUR que…». Están en el menú **Memoria** (pestaña **Mapa**: cada grupo es un sol con sus proyectos en órbita y las notas como lunas; toda la cartera, por grupo o proyecto, con buscador), en cada ficha y como ficheros en
la carpeta `memoria` de cada nodo. Si eliminas un nodo, su memoria va con él a la papelera.

Una nota que parezca llevar una contraseña o un token se rechaza.

Claude solo conoce los grupos y proyectos que existen: `cartera/INDICE.md` se actualiza solo con cada cambio.

### Pedir a Claude sobre un grupo o proyecto

En la ficha de cualquier nodo, el botón **«Copiar para Claude»** hace dos cosas:
- Copia una petición lista para pegar en Claude Desktop (por ejemplo: *«Usa Atalaya: ¿cómo va el grupo PROGRAMA ALFA?…»*).
- Marca ese nodo como **«abierto para Claude»**: si en Claude dices «este proyecto», sabrá a cuál te refieres.

### Cómo pedírselo a Claude

Habla con normalidad y nombra el grupo o proyecto (o su alias). Si no usa tus datos, empieza con «usa Atalaya».

| Quieres saber | Pídelo así |
|---|---|
| Qué mirar primero | «¿Qué tengo esta semana?» · «¿En qué me fijo hoy y por qué?» |
| Cómo va | «¿Cómo va PROGRAMA ALFA?» · «Compara Norte y Sur» |
| Si mejora o empeora | «¿Vamos mejor o peor que hace un mes?» · «¿Han subido las bloqueadas esta semana?» |
| Bloqueos y atascos | «¿Qué está bloqueado en Sur y desde cuándo?» · «¿Qué hay parado en revisión?» |
| Personas | «¿Qué tiene asignado Ana en Norte?» · «¿Quién acumula más bloqueadas?» |
| Épicas | «¿Qué épicas van más retrasadas?» · «¿Cómo va la épica PRJA-5344?» |
| Detalle | «Dame el detalle de PRJB-123 con sus comentarios» (consulta Jira en vivo) |
| Recordar | «Apunta en Sur que…» · «¿Qué acordamos sobre Norte?» |
| Informes | «Redacta el informe de Sur de las dos últimas semanas y guárdalo» · «Resume el último informe en cinco líneas» |
| Riesgos y decisiones | «¿Qué riesgos tengo abiertos?» · «Anota como riesgo en Sur que…» · «¿Qué decidimos sobre…?» · «Mira lo bloqueado y proponme riesgos» |
| Reuniones | «Guarda estas notas como acta de Norte y saca las acciones» · «¿Qué acciones tengo vencidas?» |
| Preparar reuniones | «Prepárame el seguimiento de ALFA: avance, bloqueos y preguntas por responsable» |
| Cambiar algo en Jira | «Crea en Norte una historia…» (primero te enseña la simulación) |
| Abrir la app | «Abre la ficha de Sur» |

**Consejos**
- Las cifras salen de la **foto** del espejo: pregunta «¿de cuándo es la foto?» o pide «consúltalo en Jira ahora».
- Pide el formato: «en una tabla», «en cinco líneas para un correo».
- Si una cifra te sorprende, pide «enséñame las issues que cuentas».

---

## 8. Tu sistema de gestión (Jira y otros)

Atalaya habla con tu sistema de gestión de trabajo a través de **conexiones** y **plugins**:

- **Una conexión** dice qué sistema usa el equipo y su URL (por ejemplo, «Jira del cliente»). Se guarda en
  `config/conexiones.json`, sin contraseñas, y se puede compartir con el equipo.
- **Un plugin por sistema** sabe hablar con él y se encarga del inicio de sesión. Hoy hay plugin para **Jira**. Otro
  sistema (Azure DevOps, GitLab…) es otro plugin del Market que sigue el mismo contrato (`docs/contrato-gestion.md`): ni
  tu cartera ni tu forma de pedirle cosas a Claude cambian.

### Conexiones

**Plugins → Conexiones → Nueva conexión**: elige el sistema, ponle un nombre y su URL. Cada tarjeta dice si está
**lista** (su plugin está activo), qué grupos y proyectos la usan y qué catálogos de campos tiene. No se puede quitar una
conexión que usa algún nodo: cámbiales antes la conexión.

### Jira: instalar y configurar

1. **Plugins → Instalados → Jira → Configurar.** Si no aparece, instálalo antes en **Plugins → Market**.
2. La **URL de Jira** es lo único obligatorio. Si tu equipo ya tiene su conexión con la URL, viene puesta; si no,
   escríbela (por ejemplo `https://<tu-instancia>.atlassian.net`).
3. Pulsa **Guardar**. El plugin pasa a **activo** y Claude puede usarlo al momento, sin reiniciar nada.
4. Comprueba que la URL coincide con la de tu conexión: pídele a Claude «**comprueba mis conexiones**».

### Iniciar sesión (SSO)

**La app te lo pide sola:** al abrirla (y cada pocos minutos) comprueba la sesión de cada sistema que usan tus
proyectos. Si ha caducado, aparece un aviso con **«Iniciar sesión»**; al completarlo, y si la sincronización automática
está activada, actualiza las fotos. Si lo que falla es la red o la VPN, lo dice y no te pide login.

Tienes dos formas de hacerlo:

- **Desde la pantalla de Jira:** Plugins → Jira → **Abrir** → **Iniciar sesión (SSO)**.
- **Desde Claude:** pídele «**conéctame a Jira**».

Se abre Chrome o Edge con el inicio de sesión de tu organización. Entra como siempre (incluido el MFA si te lo pide). La sesión se guarda sola en tu carpeta de Atalaya, y la comparten Claude y la pantalla de Jira.

Cuando la sesión caduque, Claude o la pantalla te lo dirán: repite el inicio de sesión.

**Si el SSO no te funciona**, hay una alternativa: copia la cookie de sesión desde tu navegador. Los pasos están en el manual del plugin (Plugins → Jira → Configurar → **Manual**).

### La pantalla de Jira

Plugins → Jira → **Abrir** muestra la pantalla del plugin dentro de Atalaya. Desde ahí puedes:

- elegir el proyecto y el tablero;
- trabajar el **backlog** (filtros, sprints, ordenar) y el **tablero** del sprint (arrastrar tarjetas);
- ver el detalle completo de una issue (descripción, subtareas, comentarios, enlaces y adjuntos);
- crear, comentar, asignar y mover issues;
- usar el **espejo Markdown**, que baja épicas e historias para editarlas con calma y subirlas con previsualización.

Todo lo que modifica Jira pide confirmación.

### Qué puede hacer Claude con tu sistema de gestión

Con cualquier sistema, Claude usa unas **herramientas comunes** que ya saben qué parte es de cada proyecto (su ámbito):

- buscar el trabajo de un proyecto o grupo, por texto, estado o tipo;
- leer el detalle de un elemento (épica, historia, tarea, defecto…) con sus comentarios e hijos;
- ver los sprints o iteraciones;
- crear elementos, cambiarlos, comentarlos y cambiarles el estado.

Habla en un idioma común: **por hacer, en curso, hecho, cancelado**; épica, historia, tarea, defecto, subtarea. Junto a
eso te da el nombre propio de tu sistema («Historia de Soporte», «En revisión»).

**Antes de escribir nada, Claude simula:** te enseña lo que va a enviar (y si falta un campo obligatorio o una opción no
vale, te lo dice sin tocar el sistema). Solo escribe si se lo confirmas.

Con Jira, además, Claude tiene las herramientas propias del plugin: tableros, JQL libre, sprints, enlaces, adjuntos,
espejo Markdown… Ejemplos:

- «Conéctame a Jira y dime qué tableros tengo.»
- «¿Qué está bloqueado en Sur?»
- «Dame el detalle de ALFA-123 con sus comentarios.»
- «Crea en Este una tarea "Revisar migración de datos" en su épica y asígnamela.»

### Cambios con IA

Desde la pantalla de Jira puedes pedir un **«Cambio con IA»** sobre una o varias issues, o **generar borradores** con una
regla. Atalaya no puede abrir Claude por sí solo, así que:

1. Te enseña la **petición**: cópiala y pégala en Claude Desktop.
2. Claude lee las issues y deja **propuestas** o **borradores** en tu equipo (no escribe en Jira).
3. En **Cambios** comparas lo actual con lo propuesto y apruebas o rechazas. Entregar o cancelar un cambio solo lo haces
   tú: Claude no puede.
4. Aprobar actualiza el fichero local; a Jira lo subes desde la pantalla de Jira (Espejo), con su vista previa.

El análisis técnico de código fuente no está disponible: las reglas deben ser de generación por IA.

Los documentos que copies con OneDrive («Añadir a Atalaya») quedan en `sources/` y Claude puede consultarlos.

### Campos personalizados: dilos por su nombre

En PRJA, una Historia lleva campos como **Producto** (obligatorio), **Equipo de trabajo**, **Aplicación**, **Id
proyecto / Trabajo** y **País / Entidad**. El sistema los guarda con códigos internos, pero tú no tienes que conocerlos:
dilos por su nombre y Claude los traduce con el **catálogo de campos** del espacio antes de crear o editar.

> «Crea en PRJA una Historia "Validar tarifas" en la épica PRJA-5344, Producto ALFA Generales, equipo Equipo Uno,
> aplicación portal web, Id proyecto Norte y País Norte.»

**Lo que hace Claude:**
- **Valor ambiguo:** si un valor encaja con varias opciones (por ejemplo, «Producto ALFA»), te pregunta cuál.
- **Valor que no existe:** te lo dice; nunca se inventa un código. Ojo: **País / Entidad no tiene Sur** en
  PRJA.
- **Antes de crear:** te enseña lo que va a crear y espera tu confirmación.

**El catálogo:**
- **Dónde está:** en `config/sistemas/<conexión>/<contenedor>.json` (hoy, `config/sistemas/jira-equipo/PRJA.json`),
  compartido con el equipo (no va en el repositorio). La ficha de cada nodo dice si su espacio tiene catálogo. Hay uno de
  ejemplo en `config/ejemplo/`.
- **Si el sistema rechaza un valor** porque han añadido o quitado opciones, hay que actualizar el catálogo.
- **Para otro contenedor:** pide que se cree su catálogo. Se saca de los metadatos del sistema (el plugin los da), igual
  que el de PRJA.

---

## 9. Trabajar con Claude: chat o pestaña Code

Claude Desktop tiene varias formas de trabajar. Todas pueden usar Atalaya.

| | Chat / Cowork | Pestaña Code sobre tu carpeta de Atalaya |
|---|---|---|
| **Para qué** | Preguntas rápidas y tareas sueltas | Trabajo largo: preparar un informe, revisar un programa entero… |
| **Qué necesita** | La extensión instalada | Abrir la carpeta en la pestaña Code |
| **Qué ve la app** | Cada herramienta de Atalaya que usa Claude | **La sesión completa**: tus peticiones, lo que hace Claude y sus respuestas |

### Abrir la carpeta en la pestaña Code

1. En Claude Desktop, ve a la pestaña **Code** y elige **abrir una carpeta local**: `C:\Users\<tu usuario>\Atalaya`. En Inicio tienes un botón para copiar la ruta.
2. La primera vez, Claude te pedirá permiso para usar lo que trae la carpeta. Acéptalo:
   - el servidor **atalaya** (las mismas herramientas que la extensión);
   - sus **ajustes de registro** de actividad.
3. Allí Claude lee las instrucciones de Atalaya (`CLAUDE.md`) y las skills de los plugins activos.
4. Pide lo que necesites. En Atalaya → **Actividad → Sesiones** verás la conversación en directo.

---

## 10. Actividad

**Actividad** muestra, en directo, todo lo que Claude hace con Atalaya.

- **Todo:** cada herramienta que usa Claude, con la hora, los datos con los que la llamó (sin secretos), cuánto tardó y si fue bien. Los errores aparecen en rojo con el motivo.
  - **MCP**: llamadas a través de la extensión (chat, Cowork o Code).
  - **Code**: eventos de las sesiones de la pestaña Code.
- **Sesiones:** las conversaciones de la pestaña Code. Eliges una y ves tus peticiones, las herramientas y las respuestas de Claude, en orden.

Del **chat normal** la app no ve la conversación, que vive en tu cuenta de Claude. Solo ve lo que pasa por Atalaya.

---

## 11. Plugins

Los plugins son las conexiones con tus herramientas. Claude los usa a través de la extensión y algunos tienen **pantalla** propia dentro de Atalaya.

| Plugin | Para qué |
|---|---|
| **Jira** | Tu sistema de gestión si es Jira: Claude lo usa con las herramientas comunes de trabajo (apartado 8) y con las suyas (tableros, backlog, sprints, espejo Markdown); crear y modificar con confirmación |
| **Microsoft 365** | Con su entrada en el menú. Accesos a Outlook, Teams y Office (se abren en otra pestaña) y, dentro de Atalaya, OneNote (leer, ver abajo), OneDrive y SharePoint: explorar, buscar, leer, descargar y subir ficheros de OneDrive, «Compartido conmigo» y SharePoint/Teams (inicio de sesión con el navegador) |
| **Notas** | Cuaderno de notas y actas, con carpetas, editor enriquecido e historial |
| **Excalidraw** | Diagramas: organigrama, arquitectura, roadmap visual |
| **Figma** | Revisar diseños: frames, componentes, comentarios |
| **Jenkins** | Estado de builds y despliegues, y por qué falló un build |
| **Playwright** | Que Claude navegue por webs sin API (portales de imputación, herramientas del cliente) |

En **Plugins → Instalados** tienes, para cada plugin:

| Acción | Qué hace |
|---|---|
| **Configurar** | Rellenar lo que pide. Los **secretos** (tokens, cookies) se guardan solo en el fichero `.env` de tu carpeta y nunca se muestran |
| **Guardar y probar** | Guarda lo escrito y comprueba que funciona. En Jira, si no hay sesión o ha caducado, abre el navegador para iniciarla |
| **Manual** | Explica el plugin en detalle |
| **Activar / Desactivar** | Claude lo ve o deja de verlo **al momento**, sin reiniciar |
| **Abrir** | Abre su pantalla, si la tiene |
| **Actualizar** | Aparece cuando hay una versión nueva |

### OneNote

En **Microsoft 365 → OneNote** ves los cuadernos abiertos en OneNote de escritorio y lees sus páginas (solo lectura).
**Sacar acciones** guarda la página como acta de un proyecto: las casillas de tarea quedan como acciones propuestas.
También puedes pedírselo a Claude: «¿qué he anotado en OneNote esta semana?».

- Necesita Windows y OneNote de escritorio. No usa la nube ni pide permisos a IT.
- En **Configurar** puedes limitar qué cuadernos lee. Vacío: todos los abiertos.
- Lo que Claude lea de una página pasa a tu conversación con Claude.
- No escribe en OneNote, y las imágenes y dibujos no se muestran.

Algunos plugins, como **Microsoft 365**, añaden su entrada al menú cuando están activos; al desactivarlos desaparece.

En **Plugins → Conexiones** están los sistemas de gestión que usa tu equipo (apartado 8).

En **Plugins → Market** están todos los disponibles. **Instalar** tarda un minuto la primera vez.

---

## 12. Tus datos y tu privacidad

Todo está en tu carpeta de Atalaya (`C:\Users\<tu usuario>\Atalaya`):

| Qué | Dónde |
|---|---|
| Tu cartera (grupos, proyectos y su ámbito de trabajo) | `cartera\` (un `_nodo.json` por grupo o proyecto) |
| Conexiones con tus sistemas de gestión (sin contraseñas) | `config\conexiones.json` |
| Catálogos de campos personalizados | `config\sistemas\` |
| Papelera de la cartera | `.pm\papelera\` |
| Registro de actividad | `.pm\eventos\` (un fichero por día) |
| Sesión de Jira (SSO) y espejo de Jira | `.atalaya\jira\` |
| Plugins instalados y su configuración | `plugins\` |
| Secretos de los plugins | `.env` |

- **Nada de esto sale de tu portátil**, salvo lo que Claude necesita para responderte (con la licencia Enterprise de la empresa) y lo que se envía a los sistemas que conectas.
- La app solo escucha en tu propio equipo (`127.0.0.1`): nadie más de la red puede abrirla.
- En la pestaña Code, Claude tiene prohibido leer `.env` y los ficheros de sesión.
- La app no carga nada de internet: las imágenes externas de una issue o de un acta no se muestran.
- Si algo parece una contraseña o un token, se oculta en Actividad y no se guarda en la memoria.
- Si compartes la carpeta con alguien, **no compartas** `.env` ni `.atalaya\`, porque tienen tus sesiones.

---

## 13. Actualizar Atalaya

Cuando hay una versión publicada más nueva que la tuya, Atalaya lo avisa arriba, con un botón **«Ver y descargar»**. La
comprueba como mucho cada 6 horas, solo lee la página de versiones del repositorio y no envía nada tuyo. La cruz del
aviso lo oculta para esa versión. Para que no consulte nada, desactiva `avisarActualizaciones` en `.pm\ajustes.json`.

1. Descarga el zip de la versión nueva y descomprímelo.
2. Haz doble clic en su **«Instalar Atalaya.cmd»** (si no instalaste en la carpeta por defecto, ejecútalo con `-Destino` y
   tu carpeta).

El instalador detecta tu instalación y la actualiza:

- **Se conserva:** tu cartera y su memoria, los cambios, los documentos, las conexiones y catálogos de campos, la actividad, las sesiones, los secretos y los plugins instalados.
- **Se actualiza:** el programa y todos los plugins instalados que tengan versión nueva. Si la web de Atalaya estaba abierta, el instalador la para.
- **De la carpeta nueva no se copian datos personales** de quien la preparó. Solo se añaden las conexiones y catálogos que tú no tengas.

Al terminar, **cierra Claude Desktop del todo y vuelve a abrirlo** para que cargue la versión nueva. No hace falta reinstalar la extensión.

---

## 14. Desinstalar

1. **Desconecta Atalaya de Claude Desktop**, según la forma que usaras:
   - **A (configuración):** Atalaya → Inicio → «Otras formas» → **Quitar**, o `node bin\pm claude quitar` en tu carpeta.
   - **B (extensión):** Claude Desktop → Ajustes → Extensiones → Atalaya → Desinstalar.
   - **C (pestaña Code):** no hay nada que quitar.

   Después, reinicia Claude Desktop.
2. **Borra los accesos** «Atalaya» del Escritorio y del menú Inicio.
3. **Borra la carpeta** `C:\Users\<tu usuario>\Atalaya`. Esto borra también tu cartera y tu actividad: si quieres conservarlas, guarda antes `cartera\`.

Node.js se queda instalado por si lo usan otros programas.

---

## 15. Preguntas frecuentes

**Claude no ve Atalaya («no tengo esa herramienta»).**
1. ¿Reiniciaste Claude Desktop **del todo** tras conectarlo? Ciérralo también desde el área de notificación, junto al reloj.
2. Comprueba la conexión según la forma que uses:
   - **Forma A:** `node bin\pm claude estado` debe decir «Atalaya registrado (esta carpeta)».
   - **Forma B:** Claude Desktop → Ajustes → Extensiones → Atalaya debe estar activada, con la carpeta correcta.
3. Abre un chat nuevo y pregúntale «¿Qué proyectos llevo en Atalaya?».
4. Si nada de eso funciona, tu organización puede estar bloqueando las extensiones o los servidores MCP locales. Usa la **pestaña Code** (forma C) y coméntalo con quien administra Claude.

**Veo las herramientas de Atalaya repetidas.**
Tienes dos formas de conexión a la vez, normalmente A y B. Quita una (apartado 4).

**Al hacer doble clic en `atalaya.mcpb` sale una lista de programas y no está Claude.**
Es normal: Windows no asocia ese tipo de fichero con Claude Desktop. Instálalo desde Claude Desktop → Ajustes → Extensiones → Ajustes avanzados → «Instalar extensión…», o usa la forma A, que no necesita extensión.

**La extensión dice que no encuentra la carpeta o que Atalaya no está instalado del todo.**
- Cambia la carpeta en Ajustes → Extensiones → Atalaya.
- Si es la correcta, vuelve a lanzar el instalador.

**Atalaya avisa de que un fichero está dañado.**
No lo sobrescribe, para que no pierdas lo que tenía, y sigue funcionando con el resto. El aviso dice cuál es: corrígelo o
recupera una copia. Si es el de riesgos de un proyecto, el informe lo indica porque no puede incluirlos.

**Un issue que ya no es del proyecto sigue apareciendo.**
Desaparece en la sincronización completa del día, o al momento con «Sincronizar ahora».

**He eliminado un proyecto por error.**
Cartera → **Papelera** (debajo del árbol) → **Restaurar**.

**Los proyectos que veo, ¿son reales?**
Si llevan «ej.» en el árbol o la etiqueta «ejemplo» en su ficha, son la cartera de ejemplo: datos inventados para practicar. Quítalos con «Vaciar cartera de ejemplo».

**Claude no ve un plugin que acabo de activar.**
- Comprueba en Plugins que está **activo**: si pone «falta configuración», rellena lo obligatorio.
- Si sigue sin verlo, abre un chat nuevo.

**Jira dice que la sesión no es válida o ha caducado.**
Vuelve a iniciar sesión: pantalla de Jira → «Iniciar sesión (SSO)», o pide a Claude «conéctame a Jira».

**No se abre el navegador al iniciar sesión en Jira.**
Hace falta Google Chrome o Microsoft Edge instalados. Como alternativa, usa la cookie de sesión (ver el manual del plugin).

**El acceso «Atalaya» no abre nada.**
- Mira la ventana «Atalaya» de la barra de tareas: si muestra un error, puede que el puerto 4810 esté ocupado por otro programa.
- Para usar otro puerto, vuelve a instalar con `-Puerto 4820`.

**¿La app tiene que estar abierta para que Claude use Atalaya?**
No. La app es solo el panel.

**Mi cliente no usa Jira, usa Azure DevOps (o GitLab). ¿Me sirve Atalaya?**
Sí: Atalaya no está atado a Jira. Crea la conexión de ese sistema (Plugins → Conexiones) y asígnala a sus grupos o
proyectos. Para usarlo hace falta el plugin de ese sistema; hoy el Market trae el de Jira, y el siguiente previsto es
Azure DevOps o GitLab. Tu cartera y tu forma de pedirle cosas a Claude no cambian.

**¿Puedo usar Atalaya con varios sistemas a la vez (el Jira de tu empresa y el Azure DevOps del cliente)?**
Sí: cada grupo o proyecto usa su conexión. Lo que aún no se puede es tener dos conexiones **del mismo sistema** con URLs
distintas (dos Jira), porque cada plugin trabaja con una URL.

---

## 16. Qué viene después

Todavía **no** están; no los pidas a Claude como si existieran:

- Escribir en OneNote, y leer correo, calendario o Teams desde Atalaya.
- **Excel** (exportar, importar y plantillas), economía y previsión de horas y costes.
- Semáforo con umbrales, plantilla corporativa de informes, y fechas límite e hitos del sistema.
- Plugin de un segundo sistema (Azure DevOps o GitLab) y varias conexiones del mismo sistema.
- Recursos compartidos, presentación para comité, rituales automáticos y trabajo en equipo.
