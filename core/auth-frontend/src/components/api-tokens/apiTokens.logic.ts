import type { StatusOrNeutral } from "@checkstack/common";
import {
  DEFAULT_PERSONAL_ACCESS_TOKEN_DAYS,
  MAX_PERSONAL_ACCESS_TOKEN_DAYS,
  type PersonalAccessToken,
} from "@checkstack/auth-common";

const DAY_MS = 24 * 60 * 60 * 1000;
/** A token this close to its expiry is flagged "expires soon". */
export const EXPIRES_SOON_DAYS = 7;

/** PURE: the status chip of a token at `now`. */
export function tokenStatusDisplay({
  token,
  now,
}: {
  token: Pick<PersonalAccessToken, "status" | "expiresAt">;
  now: Date;
}): { status: StatusOrNeutral; label: string } {
  if (token.status === "revoked") return { status: "neutral", label: "Revoked" };
  if (token.status === "expired") return { status: "down", label: "Expired" };
  const remainingDays = (token.expiresAt.getTime() - now.getTime()) / DAY_MS;
  if (remainingDays <= EXPIRES_SOON_DAYS) {
    return { status: "degraded", label: "Expires soon" };
  }
  return { status: "up", label: "Active" };
}

/** PURE: active tokens first, then by newest. */
export function sortTokens(
  tokens: readonly PersonalAccessToken[],
): PersonalAccessToken[] {
  const rank = { active: 0, expired: 1, revoked: 2 } as const;
  return tokens.toSorted(
    (a, b) =>
      rank[a.status] - rank[b.status] ||
      b.createdAt.getTime() - a.createdAt.getTime(),
  );
}

/** The expiry choices offered when creating a token (days). */
export const EXPIRY_CHOICES: readonly number[] = [
  7,
  30,
  DEFAULT_PERSONAL_ACCESS_TOKEN_DAYS,
  180,
  MAX_PERSONAL_ACCESS_TOKEN_DAYS,
];

/** PURE: validate the create form; returns an error message or undefined. */
export function validateTokenName(name: string): string | undefined {
  const trimmed = name.trim();
  if (trimmed === "") return "Give the token a name, e.g. the script that uses it.";
  if (trimmed.length > 100) return "Use at most 100 characters.";
  return undefined;
}
