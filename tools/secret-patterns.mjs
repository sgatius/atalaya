// Basic secret detection. Conservative: prefers false positives over leaking credentials into Git.
export const SECRET_PATTERNS = [
  { name: "private-key", re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { name: "aws-access-key", re: /\b(AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { name: "github-token", re: /\bgh[pousr]_[A-Za-z0-9]{30,}\b/ },
  { name: "slack-token", re: /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/ },
  { name: "openai-like-key", re: /\bsk-[A-Za-z0-9_-]{20,}\b/ },
  { name: "google-api-key", re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { name: "jwt", re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/ },
  { name: "basic-auth-url", re: /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:[^\s:/@]{3,}@/i },
  {
    name: "assignment",
    // La regla de siempre, intacta, y aparte la clave justo detrás de un salto escapado (\n, \r o \t de un registro pegado
    // como JSON), con los saltos escapados admitidos tras el separador y el valor cortado en el siguiente salto escapado.
    re: /(?:\b(password|passwd|pwd|secret|api[_-]?key|access[_-]?token|client[_-]?secret|auth[_-]?token)\b\s*[:=]\s*["']?(?!\$\{|<|\*{3}|xxx|changeme|example|placeholder)[^\s"'`]{6,})|(?:(?<=\\[nrt])(?:password|passwd|pwd|secret|api[_-]?key|access[_-]?token|client[_-]?secret|auth[_-]?token)\b\s*[:=](?:\s|\\[nrt])*["']?(?!\$\{|<|\*{3}|xxx|changeme|example|placeholder)(?:(?!\\[nrt])[^\s"'`]){6,})/i,
  },
];

export function findSecrets(text) {
  const found = [];
  for (const { name, re } of SECRET_PATTERNS) if (re.test(text)) found.push(name);
  return found;
}

export const EXCLUDED_FILE_RE = /(^|\/)(\.env(\..*)?|.*\.pem|.*\.key|id_rsa.*|id_ed25519.*|credentials.*|secrets.*)$/i;
export const MAX_FILE_BYTES = 1024 * 1024;
