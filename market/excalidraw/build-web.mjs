// Empaqueta el editor web (web/) en dist/web con esbuild: React + @excalidraw/excalidraw, sin CDN para el código.
import { build } from "esbuild";
import { cpSync, mkdirSync, rmSync } from "node:fs";

rmSync("dist/web", { recursive: true, force: true });
mkdirSync("dist/web", { recursive: true });
await build({
  entryPoints: ["web/main.tsx"],
  bundle: true,
  format: "esm",
  splitting: true,
  outdir: "dist/web",
  minify: true,
  sourcemap: false,
  jsx: "automatic",
  conditions: ["production"],
  loader: { ".woff2": "file", ".ttf": "file", ".png": "file", ".svg": "file" },
  define: { "process.env.NODE_ENV": '"production"', "process.env.IS_PREACT": '"false"' },
  logLevel: "warning",
});
cpSync("web/index.html", "dist/web/index.html");
cpSync("node_modules/@excalidraw/excalidraw/dist/prod/fonts", "dist/web/fonts", { recursive: true });
console.log("web OK → dist/web");
