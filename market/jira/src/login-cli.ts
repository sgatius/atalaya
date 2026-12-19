#!/usr/bin/env node

/**
 * Atalaya Jira - Standalone Login Script
 *
 * Opens a browser for SSO login and captures the tenant.session.token cookie.
 * The token is saved to the .env file automatically.
 *
 * Usage:
 *   node dist/login-cli.js
 *   npm run login
 */

import { interactiveLogin } from "./login.js";

async function main() {
  try {
    const token = await interactiveLogin();
    console.log("Token saved successfully.");
    console.log("You can now start the MCP server with: npm start");
    process.exit(0);
  } catch (error) {
    console.error("Login failed:", (error as Error).message);
    process.exit(1);
  }
}

main();
