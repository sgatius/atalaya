// «Probar conexión»: comprueba la sesión y, si falta o ha caducado, lanza el login SSO (lo mismo que jira_login).
export interface ProbarDeps {
  baseUrl: string;
  sessionToken: string;
  isValid(token: string): Promise<boolean>;
  login(): Promise<string>;
  log(linea: string): void;
}

export async function probarConexion(d: ProbarDeps): Promise<boolean> {
  if (d.sessionToken && (await d.isValid(d.sessionToken))) {
    d.log(`✅ Jira OK — ${d.baseUrl} — sesión válida`);
    return true;
  }
  d.log(`${d.sessionToken ? "La sesión de Jira ha caducado" : "Sin sesión de Jira"}: se abre el navegador para iniciar sesión (SSO)…`);
  try {
    const token = await d.login();
    if (await d.isValid(token)) {
      d.log(`✅ Jira OK — ${d.baseUrl} — sesión iniciada`);
      return true;
    }
    d.log("❌ Se ha iniciado sesión, pero Jira no la acepta");
  } catch (e) {
    d.log(`❌ No se pudo iniciar sesión en Jira: ${(e as Error).message}`);
  }
  return false;
}
