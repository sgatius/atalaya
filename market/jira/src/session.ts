// Gestión de la sesión SSO compartida por el servidor MCP y la pantalla (--ui).
import { loadSessionToken } from "./config.js";
import type { JiraClient } from "./jira-client.js";

const LOGIN_FAILURE_WAIT_MS = 3000;

export interface SessionManager {
  /** Lanza el login (si no hay uno en curso) y devuelve el mensaje para el usuario */
  handleSessionExpired(): Promise<string>;
  /** Estado del login en curso */
  status(): { loginInProgress: boolean; lastError?: string };
}

export function createSessionManager(jira: JiraClient, initialToken: string): SessionManager {
  let currentToken = initialToken;
  let loginInProgress: Promise<void> | null = null;
  let lastLoginError: string | undefined;

  function applyToken(token: string): void {
    currentToken = token;
    jira.updateToken(token);
  }

  // Runs in the background: the SSO can take longer than a tool call may wait
  function startLogin(): Promise<void> {
    if (!loginInProgress) {
      lastLoginError = undefined;
      loginInProgress = import("./login.js")
        .then(({ interactiveLogin }) => interactiveLogin())
        .then(applyToken)
        .catch((error: Error) => {
          lastLoginError = error.message;
          console.error("Login failed:", error.message);
        })
        .finally(() => {
          loginInProgress = null;
        });
    }
    return loginInProgress;
  }

  async function handleSessionExpired(): Promise<string> {
    if (loginInProgress) {
      return "Hay un inicio de sesión de Jira en curso. Complétalo en la ventana del navegador y vuelve a pedirlo.";
    }

    // Another process or `npm run login` may have renewed the session already
    const savedToken = loadSessionToken();
    if (savedToken && savedToken !== currentToken) {
      applyToken(savedToken);
      return "Se ha cargado una sesión de Jira más reciente. Vuelve a pedirlo.";
    }

    // Launch errors surface quickly, so report them instead of a window that never opened
    await Promise.race([startLogin(), new Promise((done) => setTimeout(done, LOGIN_FAILURE_WAIT_MS))]);

    if (lastLoginError) return `No se pudo iniciar sesión en Jira: ${lastLoginError}`;
    if (!loginInProgress) return "Sesión de Jira iniciada. Vuelve a pedirlo.";
    return "La sesión de Jira no es válida o ha caducado. Se ha abierto el navegador: completa el inicio de sesión y vuelve a pedirlo.";
  }

  return {
    handleSessionExpired,
    status: () => ({ loginInProgress: Boolean(loginInProgress), lastError: lastLoginError }),
  };
}
