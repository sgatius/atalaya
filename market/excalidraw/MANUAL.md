# Excalidraw — Manual de usuario

## Qué es
Excalidraw te permite dibujar diagramas (arquitectura, flujos, bocetos) sin salir de Atalaya. Los diagramas se guardan
solos, organizados en carpetas, y Atalaya puede leerlos, crear otros nuevos a partir de una descripción y exportarlos
como imagen para incluirlos en la documentación de un cambio.

## Antes de empezar
- Solo necesitas un navegador moderno. No requiere cuentas ni contraseñas.
- Al instalarlo queda **activado**; puede que el dashboard te pida reiniciar opencode para que Atalaya lo use en el chat.
- Configuración (Plugins → Excalidraw → Configurar). Normalmente no hace falta tocar nada:
  - **Carpeta de diagramas**: dónde se guardan (por defecto `diagrams`, dentro de Atalaya). Cada subcarpeta aparece como
    carpeta en el editor.
  - **Puerto del editor independiente**: solo si abres el editor fuera del dashboard. Déjalo como está.
  - **Servir también el editor desde el MCP**: no hace falta; la pantalla «Diagramas» del dashboard ya lo abre.
- **Probar conexión** guarda la configuración y comprueba que la carpeta de diagramas es accesible.

## Qué puedes hacer
- **Dibujar y organizar diagramas** en la pantalla Diagramas (ver abajo).
- **Ver qué diagramas hay**: «¿Qué diagramas tenemos en la carpeta arquitectura?», «Lista los diagramas».
- **Consultar un diagrama**: Atalaya lo lee y te resume lo que contiene. «Explícame el diagrama flujo-pagos».
- **Crear un diagrama a partir de una descripción** (escribe un fichero; Atalaya te lo confirma):
  «Haz un diagrama con el frontend, el BFF y el backend de pólizas y cómo se llaman».
- **Exportar un diagrama a imagen para un cambio**, para incrustarlo en la spec:
  «Exporta el diagrama arquitectura/general al cambio CHG-… y ponlo en la spec».
- **Crear carpetas o borrar diagramas** (te pedirá confirmación): «Crea la carpeta pagos», «Borra el diagrama borrador-1».
- **Abrir un diagrama concreto**: «Dame el enlace para abrir el diagrama flujo-pagos».

## Pantallas
**Diagramas** (Plugins → Excalidraw → Abrir Diagramas):
- Panel lateral con buscador y árbol de carpetas; clic en un diagrama para abrirlo.
- **Autoguardado** mientras dibujas y al salir. Un diagrama nuevo se llama `sin-titulo-<fecha>`: pulsa su nombre o
  «Renombrar» para darle uno.
- Arrastra y suelta diagramas y carpetas para reorganizarlos; al pasar el ratón tienes crear, renombrar y borrar.
- Atajos: `Ctrl/⌘+S` guarda al momento; `Alt+↑/↓` pasa al diagrama anterior/siguiente.
- Al volver a la pantalla se reabre el último diagrama.

## Preguntas frecuentes y problemas comunes
- **¿Dónde están mis diagramas?** En la carpeta configurada (por defecto `diagrams/` de Atalaya), como ficheros
  `.excalidraw` con una copia `.svg` al lado.
- **¿Los ven mis compañeros?** La carpeta `diagrams/` es personal; para compartir un diagrama súbelo a Documentos o
  expórtalo a un cambio.
- **La pantalla no carga**: comprueba que el plugin está activado y vuelve a abrirla; si sigue, pulsa «Probar conexión».
- **Borré una carpeta por error**: solo se borran carpetas vacías o tras confirmar; revisa la papelera del sistema o el
  historial si la tenías versionada.
