#!/usr/bin/env node

/**
 * Atalaya Jira MCP Server - Entry Point
 *
 * Usage:
 *   node dist/index.js                  # Uses token from .env
 *   node dist/index.js --token=<value>  # Uses provided token
 *   node dist/index.js --login          # Interactive SSO login first, then starts server
 */

const args = process.argv.slice(2);

async function main() {
  if (args.includes("--test-connection")) {
    // Used by Atalaya's «Probar conexión». Never prints the token.
    const { loadConfig } = await import("./config.js");
    const { JiraClient } = await import("./jira-client.js");
    const config = loadConfig();
    if (!config.jiraBaseUrl) {
      const { MISSING_BASE_URL_MESSAGE } = await import("./config.js");
      console.log(`❌ ${MISSING_BASE_URL_MESSAGE}`);
      process.exit(1);
    }
    const { probarConexion } = await import("./test-connection.js");
    const { interactiveLogin } = await import("./login.js");
    const ok = await probarConexion({
      baseUrl: config.jiraBaseUrl,
      sessionToken: config.sessionToken,
      isValid: (token) => new JiraClient({ ...config, sessionToken: token }).isSessionValid(),
      login: interactiveLogin,
      log: (l) => console.log(l),
    });
    process.exit(ok ? 0 : 1);
  }
  if (args.includes("--ui")) {
    // Pantalla del plugin en Atalaya (HTTP local en ATALAYA_UI_PORT; stdout libre en este modo)
    const port = Number(process.env.ATALAYA_UI_PORT);
    if (!port) {
      console.error("Falta ATALAYA_UI_PORT");
      process.exit(1);
    }
    const { loadConfig } = await import("./config.js");
    const { JiraClient } = await import("./jira-client.js");
    const { createSessionManager } = await import("./session.js");
    const { createMirror, atalayaRoot } = await import("./mirror/index.js");
    const { startUi } = await import("./http.js");
    const config = loadConfig();
    const jira = new JiraClient(config);
    const session = createSessionManager(jira, config.sessionToken);
    // En la pantalla no se abre el navegador solo: el usuario pulsa «Iniciar sesión (SSO)»
    jira.setSessionExpiredHandler(async () => "La sesión de Jira no es válida o ha caducado: pulsa «Iniciar sesión (SSO)».");
    const mirror = createMirror(jira, config);
    await mirror.ensureRoot();
    const { url } = await startUi(
      { jira, mirror, session, baseUrl: config.jiraBaseUrl, atalayaRoot: atalayaRoot(), storyPointsField: config.storyPointsField },
      port
    );
    const stop = () => process.exit(0);
    process.on("SIGTERM", stop);
    process.on("SIGINT", stop);
    console.log(`Jira (pantalla) en ${url} — espejo en ${mirror.root}`);
    return;
  }
  if (args.includes("--login")) {
    // Interactive login mode
    const { interactiveLogin } = await import("./login.js");
    const token = await interactiveLogin();

    // Now start the server with the captured token
    process.argv.push(`--token=${token}`);
    await import("./server.js");
  } else {
    // Normal mode - start server directly
    await import("./server.js");
  }
}

main().catch((error) => {
  console.error("Fatal error:", error);
  process.exit(1);
});
