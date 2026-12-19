// `pm hook`: lo llaman los hooks de Claude Code (.claude/settings.json) en las sesiones de la pestaña Code abiertas
// sobre la carpeta de Atalaya (nivel 2, SPEC §4.3). Lee el JSON del evento por stdin, lo resume y lo añade al
// registro de eventos; la app lo ve al instante. Nunca bloquea ni falla: sale siempre con 0 y sin escribir en stdout
// (lo que un hook escribe en stdout puede llegarle a Claude).
import fs from "node:fs";
import * as eventos from "./eventos.mjs";

const MAX_COLA = 256 * 1024;

/** Último texto del asistente leyendo el final de la transcripción (formato interno: solo como mejor esfuerzo). */
export function ultimaRespuesta(transcriptPath) {
  try {
    const st = fs.statSync(transcriptPath);
    const fd = fs.openSync(transcriptPath, "r");
    const len = Math.min(st.size, MAX_COLA);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, st.size - len);
    fs.closeSync(fd);
    const lineas = buf.toString("utf8").split(/\r?\n/).filter(Boolean).reverse();
    for (const l of lineas) {
      let o;
      try { o = JSON.parse(l); } catch { continue; }
      const msg = o?.message;
      if (o?.type !== "assistant" || !Array.isArray(msg?.content)) continue;
      const t = msg.content.filter((c) => c?.type === "text").map((c) => c.text || "").join("\n").trim();
      if (t) return t;
    }
  } catch {}
  return null;
}

const corto = (s, n = 1500) => (typeof s === "string" ? (s.length > n ? `${s.slice(0, n)}…` : s) : s);

/** Convierte la entrada de un hook en un evento del registro (o null si no interesa). */
export function eventoDeHook(e) {
  if (!e || typeof e !== "object" || !e.hook_event_name) return null;
  const base = { fuente: "code", tipo: e.hook_event_name, sesion: e.session_id || null, cwd: e.cwd || null };
  switch (e.hook_event_name) {
    case "SessionStart":
      return { ...base, origen: e.source || null, modelo: e.model || null };
    case "UserPromptSubmit":
      return { ...base, peticion: corto(e.prompt) };
    case "PostToolUse":
    case "PostToolUseFailure": {
      const resp = e.tool_response;
      const fallo = e.hook_event_name === "PostToolUseFailure" || (resp && typeof resp === "object" && (resp.isError || resp.is_error || resp.success === false));
      return { ...base, tipo: "PostToolUse", tool: e.tool_name || null, args: eventos.resumir(e.tool_input), ok: !fallo, ...(e.agent_type ? { agente: e.agent_type } : {}) };
    }
    case "SubagentStart":
    case "SubagentStop":
      return { ...base, agente: e.agent_type || e.agent_id || null };
    case "Stop": {
      const t = e.last_assistant_message || (e.transcript_path ? ultimaRespuesta(e.transcript_path) : null);
      return { ...base, respuesta: corto(t) };
    }
    case "SessionEnd":
      return { ...base, motivo: e.reason || null };
    default:
      return null;
  }
}

export async function ejecutarHook({ entrada = process.stdin, root } = {}) {
  try {
    let raw = "";
    for await (const chunk of entrada) { raw += chunk; if (raw.length > 4 * 1024 * 1024) break; }
    const ev = eventoDeHook(JSON.parse(raw));
    if (ev) eventos.registrar(ev, root);
  } catch {}
}
