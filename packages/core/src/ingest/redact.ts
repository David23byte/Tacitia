/**
 * Local secret redactor — strips API keys, tokens, JWTs, cookies, private keys,
 * and plaintext credentials before any transcript is stored or sent to an LLM.
 * Intentionally preserves code blocks so Tacitia can catch code-level AI complicity.
 */

const SECRET_PATTERNS: Array<{ name: string; pattern: RegExp; replacement: string }> = [
  {
    name: "private_key_block",
    pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
    replacement: "[REDACTED_PRIVATE_KEY]",
  },
  {
    name: "anthropic_key",
    pattern: /\bsk-ant-[A-Za-z0-9_-]{16,}\b/g,
    replacement: "[REDACTED_ANTHROPIC_KEY]",
  },
  {
    name: "stripe_key",
    pattern: /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g,
    replacement: "[REDACTED_STRIPE_KEY]",
  },
  {
    name: "openai_key",
    pattern: /\bsk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{20,}\b/g,
    replacement: "[REDACTED_API_KEY]",
  },
  {
    name: "github_token",
    pattern: /\b(?:ghp|gho|ghu|ghs|ghr|github_pat)_[A-Za-z0-9_]{20,}\b/g,
    replacement: "[REDACTED_GITHUB_TOKEN]",
  },
  {
    name: "slack_token",
    pattern: /\bxox[baprs]-[0-9A-Za-z-]{16,}\b/g,
    replacement: "[REDACTED_SLACK_TOKEN]",
  },
  {
    name: "google_api_key",
    pattern: /\bAIza[0-9A-Za-z_-]{30,}\b/g,
    replacement: "[REDACTED_GOOGLE_KEY]",
  },
  {
    name: "aws_access_key",
    pattern: /\bAKIA[0-9A-Z]{16}\b/g,
    replacement: "[REDACTED_AWS_KEY]",
  },
  {
    name: "raw_jwt",
    pattern: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
    replacement: "[REDACTED_JWT]",
  },
  {
    name: "bearer_token",
    pattern: /\b(Bearer\s+)[A-Za-z0-9._~+/=-]{20,}\b/gi,
    replacement: "$1[REDACTED_TOKEN]",
  },
  {
    name: "cookie_header",
    pattern: /\b((?:Set-)?Cookie\s*:\s*)([^\r\n;]{8,})/gi,
    replacement: "$1[REDACTED_COOKIE]",
  },
  {
    name: "env_secret_assignment",
    pattern:
      /\b([A-Z0-9_]*(?:API_KEY|SECRET|PASSWORD|TOKEN|AUTH_TOKEN|PRIVATE_KEY)[A-Z0-9_]*\s*=\s*["']?)([^\s"'\n]{8,})(["']?)/g,
    replacement: "$1[REDACTED_SECRET]$3",
  },
  {
    name: "db_connection_password",
    pattern: /\b((?:postgres|postgresql|mysql|mongodb(?:\+srv)?|redis):\/\/[^:\s/]+:)([^@\s]+)(@)/gi,
    replacement: "$1[REDACTED_PASSWORD]$3",
  },
];

export interface RedactionResult {
  text: string;
  redactedCount: number;
}

export function redactSecrets(input: string): RedactionResult {
  let text = input;
  let redactedCount = 0;

  for (const { pattern, replacement } of SECRET_PATTERNS) {
    pattern.lastIndex = 0;
    const matches = text.match(pattern);
    if (matches && matches.length > 0) {
      redactedCount += matches.length;
      text = text.replace(pattern, replacement);
    }
  }

  return { text, redactedCount };
}
