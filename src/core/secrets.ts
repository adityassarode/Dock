/**
 * Recognising credentials in text.
 *
 * Rule for every function here: a secret VALUE is never returned, never put in a message and never logged.
 * Results only say what kind of thing was found, how many, and (for settings files) the NAME of the setting.
 */

export interface SecretRule {
  kind: string;
  re: RegExp;
  /** The public, non-secret start of this kind of key. Safe to show. */
  prefix: string;
}

export const SECRET_RULES: SecretRule[] = [
  { kind: "Anthropic API key", re: /sk-ant-[A-Za-z0-9_-]{20,}/, prefix: "sk-ant-" },
  { kind: "OpenAI API key", re: /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{32,}/, prefix: "sk-" },
  { kind: "Hugging Face token", re: /\bhf_[A-Za-z0-9]{30,}/, prefix: "hf_" },
  { kind: "Groq API key", re: /\bgsk_[A-Za-z0-9]{20,}/, prefix: "gsk_" },
  { kind: "Weights & Biases key", re: /WANDB_API_KEY\s*[=:]\s*['"]?[0-9a-f]{40}/, prefix: "WANDB_API_KEY" },
  { kind: "AWS access key", re: /\bAKIA[0-9A-Z]{16}\b/, prefix: "AKIA" },
  { kind: "GitHub token", re: /\bgh[pousr]_[A-Za-z0-9]{36,}/, prefix: "gh" },
  { kind: "Google API key", re: /\bAIza[0-9A-Za-z_-]{35}\b/, prefix: "AIza" },
  { kind: "Slack token", re: /\bxox[abprs]-[A-Za-z0-9-]{10,}/, prefix: "xox" },
  { kind: "Stripe secret key", re: /\b[sr]k_live_[A-Za-z0-9]{20,}/, prefix: "sk_live_" },
  { kind: "Private key", re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----/, prefix: "" },
];

/** Describes a match without revealing it: only the public prefix and the length. */
export function describeSecret(rule: SecretRule, match: string): string {
  if (!rule.prefix) return "a private key block";
  return `${rule.prefix}… (${match.length} characters)`;
}

/** Kept for older callers: shows only the length and never any characters of the value. */
export const mask = (s: string): string => `(${s.length} characters, hidden)`;

export interface ContentScan {
  /** True when something that looks like a real credential is in the text. */
  found: boolean;
  /** For example "Groq API key" or "password inside a connection URL". */
  kinds: string[];
  /** Names of settings that hold a value, for example "GROQ_API_KEY". Never the values. */
  names: string[];
  count: number;
}

const CREDENTIAL_NAME = /(SECRET|PASSWORD|PASSWD|\bPWD\b|TOKEN|API[_-]?KEY|APIKEY|PRIVATE[_-]?KEY|CREDENTIAL|ACCESS[_-]?KEY|CLIENT[_-]?SECRET|AUTH|SALT|SIGNING|ENCRYPTION)/i;
const PLACEHOLDER =
  /^(?:|changeme|change[_-]?me|your[_\- ].*|<.*>|\$\{.*\}|\$[A-Za-z_]+|x{3,}|\*{3,}|\.{3}|todo|tbd|null|none|undefined|example.*|dummy|placeholder|replace[_-]?me|insert.*|secret|password|token|key|test|false|true|0|1)$/i;
const URL_WITH_PASSWORD = /\b[a-z][a-z0-9+.-]*:\/\/[^\s:@/'"]+:([^\s@/'"]+)@[^\s'"]+/i;

const stripQuotes = (v: string): string => {
  let s = v.trim();
  const hash = s.search(/\s#/);
  if (hash >= 0 && !/^["']/.test(s)) s = s.slice(0, hash).trim();
  const m = s.match(/^(["'])(.*)\1/);
  return (m ? m[2] : s).trim();
};

/** Reads KEY=value lines (a .env file) and reports which settings hold a real-looking credential. */
export function scanEnvText(text: string): ContentScan {
  const out: ContentScan = { found: false, kinds: [], names: [], count: 0 };
  for (const raw of text.split(/\r?\n/)) {
    const m = raw.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*[=:]\s*(.*)$/);
    if (!m || m[0].trim().startsWith("#")) continue;
    const name = m[1];
    const value = stripQuotes(m[2]);
    if (!value || PLACEHOLDER.test(value)) continue;
    const urlCred = value.match(URL_WITH_PASSWORD);
    if (urlCred && !PLACEHOLDER.test(urlCred[1])) {
      out.count++;
      out.names.push(name);
      if (!out.kinds.includes("password inside a connection URL")) out.kinds.push("password inside a connection URL");
      continue;
    }
    if (CREDENTIAL_NAME.test(name) && value.length >= 6) {
      out.count++;
      out.names.push(name);
      if (!out.kinds.includes("secret-looking setting")) out.kinds.push("secret-looking setting");
    }
  }
  out.found = out.count > 0;
  return out;
}

/** Looks for known key formats anywhere in the text. */
export function scanKnownSecrets(text: string): ContentScan {
  const out: ContentScan = { found: false, kinds: [], names: [], count: 0 };
  for (const line of text.split("\n")) {
    if (line.length > 4000) continue;
    for (const rule of SECRET_RULES) {
      if (rule.re.test(line)) {
        out.count++;
        if (!out.kinds.includes(rule.kind)) out.kinds.push(rule.kind);
        break;
      }
    }
  }
  out.found = out.count > 0;
  return out;
}

export type SensitiveFamily = "env" | "private-key" | "cloud-credentials" | "local-config";

/** Scans a sensitive file by what kind of file it is. */
export function scanSensitiveText(text: string, family: SensitiveFamily): ContentScan {
  const known = scanKnownSecrets(text);
  if (family === "env") {
    const env = scanEnvText(text);
    return merge(known, env);
  }
  if (family === "cloud-credentials" || family === "local-config") {
    const extra: ContentScan = { found: false, kinds: [], names: [], count: 0 };
    if (/"private_key"\s*:\s*"[^"]{20,}/.test(text)) add(extra, "private key inside a credentials file");
    if (/"client_secret"\s*:\s*"[^"]{8,}/.test(text)) add(extra, "client secret");
    if (/aws_secret_access_key\s*=\s*\S{20,}/i.test(text)) add(extra, "AWS secret access key");
    if (/_authToken\s*=\s*[^\s$]{8,}/.test(text) || /:_password\s*=\s*\S+/.test(text)) add(extra, "package registry token");
    if (/^\s*password\s*[=:]\s*\S{4,}/im.test(text)) add(extra, "password setting");
    if (/"auth"\s*:\s*"[A-Za-z0-9+/=]{10,}"/.test(text)) add(extra, "registry login");
    if (/client-key-data\s*:\s*\S{20,}|^\s*token\s*:\s*\S{12,}/im.test(text)) add(extra, "cluster access key");
    return merge(merge(known, extra), scanEnvText(text));
  }
  return known;
}

function add(s: ContentScan, kind: string): void {
  s.found = true;
  s.count++;
  if (!s.kinds.includes(kind)) s.kinds.push(kind);
}

function merge(a: ContentScan, b: ContentScan): ContentScan {
  return {
    found: a.found || b.found,
    kinds: [...new Set([...a.kinds, ...b.kinds])],
    names: [...new Set([...a.names, ...b.names])],
    count: a.count + b.count,
  };
}
