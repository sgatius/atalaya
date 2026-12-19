# Cambios

Cada versión publicada, de la más nueva a la más antigua. El formato de versión es `MAYOR.MENOR.PARCHE`.

## 0.4.1 — 2026-12-19

- Manual: la presentación ya describe lo que hace Atalaya hoy.

## 0.4.0 — 2026-12-19

- **Apariencia**: cinco paletas para el modo claro y cinco para el oscuro, y la opción de seguir el modo del equipo.
- **Inicio**: cuatro cifras arriba (bloqueadas, paradas, riesgos vencidos y cerradas en 7 días) que llevan a su lista.
- El avance se ve con una barra, y las bloqueadas y paradas salen en color solo si alguna lleva demasiado sin cambios
  (7 y 28 días de serie; se cambia con el engranaje de Mi semana).
- **Riesgos** agrupados por proyecto o por gravedad, con cuántos hay vencidos, sin acción y por aceptar en cada grupo.
- **Ficha** más compacta: nombre, acciones y pestañas en una sola franja, y «Eliminar» dentro del menú «⋯».
- **Issues**: barra de avance en cada épica y filtro por estado más claro. Lo cancelado ya no cuenta para el avance de la
  épica, igual que en el Resumen.
- **Menú** en dos bloques: lo del día a día y lo ocasional.
- Las pantallas de Jira (2.28.0), Microsoft 365 (0.15.0) y Notas (0.3.0) usan los colores de la app; hay que actualizarlas
  desde Plugins.
- Más contraste en avisos y etiquetas del modo claro.
- Corregido: faltaban las líneas de las tablas y los gráficos, y las tarjetas en cuadrícula salían desalineadas.

## 0.3.0 — 2026-12-19

- Menú lateral contraíble, con transición.
- Los plugins pueden añadir su entrada al menú. El plugin de OneDrive pasa a llamarse **Microsoft 365** (0.13.0); conserva su
  configuración y sesión, y hay que actualizarlo desde Plugins. Su pantalla tiene accesos a Outlook, Teams y Office.
- **OneNote** (0.14.0, solo lectura, con OneNote de escritorio): cuadernos y páginas dentro de Atalaya, «Sacar acciones» hacia
  un proyecto, herramientas para Claude y un ajuste para limitar qué cuadernos puede leer.

## 0.2.0 — 2026-12-19

- Issues agrupadas por épica, con las subtareas debajo de su historia.
- Al guardar la configuración de un plugin, su pantalla se reinicia y la usa (OneDrive seguía pidiendo la URL).
- Manual y tutorial: cómo llevar el seguimiento pidiéndoselo a Claude.

## 0.1.0 — 2026-12-17

- Primera versión pública.
