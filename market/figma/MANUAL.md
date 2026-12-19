# Figma — Manual de usuario

## Qué es
Conecta Atalaya con Figma para usar los diseños como punto de partida del desarrollo. Atalaya puede abrir un enlace de
Figma, explicarte una pantalla (medidas, colores, textos, componentes), traer los frames a un cambio como imágenes y
documentación, sacar los colores y estilos del sistema de diseño y avisarte cuando un diseño cambia.

## Antes de empezar
- Necesitas una cuenta de Figma con acceso a los archivos que quieras usar.
- Configuración (Plugins → Figma → Configurar):
  - **Personal Access Token** (secreto): créalo en Figma → Settings → Security → Personal access tokens. Dale permisos
    de lectura de archivos, comentarios y versiones; añade variables (solo planes Enterprise) y webhooks si los vas a
    usar. Se guarda de forma segura en tu equipo y nunca se muestra.
  - **Timeout por petición** y **Reintentos**: déjalos por defecto salvo que Figma vaya muy lento.
- **Probar conexión** guarda la configuración y comprueba el token mostrando tu usuario de Figma.
- Al instalarlo queda **activado**; si aún no has puesto el token, Atalaya te dirá que falta configuración.

## Qué puedes hacer
- **Abrir un enlace de Figma**: «Mira este diseño: https://www.figma.com/design/…».
- **Ver la estructura de un archivo**: «¿Qué páginas y frames tiene este archivo de Figma?».
- **Entender una pantalla para implementarla**: «Explícame el frame Login: layout, colores, tipografías y textos».
- **Sacar imágenes de un frame**: «Exporta el frame Checkout en PNG al cambio CHG-…».
- **Traer frames a un cambio** (imágenes + documentación con índice): «Trae los frames de la página Pagos al cambio CHG-…».
- **Colores, tipografías y espaciados (tokens)** en JSON, CSS o Tailwind: «Saca los tokens del design system en CSS».
- **Inventario de componentes y variantes**: «¿Qué componentes tiene la librería y qué variantes?».
- **Comparar diseño y código**: «¿Qué componentes de Figma no están en el frontend de pólizas?».
- **Comentarios y versiones**: «¿Qué comentarios sin resolver hay en este archivo?», «¿Qué ha cambiado en las últimas versiones?».
- **Enlazar archivos a un proyecto**: «Enlaza este archivo de Figma al activo pólizas».
- **Vigilar cambios de diseño**: «Avísame si cambia el archivo de Pagos y anótalo en el cambio CHG-…».
- **Webhooks** (modifican Figma; siempre te pide confirmación): «Crea un webhook para este archivo».

## Pantallas
**Figma** (Plugins → Figma): archivos enlazados por activo, navegador de frames con miniaturas y botones
«Traer al cambio» y «Crear cambio desde frame».

## Preguntas frecuentes y problemas comunes
- **«Falta configuración» o error 403**: revisa el token y sus permisos y pulsa «Probar conexión».
- **No salen los tokens de variables**: la API de variables solo existe en planes Enterprise; Atalaya usa entonces los
  estilos publicados.
- **Va lento o da error 429**: Figma limita las peticiones; el plugin reintenta solo. Pide menos frames a la vez.
- **¿Dónde se guardan los enlaces y la caché?** En tu equipo (`.atalaya/figma/`), no se comparten con el equipo.
