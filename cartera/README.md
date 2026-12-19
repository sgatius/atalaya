# cartera/: tu cartera de proyectos

Cada grupo o proyecto es una carpeta con un `_nodo.json`. Un grupo puede contener carpetas hijas (proyectos o
subgrupos). Lo normal es gestionarla desde Atalaya → Cartera; este formato es para quien quiera editarla a mano.

```json
{ "id": "alfa", "tipo": "grupo", "nombre": "PROGRAMA ALFA", "alias": ["alfa"], "cliente": "ALFA",
  "jira": { "proyecto": "ALFA" } }
```

```json
{ "id": "alfa-norte", "tipo": "proyecto", "nombre": "NORTE", "alias": ["nor"],
  "jira": { "epicas": ["ALFA-12", "ALFA-13"] }, "contrato": "T&M" }
```

## Campos

| Campo | Notas |
|---|---|
| `id` | Estable; no cambia al mover ni al renombrar |
| `tipo` | `grupo` o `proyecto` |
| `nombre` | — |
| `alias` | Otros nombres para que Claude lo encuentre |
| `estado` | `activo`, `en pausa`, `cerrado` o `archivado` |
| `cliente`, `contrato`, `contactos`, `rituales`, `plantillas`, `umbrales`, `sharepoint`, `tarifas` | Los marcados en `HEREDABLES` (`tools/cartera.mjs`) los heredan los hijos |
| `jira.proyecto`, `jira.conexion` | Se heredan |
| `jira.epicas`, `jira.jql`, `jira.tablero` | Ámbito propio del nodo; no se heredan |
| `ejemplo` | `true` en los nodos de la cartera de ejemplo; «Vaciar cartera de ejemplo» quita los que lo llevan |

Al eliminar un nodo desde la app no se borra: su carpeta se mueve a `.pm/papelera/` y se puede restaurar.

Esta carpeta es personal y no se versiona: no se sube a git y el instalador nunca la sobrescribe.
