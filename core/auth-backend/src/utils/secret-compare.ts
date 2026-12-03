import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Constant-time comparison of a presented secret against the expected one.
 *
 * A plain `!==` short-circuits on the first differing byte, leaking how much of
 * the secret matched through response timing. Both inputs are hashed to a
 * fixed-length digest first so `timingSafeEqual` always compares equal-length
 * buffers (it throws otherwise) and the comparison time does not depend on how
 * long the presented value is.
 */
export function safeSecretEquals({
  presented,
  expected,
}: {
  presented: string | null | undefined;
  expected: string;
}): boolean {
  if (typeof presented !== "string" || presented.length === 0) return false;
  if (expected.length === 0) return false;
  const a = createHash("sha256").update(presented, "utf8").digest();
  const b = createHash("sha256").update(expected, "utf8").digest();
  // Explicit length check in addition to the digest compare: equal digests of
  // unequal-length inputs are impossible in practice, but this keeps the
  // contract obvious to readers.
  return presented.length === expected.length && timingSafeEqual(a, b);
}
