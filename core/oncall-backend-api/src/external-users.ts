import type { ExternalUserRef } from "./external-user-ref";

/** How an external person was matched to a Checkstack user. */
export type ExternalUserMatchSource = "manual" | "email";

export interface ExternalUserMatch {
  userId: string;
  source: ExternalUserMatchSource;
}

/** The comparison form of an email: trimmed and lower-cased. */
export function normalizeEmail({ email }: { email: string }): string {
  return email.trim().toLowerCase();
}

/**
 * Index Checkstack users by their VERIFIED email, the one rule identity
 * linking uses: an unverified or placeholder address never matches. An address
 * that two users share is ambiguous and matches nobody (a wrong guess would
 * page the wrong person).
 */
export function buildVerifiedEmailIndex({
  users,
}: {
  users: ReadonlyArray<{
    id: string;
    email: string;
    emailVerified: boolean;
    emailIsPlaceholder: boolean;
  }>;
}): Map<string, string> {
  const index = new Map<string, string>();
  const ambiguous = new Set<string>();
  for (const user of users) {
    if (!user.emailVerified || user.emailIsPlaceholder) continue;
    const key = normalizeEmail({ email: user.email });
    if (index.has(key) && index.get(key) !== user.id) ambiguous.add(key);
    index.set(key, user.id);
  }
  for (const key of ambiguous) index.delete(key);
  return index;
}

/**
 * Map external people to Checkstack users: a manual mapping (an admin's
 * decision) wins, else the verified-email match. People with neither are
 * absent from the result. A person the provider already tied to a Checkstack
 * user (`checkstackUserId`) keeps that.
 */
export function matchExternalUsers({
  refs,
  verifiedEmails,
  manual,
}: {
  refs: ReadonlyArray<ExternalUserRef>;
  verifiedEmails: ReadonlyMap<string, string>;
  /** External id to Checkstack user id, the admin's manual mappings. */
  manual: ReadonlyMap<string, string>;
}): Map<string, ExternalUserMatch> {
  const out = new Map<string, ExternalUserMatch>();
  for (const ref of refs) {
    if (ref.checkstackUserId) {
      out.set(ref.externalId, {
        userId: ref.checkstackUserId,
        source: "manual",
      });
      continue;
    }
    const mapped = manual.get(ref.externalId);
    if (mapped) {
      out.set(ref.externalId, { userId: mapped, source: "manual" });
      continue;
    }
    if (ref.email) {
      const byEmail = verifiedEmails.get(normalizeEmail({ email: ref.email }));
      if (byEmail)
        out.set(ref.externalId, { userId: byEmail, source: "email" });
    }
  }
  return out;
}
