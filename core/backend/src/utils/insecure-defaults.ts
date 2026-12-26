/**
 * Detection of well-known insecure secret values (the `.env.example`
 * placeholders and trivially weak keys) so a production boot can warn loudly.
 *
 * Detection only: the backend NEVER refuses to start over these, because an
 * existing deployment that (unwisely) runs on a placeholder must keep working
 * after an upgrade. The operator gets a prominent WARNING instead.
 */

/** The `BETTER_AUTH_SECRET` placeholder shipped in `.env.example`. */
export const BETTER_AUTH_SECRET_PLACEHOLDER = "your-random-secret";

/** Minimum `BETTER_AUTH_SECRET` length considered reasonable. */
export const MIN_BETTER_AUTH_SECRET_LENGTH = 32;

/**
 * Whether a string is one character repeated (e.g. the all-zero
 * `.env.example` encryption key). Case-insensitive so `aaaa` and `AAAA`
 * are treated alike for hex keys.
 */
function isSingleRepeatedChar(value: string): boolean {
  if (value.length === 0) return false;
  const lower = value.toLowerCase();
  const first = lower[0];
  for (const ch of lower) {
    if (ch !== first) return false;
  }
  return true;
}

/**
 * Return one human-readable warning per insecure secret found in `env`.
 * An empty array means nothing insecure was detected. Values are never
 * echoed back, only the variable names.
 */
export function detectInsecureDefaults({
  env,
}: {
  env: Record<string, string | undefined>;
}): string[] {
  const warnings: string[] = [];

  const masterKey = env.ENCRYPTION_MASTER_KEY?.trim();
  if (masterKey && isSingleRepeatedChar(masterKey)) {
    warnings.push(
      "ENCRYPTION_MASTER_KEY is a trivially weak value (a single repeated character, e.g. the all-zero .env.example key). " +
        "Every stored secret is encrypted with it. Generate a real key with `openssl rand -hex 32` and keep the old one in ENCRYPTION_MASTER_KEY_PREVIOUS until every secret is encrypted again.",
    );
  }

  const authSecret = env.BETTER_AUTH_SECRET;
  if (authSecret !== undefined && authSecret !== "") {
    if (authSecret === BETTER_AUTH_SECRET_PLACEHOLDER) {
      warnings.push(
        "BETTER_AUTH_SECRET is the .env.example placeholder. Session signing is predictable. " +
          "Set it to a random value of at least 32 characters (e.g. `openssl rand -hex 32`).",
      );
    } else if (authSecret.length < MIN_BETTER_AUTH_SECRET_LENGTH) {
      warnings.push(
        `BETTER_AUTH_SECRET is shorter than ${MIN_BETTER_AUTH_SECRET_LENGTH} characters. ` +
          "Set it to a random value of at least 32 characters (e.g. `openssl rand -hex 32`).",
      );
    }
  }

  return warnings;
}
