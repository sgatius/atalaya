# Configuración de equipo (ejemplo)

Atalaya lee su configuración de `config/` en la carpeta de instalación. Esa carpeta **no se versiona**: es de cada equipo.

- `conexiones.json`: los sistemas de gestión que usa el equipo y su URL (sin contraseñas). Se puede crear desde Atalaya →
  Plugins → Conexiones.
- `sistemas/<conexión>/<espacio>.json`: catálogo de campos personalizados de cada espacio (por ejemplo, de un proyecto de
  Jira), para que Claude los traduzca por su nombre.

Para empezar, copia el contenido de esta carpeta a `config/` y cámbialo por los datos de tu equipo.
