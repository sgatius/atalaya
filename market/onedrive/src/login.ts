// Login por navegador (Playwright + Chrome/Edge del sistema): el usuario completa el SSO de Microsoft
// y se capturan las cookies de sesión de SharePoint (FedAuth, rtFa). Nunca se imprimen sus valores.
import { chromium, type Browser, type BrowserContext } from "playwright-core";

export interface StoredCookie {
  name: string;
  value: string;
  domain: string;
  path: string;
  expires: number; // segundos epoch; -1 = de sesión
}

const LAUNCH = { headless: false, args: ["--disable-blink-features=AutomationControlled"] };
const MAX_WAIT_MS = 5 * 60 * 1000;
const POLL_MS = 2000;

async function launchBrowser(): Promise<Browser> {
  for (const channel of ["chrome", "msedge"]) {
    try {
      return await chromium.launch({ ...LAUNCH, channel });
    } catch {
      console.error(`Navegador "${channel}" no disponible`);
    }
  }
  try {
    return await chromium.launch(LAUNCH);
  } catch {
    throw new Error("No se encontró Google Chrome ni Microsoft Edge instalados para el inicio de sesión. Usa el campo COOKIE como alternativa.");
  }
}

const hostOf = (u: string) => new URL(u).host.toLowerCase();

async function waitFedAuth(context: BrowserContext, pageUrl: () => string, host: string, maxMs: number): Promise<boolean> {
  for (let t = 0; t < maxMs; t += POLL_MS) {
    const cookies = await context.cookies(`https://${host}/`);
    const onHost = (() => {
      try {
        return hostOf(pageUrl()) === host;
      } catch {
        return false;
      }
    })();
    if (onHost && cookies.some((c) => c.name === "FedAuth" && c.value)) return true;
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
  return false;
}

/** Abre el navegador en OneDrive del tenant, espera al SSO y devuelve las cookies de *.sharepoint.com. */
export async function interactiveLogin(myUrl: string, rootUrl: string): Promise<StoredCookie[]> {
  const browser = await launchBrowser();
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    console.error(`Abriendo ${myUrl}: completa el inicio de sesión en la ventana del navegador…`);
    await page.goto(myUrl, { waitUntil: "domcontentloaded" });
    if (!(await waitFedAuth(context, () => page.url(), hostOf(myUrl), MAX_WAIT_MS)))
      throw new Error("Tiempo agotado: no se completó el inicio de sesión en OneDrive (5 min)");
    // Segunda visita al host raíz (sitios de SharePoint): suele ser silenciosa gracias a rtFa
    try {
      await page.goto(rootUrl, { waitUntil: "domcontentloaded" });
      await waitFedAuth(context, () => page.url(), hostOf(rootUrl), 60 * 1000);
    } catch {
      console.error("No se pudo obtener la sesión del host raíz de SharePoint; solo funcionará OneDrive personal");
    }
    const all = await context.cookies();
    return all
      .filter((c) => /(^|\.)sharepoint\.com$/i.test(c.domain.replace(/^\./, "")) && c.value)
      .map((c) => ({ name: c.name, value: c.value, domain: c.domain, path: c.path, expires: c.expires }));
  } finally {
    await browser.close().catch(() => {});
  }
}
