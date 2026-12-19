#!/usr/bin/env node
// Plantilla de plugin MCP para Atalaya.
// REGLAS: stdout es el canal MCP (stdio): NO uses console.log en modo servidor; usa console.error para trazas.
// La configuración llega por variables de entorno (las inyecta `atalaya plugin run` según "env" del manifest).
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

const config = {
  baseUrl: (process.env.MI_PLUGIN_BASE_URL || "").replace(/\/$/, ""),
  token: process.env.MI_PLUGIN_API_TOKEN || "",
  timeoutMs: Number(process.env.MI_PLUGIN_TIMEOUT_MS || 30000),
};

async function ping(): Promise<{ ok: boolean; detail: string }> {
  if (!config.baseUrl) return { ok: false, detail: "Falta BASE_URL" };
  try {
    const res = await fetch(config.baseUrl, {
      headers: config.token ? { Authorization: `Bearer ${config.token}` } : {},
      signal: AbortSignal.timeout(config.timeoutMs),
    });
    return { ok: res.ok, detail: `HTTP ${res.status}` };
  } catch (err) {
    return { ok: false, detail: err instanceof Error ? err.message : String(err) };
  }
}

if (process.argv.includes("--test-connection")) {
  // Modo prueba (botón «Probar conexión» del dashboard): aquí sí se puede escribir en stdout. Nunca imprimas el token.
  const r = await ping();
  console.log(r.ok ? `OK — ${config.baseUrl} — ${r.detail}` : `ERROR — ${r.detail}`);
  process.exit(r.ok ? 0 : 1);
}

const server = new McpServer({ name: "mi-plugin", version: "0.1.0" });

server.registerTool(
  "mi_plugin_ping",
  { title: "Ping", description: "Comprueba la conexión con el servicio", inputSchema: {} },
  async () => {
    const r = await ping();
    return { content: [{ type: "text", text: r.ok ? `Conectado (${r.detail})` : `Sin conexión: ${r.detail}` }], isError: !r.ok };
  },
);

await server.connect(new StdioServerTransport());
console.error("mi-plugin MCP listo (stdio)");
