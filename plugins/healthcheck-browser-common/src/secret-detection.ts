import { containsSecretReference } from "./steps";

/**
 * Heuristics that decide whether a typed value belongs in a secret instead of
 * the check config. Used by the Recorder importer and by editor validation.
 * Pure, and deliberately conservative about plain words: only password-like
 * fields and token-like values are flagged.
 */

export type SensitiveReason = "password-field" | "token-like-value";

const PASSWORD_FIELD_HINT =
  /pass(word|wort|phrase|wd)?\b|\bpwd\b|passcode|\bsecret\b|\bpin\b|\btoken\b|api[-_ ]?key|credential|kennwort|contrase/i;

const TOKEN_PREFIX =
  /^(sk-|sk_|pk_|rk_|ghp_|gho_|ghs_|github_pat_|glpat-|xox[abprs]-|AKIA[0-9A-Z]{8,}|AIza[0-9A-Za-z_-]{20,}|eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.)/;

function shannonEntropy({ value }: { value: string }): number {
  const counts = new Map<string, number>();
  for (const ch of value) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  let entropy = 0;
  for (const count of counts.values()) {
    const p = count / value.length;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

/** Whether a typed value looks like an API key, JWT, hash or other credential. */
export function looksLikeToken({ value }: { value: string }): boolean {
  if (containsSecretReference({ value })) return false;
  if (/^Bearer\s+\S{16,}$/i.test(value)) return true;
  if (value.length < 20 || /\s/.test(value)) return false;
  if (value.includes("@") || /^[a-z]+:\/\//i.test(value)) return false;
  if (TOKEN_PREFIX.test(value)) return true;
  if (/^[0-9a-f]{32,}$/i.test(value)) return true;
  const hasLetter = /[A-Za-z]/.test(value);
  const hasDigit = /[0-9]/.test(value);
  return hasLetter && hasDigit && shannonEntropy({ value }) >= 3.5;
}

/** Whether any of these hints (accessible name, label, selector text) names a password-like field. */
export function looksLikePasswordField({
  hints,
}: {
  hints: readonly (string | undefined)[];
}): boolean {
  return hints.some(
    (hint) =>
      hint !== undefined &&
      (PASSWORD_FIELD_HINT.test(hint) || /type=["']?password/i.test(hint)),
  );
}

/**
 * Decides whether a `fill` must be bound to a secret. Returns the reason, or
 * `undefined` when the literal value is fine. A value that already references a
 * secret is never flagged.
 */
export function detectSensitiveFill({
  value,
  hints,
}: {
  value: string;
  hints: readonly (string | undefined)[];
}): SensitiveReason | undefined {
  if (containsSecretReference({ value })) return undefined;
  if (looksLikePasswordField({ hints })) return "password-field";
  if (looksLikeToken({ value })) return "token-like-value";
  return undefined;
}
