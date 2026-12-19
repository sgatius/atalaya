# Playwright (Atalaya) — Manual de usuario

## Qué es
Permite que Atalaya pruebe tus aplicaciones web en un navegador de verdad: abre páginas, hace clic, rellena formularios,
lee la consola y las peticiones de red y te cuenta lo que ve. Sirve para comprobar un cambio de pantalla o reproducir
un error sin tener que hacerlo tú a mano.

## Antes de empezar
- En el modo por defecto **no hay que instalar nada**: Atalaya abre su propio Chrome y recuerda la sesión entre usos (la
  primera vez quizá tengas que iniciar sesión en la aplicación dentro de esa ventana).
- Configuración (Plugins → Playwright (Atalaya) → Configurar):
  - **Modo de conexión**:
    - **launch** (por defecto): navegador propio de Atalaya.
    - **extension** (el más cómodo si lo usas a menudo): instala la extensión «Playwright MCP Bridge» en Chrome o Edge
      y Atalaya abrirá pestañas en **tu** navegador, con tus sesiones y SSO.
    - **cdp**: para usuarios avanzados, con Chrome arrancado en modo depuración (indica el **Endpoint CDP**).
  - **Navegador**: Chrome por defecto (en modo extension, solo Chrome o Edge).
  - **Token de la extensión** (opcional, secreto): lo muestra la extensión; evita aprobar la conexión cada vez.
  - **Perfil del navegador**, **Headless**, **Directorio de perfil**, **Perfil aislado**, **Capacidades extra**,
    **Directorio de salida** y **Orígenes permitidos**: opcionales; déjalos vacíos salvo necesidad.
- **Probar conexión** guarda la configuración y comprueba que el navegador se puede usar.
- Al instalarlo queda **activado**.

## Qué puedes hacer
- **Probar una pantalla**: «Abre http://localhost:4200/polizas y comprueba que se ve el listado».
- **Verificar un cambio**: «Entra en el formulario de alta, rellénalo con datos de prueba y dime si se guarda».
- **Reproducir un error**: «Reproduce el bug de PAG-345 y dime qué errores salen en la consola».
- **Revisar la red**: «¿Qué peticiones hace la página al cargar y cuáles fallan?».
- **Capturas**: «Haz una captura de la página de pagos en modo oscuro».
- **Navegación general**: abrir pestañas, volver atrás, pasar el ratón, arrastrar, subir ficheros, aceptar diálogos,
  cambiar el tamaño de la ventana.
- Ejecutar código avanzado de automatización dentro del navegador solo se hace **con tu confirmación**.

## Preguntas frecuentes y problemas comunes
- **No se abre el navegador**: en modo launch puede faltar Chrome; instálalo o pide a tu equipo técnico que ejecute
  `npx playwright install chrome`.
- **Tengo que iniciar sesión cada vez**: usa el modo extension o desactiva «Perfil aislado».
- **En modo extension no conecta**: comprueba que la extensión está instalada y activa y aprueba la conexión (o
  configura el token).
- **¿Ve mis contraseñas?** Atalaya no copia tokens ni contraseñas que aparezcan en la red o en las páginas.
