import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
// Reglas de generación de prueba (genéricas: sin nombres de proyecto ni equipo).
export const DEMO_EPICS = `---
id: epicas
name: Épicas desde historias
description: Una épica por historia de origen
from: Story
cardinality: una-por-origen
output: Epic
relation: enlazada
linkType: Relates
generator: ia
project: DEST
board: 12
titlePrefix: "[DEV]"
labels: [atalaya-generated, demo]
fields: {Área: Ventas}   # comentario
---
## Instrucciones

Lee la historia y redacta una épica.

## Plantilla

## Descripción
…

## Criterios de aceptación
…
`;

export const DEMO_STORIES = `---
id: historias
name: Historias técnicas
from: Epic
cardinality: varias-por-origen
output: Story
relation: hija
generator: analisis-tecnico
project: DEST
board: 12
labels: [atalaya-generated]
fields:
  Área: Vida
---
## Instrucciones

Analiza el código.

## Plantilla

Contenido técnico.
`;

/** Escribe las reglas demo en <root>/config/jira/rules. */
export function writeDemoRules(root, extra = {}) {
  const dir = path.join(root, "config", "jira", "rules");
  mkdirSync(dir, { recursive: true });
  for (const [id, text] of Object.entries({ epicas: DEMO_EPICS, historias: DEMO_STORIES, ...extra })) writeFileSync(path.join(dir, `${id}.md`), text);
}
