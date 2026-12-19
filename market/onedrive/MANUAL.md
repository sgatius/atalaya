# Microsoft 365 — Manual de usuario

## Qué es
Arriba tienes las aplicaciones de Microsoft 365. **OneDrive y SharePoint** (con los ficheros de Teams) se trabajan aquí
mismo y Claude puede leerlos. **OneNote** se lee aquí mismo (ver abajo). **Outlook, Teams, Word, Excel, PowerPoint y Planner** se abren en otra
pestaña: Microsoft no permite meterlas dentro de otra web, y Claude todavía no las lee desde Atalaya.

## OneNote
En **Microsoft 365 → OneNote** ves los cuadernos abiertos en OneNote de escritorio y lees sus páginas (solo lectura).
**Sacar acciones** guarda la página como acta de un proyecto: las casillas de tarea quedan como acciones propuestas.
También puedes pedírselo a Claude: «¿qué he anotado en OneNote esta semana?».

- Necesita Windows y OneNote de escritorio. No usa la nube ni pide permisos a IT.
- En **Configurar** puedes limitar qué cuadernos lee. Vacío: todos los abiertos.
- Lo que Claude lea de una página pasa a tu conversación con Claude.
- No escribe en OneNote, y las imágenes y dibujos no se muestran.
Al activarlo aparece **Microsoft 365** en el menú de Atalaya.

Conecta Atalaya con OneDrive, «Compartido conmigo», los equipos de Teams y las bibliotecas de SharePoint de tu empresa.
Puedes explorar, buscar, leer, descargar y subir ficheros, crear carpetas, mover, compartir o eliminar (siempre con tu
confirmación), y traer documentos a Documentos de Atalaya para que los agentes los tengan en cuenta.

## Antes de empezar
- Necesitas una cuenta de Microsoft 365 de tu empresa y Chrome o Edge instalados para iniciar sesión.
- Configuración (Plugins → OneDrive → Configurar):
  - **Autenticación**: deja **cookies** (recomendado, no requiere que IT registre nada). «graph» solo si tu empresa te
    da un identificador de aplicación de Microsoft.
  - **URL de OneDrive del tenant** (obligatoria en modo cookies): `https://<tu-empresa>-my.sharepoint.com`.
  - **Cookie de SharePoint manual** (opcional, secreta): solo si el inicio de sesión por navegador no te funciona.
  - **Application ID**, **Tenant** y **Access token** (solo modo graph): te los da IT.
  - **Timeout**: déjalo por defecto.
- **Probar conexión** guarda la configuración y comprueba la sesión.
- **Iniciar sesión**: en la pantalla OneDrive (o diciendo a Atalaya «conéctame a OneDrive») se abre el navegador, entras
  con tu cuenta (incluida la verificación en dos pasos) y la sesión queda guardada en tu equipo. Caduca cada cierto
  tiempo: repite el inicio de sesión.
- Al instalarlo queda **activado**; si falta la URL, Atalaya te dirá qué configurar.

## Qué puedes hacer
- **Explorar**: «¿Qué hay en mi carpeta Proyectos de OneDrive?», «¿Qué me han compartido?»,
  «Lista los canales del equipo Pólizas en Teams», «Busca el sitio de SharePoint de Arquitectura».
- **Abrir un enlace** de SharePoint, OneDrive o Teams: «Abre este enlace: https://…sharepoint.com/:f:/r/…».
- **Buscar y leer**: «Busca el documento de requisitos de pagos», «Léeme el fichero notas.txt».
- **Descargar a Atalaya**: «Descarga el Excel de tarifas a la carpeta del cambio CHG-…».
- **Añadir a Documentos de Atalaya** y mantenerlo al día: «Añade la carpeta Especificaciones a Atalaya»,
  «Actualiza desde OneDrive lo que añadimos», «¿Qué documentos vienen de OneDrive?».
- **Cambios en OneDrive** (siempre con confirmación): «Sube este informe a Proyectos/Pagos», «Crea la carpeta Actas»,
  «Renombra el fichero a v2», «Mueve el documento a Archivo», «Comparte esta carpeta en solo lectura», «Borra el borrador».
- **Sesión**: «¿Con qué usuario estoy conectado a OneDrive?», «Cierra mi sesión de OneDrive».

## Pantallas
**OneDrive** (Plugins → OneDrive):
- **Inicio** con tus favoritos en tiles (con colores) y recientes.
- Pestañas **Mis archivos**, **Compartido conmigo**, **Equipos de Teams** (equipo → canal) y **SharePoint** (sitio →
  biblioteca).
- Campo **Abrir enlace** y ☆ para guardar cualquier ubicación como favorito.
- Vista previa de ficheros (imágenes, texto, Markdown, PDF y Office) con «Abrir en web» y «Descargar».
- Acciones: subir, descargar, crear carpeta, renombrar, eliminar, **Añadir a Atalaya** y **Actualizar desde OneDrive**.

## Preguntas frecuentes y problemas comunes
- **«Sesión caducada»**: vuelve a iniciar sesión.
- **«Sin permiso real sobre el recurso»**: no es un problema de sesión; pide acceso al propietario del fichero.
- **No veo un canal privado de Teams**: pega su enlace en «Abrir enlace».
- **No se puede crear el enlace para compartir**: la política de tu empresa puede impedirlo; créalo desde la web.
- **Ficheros muy grandes fallan al subir**: súbelos desde la web de OneDrive.
- **¿Dónde se guarda mi sesión?** Solo en tu equipo; nunca se comparte ni se muestra.
