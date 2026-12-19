---
name: mi-plugin-usage
description: Cómo usar las tools de Mi plugin desde Atalaya - qué tool para cada caso, formato de lo que se deja en changes/<id>/mi-plugin/ y acciones con confirmación.
---

# Uso de Mi plugin

## Tools
| Necesidad | Tool |
|---|---|
| Comprobar conexión | `mi_plugin_ping` |

## Qué dejar en el cambio
`changes/<id>/mi-plugin/README.md` (índice: fuente, fecha, ficheros) y un `.md` por elemento traído, con el contenido
íntegro (no resumido): el orquestador lo usará como fuente de la spec.

## Acciones con efecto
Siempre con confirmación explícita del usuario.
