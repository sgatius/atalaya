#!/usr/bin/env node
// Plugin Playwright para Atalaya: lanza el servidor oficial @playwright/mcp (versión fijada) por stdio con los argumentos
// derivados de la configuración del plugin. stdout es el canal MCP: este proceso no escribe nada en él en modo servidor
// (el hijo hereda stdin/stdout/stderr y habla MCP directamente con opencode).
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

type Mode = "extension" | "cdp" | "launch";

const env = process.env;
const mode = (env.PLAYWRIGHT_ATALAYA_MODE || "launch").trim() as Mode;
const config = {
  mode,
  cdpEndpoint: (env.PLAYWRIGHT_ATALAYA_CDP_ENDPOINT || "").trim().replace(/\/$/, ""),
  browser: (env.PLAYWRIGHT_ATALAYA_BROWSER || "chrome").trim(),
  headless: /^(1|true|yes)$/i.test(env.PLAYWRIGHT_ATALAYA_HEADLESS || ""),
  userDataDir: (env.PLAYWRIGHT_ATALAYA_USER_DATA_DIR || "").trim() || join(homedir(), ".atalaya", "atalaya-playwright-profile"),
  isolated: /^(1|true|yes)$/i.test(env.PLAYWRIGHT_ATALAYA_ISOLATED || ""),
  profileDirName: (env.PLAYWRIGHT_ATALAYA_PROFILE_DIR_NAME || "").trim(),
  caps: (env.PLAYWRIGHT_ATALAYA_CAPS || "").trim(),
  outputDir: (env.PLAYWRIGHT_ATALAYA_OUTPUT_DIR || "").trim(),
  allowedOrigins: (env.PLAYWRIGHT_ATALAYA_ALLOWED_ORIGINS || "").trim(),
  extensionToken: env.PLAYWRIGHT_ATALAYA_EXTENSION_TOKEN || "",
};

const here = dirname(fileURLToPath(import.meta.url));
const cli = join(here, "..", "node_modules", "@playwright", "mcp", "cli.js");

function buildArgs(): string[] {
  const a: string[] = [];
  if (config.mode === "extension") {
    a.push("--extension");
    if (config.browser === "chrome" || config.browser === "msedge") a.push("--browser", config.browser);
    if (config.profileDirName) a.push("--profile-dir-name", config.profileDirName);
  } else if (config.mode === "cdp") {
    a.push("--cdp-endpoint", config.cdpEndpoint);
  } else {
    a.push("--browser", config.browser);
    if (config.headless) a.push("--headless");
    if (config.isolated) a.push("--isolated");
    else a.push("--user-data-dir", config.userDataDir);
  }
  if (config.caps) a.push("--caps", config.caps);
  if (config.outputDir) a.push("--output-dir", config.outputDir);
  if (config.allowedOrigins) a.push("--allowed-origins", config.allowedOrigins);
  return a;
}

function validate(): string | null {
  if (!["extension", "cdp", "launch"].includes(config.mode)) return `MODE inválido (${config.mode}): usa extension, cdp o launch`;
  if (config.mode === "cdp" && !config.cdpEndpoint) return "Falta CDP_ENDPOINT (obligatorio en modo cdp)";
  if (!existsSync(cli)) return "No se encuentra @playwright/mcp: reinstala el plugin (npm ci)";
  return null;
}

async function testConnection(): Promise<{ ok: boolean; detail: string }> {
  const err = validate();
  if (err) return { ok: false, detail: err };
  if (config.mode === "cdp") {
    try {
      const res = await fetch(`${config.cdpEndpoint}/json/version`, { signal: AbortSignal.timeout(10000) });
      if (!res.ok) return { ok: false, detail: `CDP respondió HTTP ${res.status}` };
      const v = (await res.json()) as { Browser?: string };
      return { ok: true, detail: `CDP accesible (${v.Browser || "navegador"}) en ${config.cdpEndpoint}` };
    } catch (e) {
      return { ok: false, detail: `CDP no accesible en ${config.cdpEndpoint}: ${e instanceof Error ? e.message : String(e)}` };
    }
  }
  if (config.mode === "extension") {
    return {
      ok: true,
      detail: `modo extension (${config.browser}): requiere la extensión «Playwright MCP Bridge» instalada; ` +
        `se conectará a tu navegador en curso en la primera tool${config.extensionToken ? " (token configurado)" : " (pedirá aprobar la conexión)"}`,
    };
  }
  return { ok: true, detail: `modo launch: abrirá ${config.browser}${config.headless ? " headless" : ""}${config.isolated ? " con perfil aislado" : ` con perfil persistente (${config.userDataDir})`}; para usar tu navegador en curso con tus cookies instala la extensión Playwright MCP Bridge y elige MODE=extension` };
}

if (process.argv.includes("--test-connection")) {
  const r = await testConnection();
  console.log(r.ok ? `OK — ${r.detail}` : `ERROR — ${r.detail}`);
  process.exit(r.ok ? 0 : 1);
}

const problem = validate();
if (problem) {
  console.error(`atalaya-playwright: ${problem}`);
  process.exit(1);
}

const childEnv: NodeJS.ProcessEnv = { ...process.env };
if (config.extensionToken) childEnv.PLAYWRIGHT_MCP_EXTENSION_TOKEN = config.extensionToken;

const child = spawn(process.execPath, [cli, ...buildArgs()], { stdio: "inherit", env: childEnv });
console.error(`atalaya-playwright MCP listo (stdio, modo ${config.mode})`);
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(sig, () => child.kill(sig));
child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
child.on("error", (e) => {
  console.error(`atalaya-playwright: no se pudo arrancar @playwright/mcp: ${e.message}`);
  process.exit(1);
});
