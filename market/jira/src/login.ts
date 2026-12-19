import { chromium, type Browser } from "playwright";
import { requireBaseUrl, saveSessionToken, sessionFilePath } from "./config.js";

const LAUNCH_OPTIONS = {
  headless: false,
  args: ["--disable-blink-features=AutomationControlled"],
};

// Prefers the installed browsers so the Chromium download is optional
async function launchBrowser(): Promise<Browser> {
  for (const channel of ["chrome", "msedge"]) {
    try {
      return await chromium.launch({ ...LAUNCH_OPTIONS, channel });
    } catch {
      console.error(`Browser channel "${channel}" is not available.`);
    }
  }

  return chromium.launch(LAUNCH_OPTIONS);
}

/**
 * Opens a browser and navigates to Jira.
 * The user completes SSO login manually.
 * Once the Jira dashboard loads, we capture the `tenant.session.token` cookie
 * and store it in the user profile.
 */
export async function interactiveLogin(): Promise<string> {
  // Sin URL configurada no se abre el navegador
  const baseUrl = requireBaseUrl();
  const browser = await launchBrowser();

  try {
    return await captureSessionToken(browser, baseUrl);
  } finally {
    await browser.close().catch(() => {});
  }
}

async function captureSessionToken(browser: Browser, JIRA_BASE_URL: string): Promise<string> {
  console.error("╔══════════════════════════════════════════════════════════╗");
  console.error("║     Atalaya Jira - Interactive Login                       ║");
  console.error("╠══════════════════════════════════════════════════════════╣");
  console.error("║  A browser window will open.                            ║");
  console.error("║  Please log in through your SSO portal.                 ║");
  console.error("║  The cookie will be captured automatically.             ║");
  console.error("╚══════════════════════════════════════════════════════════╝");
  console.error("");

  const context = await browser.newContext({
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    viewport: { width: 1280, height: 900 },
  });

  const page = await context.newPage();

  console.error(`Navigating to ${JIRA_BASE_URL} ...`);
  await page.goto(JIRA_BASE_URL, { waitUntil: "domcontentloaded" });

  console.error("Waiting for successful login...");
  console.error("(Complete the SSO login in the browser window)");
  console.error("");

  // Phase 1: Wait until we detect the tenant.session.token cookie
  // Poll every 2 seconds for up to 5 minutes
  const maxWaitMs = 5 * 60 * 1000;
  const pollIntervalMs = 2000;
  let elapsed = 0;
  let token: string | null = null;

  while (elapsed < maxWaitMs) {
    const cookies = await context.cookies();
    const sessionCookie = cookies.find(
      (c) => c.name === "tenant.session.token"
    );

    if (sessionCookie && sessionCookie.value) {
      token = sessionCookie.value;
      break;
    }

    await page.waitForTimeout(pollIntervalMs);
    elapsed += pollIntervalMs;

    // Also check if we're on the Jira board/dashboard (URL heuristic)
    const currentUrl = page.url();
    if (
      currentUrl.includes("/jira") ||
      currentUrl.includes("/browse") ||
      currentUrl.includes("/board") ||
      currentUrl.includes("/secure")
    ) {
      // Re-check cookies after navigation
      const cookiesAfterNav = await context.cookies();
      const sc = cookiesAfterNav.find(
        (c) => c.name === "tenant.session.token"
      );
      if (sc && sc.value) {
        token = sc.value;
        break;
      }
    }
  }

  if (!token) {
    throw new Error(
      "Timeout: Could not capture tenant.session.token cookie after 5 minutes."
    );
  }

  console.error("Session token captured. Verifying API access...");

  // Phase 2: Navigate to the REST API to verify the token actually works.
  // Atlassian may require step-up authentication (MFA second factor), which
  // redirects the browser to id.atlassian.com. We keep Playwright open so the
  // user can complete that verification. Only once the API returns valid JSON
  // do we consider the login truly complete.
  const apiUrl = `${JIRA_BASE_URL}/rest/api/3/myself`;
  await page.goto(apiUrl, { waitUntil: "domcontentloaded" });

  let apiVerified = false;
  let verifyElapsed = 0;
  let stepUpMessageShown = false;

  while (verifyElapsed < maxWaitMs) {
    // Check if the current page content is JSON (API responded correctly)
    try {
      const bodyText = await page.evaluate(() => document.body?.innerText || "");
      if (bodyText.startsWith("{")) {
        // Looks like JSON - parse to confirm
        JSON.parse(bodyText);
        apiVerified = true;
        console.error("API access verified successfully!");
        break;
      }
    } catch {
      // Not valid JSON yet, keep waiting
    }

    // Inform the user once if step-up / MFA is required.
    // IMPORTANT: Do NOT navigate or redirect — just wait for the user to
    // complete the verification manually in the browser window.
    if (!stepUpMessageShown) {
      const currentUrl = page.url();
      if (
        currentUrl.includes("id.atlassian.com") ||
        currentUrl.includes("step-up") ||
        currentUrl.includes("login")
      ) {
        stepUpMessageShown = true;
        console.error("");
        console.error("Additional verification required (step-up / MFA).");
        console.error("Please complete the verification in the browser window...");
        console.error("(Waiting — no further redirects will be triggered)");
        console.error("");
      }
    }

    await page.waitForTimeout(pollIntervalMs);
    verifyElapsed += pollIntervalMs;
  }

  // Re-capture the token after step-up (it may have been refreshed)
  const finalCookies = await context.cookies();
  const finalSessionCookie = finalCookies.find(
    (c) => c.name === "tenant.session.token"
  );
  if (finalSessionCookie && finalSessionCookie.value) {
    token = finalSessionCookie.value;
  }

  if (!apiVerified) {
    throw new Error(
      "Timeout: API access could not be verified after login. " +
      "The token was captured but step-up authentication may not have been completed."
    );
  }

  saveSessionToken(token);

  console.error("");
  console.error(`Login successful! Session saved to ${sessionFilePath()}`);
  console.error("");

  return token;
}
