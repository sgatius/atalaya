---
key: DEMO-101
type: Story
status: To Do
assignee: Ana Pérez (712020:00000000-0000-0000-0000-000000000001)
storyPoints: 3
sprint: Bloque II - Sprint 11
labels: [F2_back, Generación_pagos]
priority: 2-Should have
parent: DEMO-100
updated: 2026-10-20T13:02:26.393+0200
---

# DEMO-101 · 04- GENERACIÓN DE INFORMACIÓN DE SALIDA[BACK]

## Descripción

#### Creación de la paramétrica REFERENCE_SUBSTATUS_CHANGES

Esta paramétrica guarda la información de los cambios de subestado permitidos, ver [DEMO-55](https://jira.example.com/browse/DEMO-55) y [https://jira.example.com/browse/DEMO-56](https://jira.example.com/browse/DEMO-56).

Los \_id de estado se obtendrán de la paramétrica **REFERENCE_STATUS** y del fichero `cambios_v1.xlsx`.

**Nota: existen 2 subestados que no existen en la paramétrica.**

- **CERRADA: \_id CLOSED**
- ***importante*** y ~~obsoleto~~
- 400 ErrorRestDTO:
  - requiredParameter: falta referenceIds, está vacío.
  - notFound: alguna referencia no existe.
    1. primero
    2. segundo
- 200: sin cuerpo.

1. Paso uno con \<entorno\>
2. Paso dos\
   con salto duro
3. Paso tres

| Campo | Tipo | Obligatorio |
| --- | --- | --- |
| referenceIds | Array\<String\> | Sí |
| observation | `String` | **No** |
| notice |  | a \| b |

```json
{
  "referenceIds": ["R-1"],
  "observation": "texto | con *asteriscos*"
}
```

> Cita de negocio con **negrita**
>
> segundo párrafo

---

##### Respuesta

Texto final con 1. número y # almohadilla.

1\. al inicio de línea no es lista

\# ni título

## Criterios de aceptación

- Dado un usuario SSCC, cuando cambia el subestado, entonces se guarda la observación.
- Ver [documento](https://confluence.example.com/x/ABC_1) para el detalle.

## Notas funcionales

```
sin lenguaje
  con sangría
```

## Tareas

### DEMO-102 · [DIS] Diseño [En curso] @Ana Pérez

Diseño de la **paramétrica**.

#### Detalle

- uno
- dos

### DEMO-103 · [CONS] Construcción [To Do]

### NUEVA: Pruebas de regresión @Luis Gil

Probar los casos `200` y `400`.
