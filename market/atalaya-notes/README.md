# Notas (atalaya-notes)

**Tu cuaderno de trabajo, dentro de Atalaya.** Apunta ideas, dudas y hallazgos mientras trabajas en un cambio, con un
editor enriquecido (tablas, imágenes, vídeos, recuadros, diagramas Excalidraw) que se autoguarda, guarda historial de
versiones y tiene papelera para deshacer borrados. Tus agentes también pueden buscar, leer y escribir en el cuaderno
cuando se lo pidas.

Qué resuelve: las notas personales dejan de estar repartidas en otras apps; viven en local, en `.atalaya/notes/`, fuera
de git y al lado del código. Pantalla propia en el dashboard (**Plugins → Notas → Notas**).

- Árbol de carpetas a cualquier profundidad (arrastrar para mover, renombrar, nueva nota/carpeta en la seleccionada).
- Editor enriquecido: párrafo/títulos/cita/código, tamaño de letra, negrita, cursiva, subrayado, tachado, código en
  línea, color de texto y de fondo, listas, lista de tareas, alineación, enlaces, tablas, separadores, emoticonos y
  recuadros de color.
- Imágenes y vídeos: fichero, pegar, arrastrar o URL; tamaño 25/50/75/100 %.
- Diagramas Excalidraw (si el plugin Excalidraw está instalado): insertar existentes, crear nuevos y editarlos en una
  ventana (doble clic); la nota muestra el SVG actualizado.
- Autoguardado cada 2 s; las notas nuevas nacen como «Borrador <fecha>».
- Historial de versiones con vista previa y restauración.
- Papelera con restauración, vaciado manual y purga automática a los 7 días.
- Datos en `.atalaya/notes/` (ignorado por git; además se crea un `.gitignore` con `*` dentro).

## Desarrollo

```bash
npm install && npm run build
npm run test                       # --test-connection
ATALAYA_NOTES_PORT=4591 npm run serve # pantalla independiente en http://localhost:4591
```

Configuración, tools y decisiones: ver `PROMPT.md`.
