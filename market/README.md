# market/: plugins de Atalaya

Aquí está el **código fuente** de todos los plugins MCP disponibles, que la app muestra en **Plugins → Market**. Vienen
de Atalaya (mismo manifest `atalaya-plugin.json`, mismo contrato) y funcionan sin cambios en su núcleo.

```
market/<id>/                plugin: atalaya-plugin.json, src/, agents/, skills/, package*.json, README.md, PROMPT.md, MANUAL.md
market/_template/mcp-node/  plantilla de plugin MCP (Node/TypeScript)
```

No se versionan `node_modules/`, `dist/` ni `.env*`. Al **instalar** un plugin, Atalaya copia `market/<id>` a
`plugins/<id>` (ignorado por git), ejecuta su `build` y lo deja listo para configurar y activar.

## Plugins incluidos

| Plugin | Qué hace | Pendiente de adaptar a Atalaya (fase 1) |
|---|---|---|
| `jira` | Tableros, backlog, sprints, issues completas, comentarios; crea y modifica con confirmación. Login SSO o cookie | «Crear cambio en Atalaya» y «Cambio con IA» usan la CLI y la API de Atalaya: pasarán a «Pedir a Claude». Multi-instancia |
| `onedrive` | OneDrive, «Compartido conmigo», SharePoint y Teams con cookies SSO | `onedrive_atalaya_*` → documentos del nodo |
| `atalaya-notes` | Cuaderno de notas y actas | — |
| `excalidraw` | Diagramas | — |
| `figma` | Diseños, frames y componentes | `figma_dump_to_change` |
| `jenkins` | Builds y despliegues | — |
| `atalaya-playwright` | Navegador para que Claude use webs sin API | — |
| `excel` (nuevo) | Ver SPEC §8 | Por hacer |

## Crear o modificar un plugin

1. Parte de `market/_template/mcp-node`.
2. Mantén el contrato:
   - el MCP debe **arrancar sin configuración** y responder en cada tool «falta configuración» de forma clara;
   - los secretos van marcados como `secret` en `config`;
   - incluye un `MANUAL.md` para usuario final, con estas secciones: Qué es · Antes de empezar · Qué puedes hacer
     (con frases de ejemplo) · Pantallas · Preguntas frecuentes.
3. Sube la `version` del manifest en cada cambio: la app ofrece **Actualizar** cuando la del market es mayor que la
   instalada.

El `build` de un plugin ejecuta comandos de su manifest: revisa el código antes de instalar uno nuevo.
