/**
 * Removes credentials from a text an engineer reads on a call's timeline: a
 * provider's error message, a tool error, or what the model wrote. Unlike a
 * whole-value scrub it replaces only the credential, so the rest of the
 * message stays readable. The assistant engine applies it with the secrets it
 * knows (the connection's key), the platform again without any.
 */
const HIDDEN = "[REDACTED]";

/** Shorter values are not replaced literally: they would blank ordinary words. */
const MIN_SECRET_CHARS = 4;

const PATTERNS: ReadonlyArray<[RegExp, string]> = [
  // `Authorization: Basic abc`, `"x-api-key": "abc"`, `api_key=abc`, `password: abc`.
  [
    /\b(authorization|proxy-authorization|x-api-key|api[-_ ]?key|access[-_]?token|refresh[-_]?token|client[-_]?secret|password|passwd|secret|token)(["']?\s*[:=]\s*["']?)(?:(?:bearer|basic)\s+)?[^\s"',;&}]+/gi,
    `$1$2${HIDDEN}`,
  ],
  [/\b(bearer|basic)\s+[\w.~+/-]{8,}=*/gi, `$1 ${HIDDEN}`],
  // Keys of the common providers, also when a server echoes them half masked.
  [/\b(?:sk|rk|pk)-[\w*-]{6,}/g, HIDDEN],
  // A JSON web token.
  [/\beyJ[\w-]{6,}\.[\w-]{6,}\.[\w-]+/g, HIDDEN],
  // A URL with credentials in it.
  [/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@"']+@/gi, `$1${HIDDEN}@`],
  // A credential passed in a query string.
  [/([?&](?:key|token|sig|signature|auth)=)[^\s&"']+/gi, `$1${HIDDEN}`],
];

export function redactCredentials({
  text,
  secrets = [],
}: {
  text: string;
  /** Exact values to remove wherever they appear. */
  secrets?: ReadonlyArray<string | undefined>;
}): string {
  let out = text;
  for (const secret of secrets) {
    if (secret && secret.length >= MIN_SECRET_CHARS)
      out = out.replaceAll(secret, HIDDEN);
  }
  for (const [pattern, replacement] of PATTERNS) {
    out = out.replaceAll(pattern, replacement);
  }
  return out;
}
