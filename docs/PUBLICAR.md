# Cómo se publica una versión

El repositorio solo lleva **código y documentación genérica**. Lo que es de cada equipo o persona queda fuera:

| Qué | Dónde está | En git |
|---|---|---|
| Código, plugins, manual | el repositorio | sí |
| Conexiones y catálogos de campos | `config/` de cada instalación (hay un ejemplo en `config/ejemplo/`) | no |
| Cartera, memoria, riesgos, actas, informes | `cartera/` | no |
| Sesiones y secretos | `.atalaya/`, `.env` | no |
| Términos privados para la comprobación | `.terminos-privados` | no |

## Antes de cada publicación

1. `npm run comprobar`: pruebas, tipos y compilación.
2. `npm run publicable`: busca en lo versionado y en los commits los términos de `.terminos-privados` (nombres de
   cliente, de proyectos, tu correo…). Si sale algo, no se publica.
3. Sube la versión en `package.json` y anótala en `CHANGELOG.md`. Los plugins llevan la suya (`market/<id>`).
4. `git commit` y `git tag vX.Y.Z`.

## Generar el paquete

```
npm run empaquetar
```

Crea `dist/Atalaya-<versión>.zip` a partir del último commit (no del disco), con su huella sha256. Es lo que se publica
como versión en el repositorio.

## Que la app avise de la versión nueva

En `package.json`, pon el repositorio en `atalaya.actualizaciones` (`"usuario/repo"`). Cada instalación consulta la última
release **publicada** (no los borradores ni las etiquetas sueltas) y, si es más nueva que la suya, muestra el aviso.
Sin ese campo no consulta nada.

## Cómo lo actualiza una PM

Descarga el zip de la versión nueva, lo descomprime y ejecuta **`Instalar Atalaya.cmd`** con `-Destino` apuntando a su
carpeta de Atalaya. El instalador conserva su cartera, su configuración, sus sesiones y sus plugins, y solo actualiza el
programa. La configuración de su equipo (`config/`) no viene en el paquete: se la da quien la mantenga.

## Desarrollar sin mezclar

Trabaja en un clon del repositorio, con la cartera de ejemplo, y deja tus pruebas con datos reales en otra instalación
(la que crea el instalador). Así nada de lo tuyo puede acabar en un commit.
