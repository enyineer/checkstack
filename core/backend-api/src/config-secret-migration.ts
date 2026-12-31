import { decrypt, isEncrypted } from "./encryption";

/**
 * For a config migration that turns a `secret()` field into a plain one (so an
 * admin can read it back, for example an SMTP username). A stored config
 * migrates BEFORE its secret fields are decrypted, so the old field still
 * holds ciphertext; this returns the plaintext in its place and leaves
 * everything else untouched. Idempotent: a value that is not ciphertext (an
 * empty field, one already migrated) is returned as it is, so a retried
 * migration cannot corrupt it.
 *
 * FAIL CLOSED: a value that cannot be decrypted (a lost key) throws instead of
 * storing ciphertext as if it were the plain value.
 */
export function withDecryptedField<T extends object, K extends string>({
  data,
  key,
}: {
  data: T;
  key: K;
}): T {
  const record = { ...data } as Record<string, unknown>;
  const value = record[key];
  if (typeof value === "string" && isEncrypted(value)) {
    record[key] = decrypt(value);
  }
  return record as T;
}
