import { createHash } from "node:crypto";
import { z } from "@checkstack/backend-api";

/**
 * A parsed, normalized SSH host-key fingerprint pin.
 *
 * - `sha256`: the base64 digest as printed by `ssh-keygen -lf` (`SHA256:...`),
 *   without trailing `=` padding.
 * - `md5`: the lowercase hex digest without colons (legacy `ssh-keygen -E md5`
 *   form, `MD5:aa:bb:...` or bare `aa:bb:...`).
 */
export type HostKeyFingerprint =
  | { algorithm: "sha256"; value: string }
  | { algorithm: "md5"; value: string };

const sha256Schema = z
  .string()
  .regex(/^SHA256:[A-Za-z0-9+/]{43}=?$/i, "invalid SHA256 fingerprint");
const md5Schema = z
  .string()
  .regex(
    /^(?:MD5:)?(?:[0-9a-f]{2}:){15}[0-9a-f]{2}$|^(?:MD5:)?[0-9a-f]{32}$/i,
    "invalid MD5 fingerprint",
  );

/**
 * Parse a user-supplied host-key fingerprint. Returns `undefined` for an
 * unset / blank value (= no pinning, the historical behavior) and throws a
 * clear config error for a malformed one, so a typo can never silently
 * disable verification.
 */
export function parseHostKeyFingerprint({
  fingerprint,
}: {
  fingerprint: string | undefined;
}): HostKeyFingerprint | undefined {
  const trimmed = fingerprint?.trim();
  if (!trimmed) return undefined;

  if (/^SHA256:/i.test(trimmed)) {
    if (!sha256Schema.safeParse(trimmed).success) {
      throw new Error(
        `Invalid SSH host key fingerprint "${trimmed}": expected "SHA256:<base64>" as printed by "ssh-keygen -lf".`,
      );
    }
    return {
      algorithm: "sha256",
      value: trimTrailing({ value: trimmed.slice("SHA256:".length), char: "=" }),
    };
  }

  if (!md5Schema.safeParse(trimmed).success) {
    throw new Error(
      `Invalid SSH host key fingerprint "${trimmed}": expected "SHA256:<base64>" or an MD5 hex fingerprint ("MD5:aa:bb:...").`,
    );
  }
  return {
    algorithm: "md5",
    value: trimmed
      .replace(/^MD5:/i, "")
      .replaceAll(":", "")
      .toLowerCase(),
  };
}

/** Render a raw host key in the same notation as the given pin. */
export function formatHostKeyFingerprint({
  key,
  algorithm,
}: {
  key: Buffer;
  algorithm: HostKeyFingerprint["algorithm"];
}): string {
  if (algorithm === "sha256") {
    const digest = trimTrailing({
      value: createHash("sha256").update(key).digest("base64"),
      char: "=",
    });
    return `SHA256:${digest}`;
  }
  const hex = createHash("md5").update(key).digest("hex");
  return `MD5:${hex.match(/../g)?.join(":") ?? hex}`;
}

/** Whether the server's raw host key matches the pinned fingerprint. */
export function hostKeyMatches({
  key,
  fingerprint,
}: {
  key: Buffer;
  fingerprint: HostKeyFingerprint;
}): boolean {
  if (fingerprint.algorithm === "sha256") {
    const actual = trimTrailing({
      value: createHash("sha256").update(key).digest("base64"),
      char: "=",
    });
    return actual === fingerprint.value;
  }
  return createHash("md5").update(key).digest("hex") === fingerprint.value;
}

/** Remove trailing `char`s in linear time (no backtracking regex on input). */
function trimTrailing({ value, char }: { value: string; char: string }): string {
  let end = value.length;
  while (end > 0 && value[end - 1] === char) end--;
  return value.slice(0, end);
}
