# Jira — Manual de usuario

## Qué es
Conecta Atalaya con tu Jira para trabajar épicas, historias y tareas sin salir de Atalaya. Puedes bajar tu proyecto como
documentos editables (el «Espejo»), revisarlos con calma y subir los cambios viendo antes qué se va a modificar.
Desde la pantalla Jira gestionas también el backlog y el tablero del sprint, y Atalaya puede leer una issue, crear un
cambio a partir de ella o actualizar Jira, siempre con tu confirmación.

## Antes de empezar
- Necesitas acceso a tu Jira (Atlassian Cloud) y Chrome o Edge para iniciar sesión con tu cuenta corporativa.
- Configuración (Plugins → Jira → Configurar):
  - **URL de Jira** (obligatoria): la dirección de tu Jira, p. ej. `https://<tu-instancia>.atlassian.net`, sin barra final.
  - **Cookie de sesión** (opcional, secreta): déjala vacía si usas el inicio de sesión SSO (recomendado). Solo si el
    SSO no te funciona: abre Jira en tu navegador → F12 → Application/Almacenamiento → Cookies → copia el valor de
    `tenant.session.token` y pégalo aquí. Caduca; cuando falle, repítelo.
  - **Campo de story points** y **Campo de criterios de aceptación**: déjalos por defecto salvo que tu Jira use otros.
- **Probar conexión** guarda la configuración y te dice si hay una sesión válida.
- **Iniciar sesión**: en la pantalla Jira pulsa «Iniciar sesión (SSO)» (o dile a Atalaya «conéctame a Jira»); se abre el
  navegador, entras como siempre y la sesión queda guardada en tu equipo.
- Al instalarlo queda **activado**; sin URL, Atalaya te dirá que configures la URL de Jira.

## Qué puedes hacer
- **Consultar**: «¿Qué hay en el sprint activo?», «Busca las historias abiertas de la épica PAG-12»,
  «Dame el detalle y los comentarios de PAG-345», «¿Qué adjuntos tiene PAG-345?».
- **Preparar un desarrollo**: «Trae PAG-345 con todo su contexto y crea un cambio en Atalaya».
- **Espejo Markdown**: «Baja el proyecto PAG al espejo», «¿Qué tengo pendiente de subir?»,
  «Sube mis cambios del espejo» (primero verás la previsualización campo a campo y luego confirmas).
- **Modificar Jira** (siempre con confirmación): «Crea una historia en PAG con este texto…», «Comenta en PAG-345 que
  ya está desplegado», «Asigna PAG-345 a Ana», «Pasa PAG-345 a En curso», «Pon prioridad alta y 5 puntos a PAG-345»,
  «Mueve PAG-345 al próximo sprint», «Enlaza PAG-345 con PAG-300 como bloqueada por», «Adjunta este fichero a PAG-345».
- **Novedades**: «¿Qué ha cambiado en mis issues desde ayer?».
- **Cambios con IA**: desde una issue, escribe lo que quieres («mejora los criterios de aceptación»); Atalaya deja una
  propuesta que apruebas o rechazas antes de que toque nada.
- **Generar con reglas**: marca épicas o historias en el Espejo y pulsa «Generar con Atalaya» para crear borradores de
  historias o tareas según las reglas del equipo; no se crean en Jira hasta que subes y confirmas.

## Pantallas
**Jira** (Plugins → Jira):
- **Selector de proyecto** con buscador y favoritos.
- **Espejo**: árbol de épicas e historias; abre un fichero para leerlo o editarlo por bloques. «Bajar» nunca pisa tus
  cambios locales; «Subir» muestra lo que cambiará y avisa de conflictos si alguien cambió la issue en Jira.
- **Backlog**: filtros, agrupación por sprint/épica/estado, ordenar arrastrando, filtros guardados. Al pulsar una fila
  se abre la issue con todos sus datos y acciones. Atajos: `/` buscar, `j`/`k` moverse, Enter abrir, Esc cerrar.
- **Tablero**: columnas del sprint activo o kanban; arrastrar una tarjeta cambia su estado (con confirmación).
- **Novedades** 🔔 y **Configuración** (reglas de generación: borrador o publicada para el equipo).

## Preguntas frecuentes y problemas comunes
- **«Configura la URL de Jira»**: falta la URL en la configuración.
- **«Sesión caducada» / 401**: vuelve a pulsar «Iniciar sesión (SSO)» o pega una cookie nueva.
- **No se abre el navegador para el SSO**: necesitas Chrome o Edge instalados.
- **Conflicto al subir**: alguien cambió la issue en Jira; elige «Mantener local», «Tomar Jira» o edítalo a mano.
- **¿Se comparte mi Espejo?** No, vive solo en tu equipo. Las reglas publicadas sí se comparten con el equipo.
