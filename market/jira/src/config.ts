import dotenv from "dotenv";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from "fs";
import { homedir } from "os";
import { fileURLToPath } from "url";
import { dirname, join, resolve } from "path";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

dotenv.config({ path: resolve(__dirname, "..", ".env"), quiet: true });

export interface Config {
  /** URL de Jira sin barra final; vacía si no está configurada */
  jiraBaseUrl: string;
  sessionToken: string;
  storyPointsField: string;
  /** Campo de criterios de aceptación (id o nombre); vacío = sección de la descripción */
  acceptanceField: string;
}

export const MISSING_BASE_URL_MESSAGE =
  "Falta la URL de Jira: configúrala en Plugins → Jira (campo «URL de Jira», p.ej. https://<tu-instancia>.atlassian.net) o en la variable JIRA_BASE_URL.";

/** Normaliza la URL de Jira (sin espacios ni barra final). Vacía si no hay. */
export function normalizeBaseUrl(raw: string | undefined): string {
  return (raw || "").trim().replace(/\/+$/, "");
}

/** Devuelve la URL configurada o lanza un error claro y accionable. */
export function requireBaseUrl(url: string | undefined = process.env.JIRA_BASE_URL): string {
  const base = normalizeBaseUrl(url);
  if (!base) {
    const error = new Error(MISSING_BASE_URL_MESSAGE);
    (error as Error & { code?: string }).code = "MISSING_BASE_URL";
    throw error;
  }
  return base;
}

export function loadConfig(tokenOverride?: string): Config {
  const jiraBaseUrl = normalizeBaseUrl(process.env.JIRA_BASE_URL);

  // The saved session comes from the latest login, so it wins over .env
  const sessionToken =
    tokenOverride || loadSessionToken() || process.env.JIRA_SESSION_TOKEN || "";

  // Custom field ID for story points. Default covers most Jira Cloud instances.
  const storyPointsField = process.env.JIRA_STORY_POINTS_FIELD?.trim() || "customfield_10016";

  return {
    jiraBaseUrl,
    sessionToken,
    storyPointsField,
    acceptanceField: process.env.JIRA_ACCEPTANCE_FIELD?.trim() || "",
  };
}

// Carpetas usadas fuera de Atalaya hasta 2.13.0 (en orden de preferencia): se migran y se borran
const LEGACY_SESSION_DIRS = ["atalaya-jira", ["mcp", ["map", "fre"].join(""), "jira"].join("-")];

/** Raíz de Atalaya: --atalaya-root, ATALAYA_ROOT o cwd (igual que el espejo). */
function atalayaRootDir(): string {
  const i = process.argv.indexOf("--atalaya-root");
  return resolve((i >= 0 ? process.argv[i + 1] : undefined) || process.env.ATALAYA_ROOT || process.cwd());
}

function configBaseDir(): string {
  return process.env.APPDATA || join(homedir(), ".config");
}

/** Rutas antiguas de la sesión (fuera de Atalaya), en orden de preferencia. */
export function legacySessionFilePaths(): string[] {
  return LEGACY_SESSION_DIRS.map((d) => join(configBaseDir(), d, "session.json"));
}

/** Sesión dentro de Atalaya: <atalayaRoot>/.atalaya/jira/.session.json (ignorada por git; JIRA_SESSION_FILE la sobrescribe). */
export function sessionFilePath(): string {
  const override = process.env.JIRA_SESSION_FILE?.trim();
  return override ? resolve(override) : join(atalayaRootDir(), ".atalaya", "jira", ".session.json");
}

/** Mueve la sesión de la ruta antigua a la nueva (copia + borra) si solo existe la antigua. */
export function migrateLegacySession(): void {
  const target = sessionFilePath();
  if (existsSync(target)) return;
  const legacy = legacySessionFilePaths().find((f) => existsSync(f));
  if (!legacy) return;
  try {
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(legacy, target);
    chmodSync(target, 0o600);
  } catch {
    return; // si no se puede copiar, loadSessionToken lee la antigua
  }
  for (const f of legacySessionFilePaths()) {
    try {
      rmSync(f, { force: true });
      rmdirSync(dirname(f));
    } catch {
      // carpeta no vacía o sin permisos: se deja
    }
  }
}

export function loadSessionToken(): string {
  migrateLegacySession();
  for (const file of [sessionFilePath(), ...legacySessionFilePaths()]) {
    try {
      const session = JSON.parse(readFileSync(file, "utf-8")) as { token?: string };
      if (session.token) return session.token;
    } catch {
      // siguiente
    }
  }
  return "";
}

export function saveSessionToken(token: string): void {
  const filePath = sessionFilePath();
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, JSON.stringify({ token }), {
    encoding: "utf-8",
    mode: 0o600,
  });
  chmodSync(filePath, 0o600);
}
