import { z } from "zod";

import { backstageEntityRefSchema } from "./entity-ref";

/**
 * Identity linking (plan v2, decision 10).
 *
 * The "Connect Checkstack" OAuth login is the proof: it records a PROVEN link
 * (the same personal identity store a notification channel uses). A same-IdP
 * subject match or a directory-key match is NOT proven: it creates an
 * admin-confirmed `vouched` link, labelled "linked by admin mapping", and an
 * ambiguous key never links. Every decision is written to an identity audit
 * log. The pure matcher below is the dry run an admin confirms in bulk.
 */

/** How a Backstage user was linked to a Checkstack account. */
export const BACKSTAGE_IDENTITY_LINK_METHODS = ["oauth", "same-idp", "directory"] as const;
export const backstageIdentityLinkMethodSchema = z.enum(BACKSTAGE_IDENTITY_LINK_METHODS);
export type BackstageIdentityLinkMethod = z.infer<typeof backstageIdentityLinkMethodSchema>;

/**
 * How the admin's bulk dry run matches users (plan v2, decision 10):
 * - `directory`: by a stable directory key the admin picks on each side (LDAP
 *   DN, uid, objectGUID), the "Directory key" method;
 * - `same-idp`: by the shared sign-in provider's subject, the "Same SSO"
 *   method. Both sides sign in through the same provider, so the provider's
 *   user id is the key.
 * Either way the match is a vouched (admin-mapped) link, never proof by the
 * person; only the OAuth "Connect" flow is proof.
 */
export const BACKSTAGE_IDENTITY_MATCH_METHODS = ["directory", "same-idp"] as const;
export const backstageIdentityMatchMethodSchema = z.enum(BACKSTAGE_IDENTITY_MATCH_METHODS);
export type BackstageIdentityMatchMethod = z.infer<typeof backstageIdentityMatchMethodSchema>;

/**
 * Known Backstage User entity annotation keys that carry a sign-in subject for
 * the "Same SSO" method. An admin picks one (or `metadata.name`); a user
 * without the key is skipped. Kept as a picker list so an admin does not type a
 * free-text key.
 */
export const BACKSTAGE_SAME_IDP_SUBJECT_KEYS = [
  "backstage.io/oidc-sub",
  "backstage.io/saml-subject",
  "backstage.io/user-id",
  "metadata.name",
] as const;

/**
 * Known Backstage User entity annotation keys for the "Directory key" method
 * (LDAP and other directory providers). The picker offers these plus
 * `metadata.name`.
 */
export const BACKSTAGE_DIRECTORY_KEY_OPTIONS = [
  "backstage.io/ldap-dn",
  "backstage.io/ldap-uid",
  "backstage.io/objectGUID",
  "backstage.io/oidc-sub",
  "backstage.io/saml-subject",
  "metadata.name",
] as const;

/**
 * The default Backstage user key for a match method: the subject key for
 * "Same SSO", the LDAP DN for a directory key.
 */
export function defaultBackstageKeyForMethod({
  method,
}: {
  method: BackstageIdentityMatchMethod;
}): string {
  return method === "same-idp" ? "backstage.io/oidc-sub" : "backstage.io/ldap-dn";
}

/** The label the UI and docs use for a vouched (admin-mapped) link. */
export const BACKSTAGE_VOUCHED_LABEL = "linked by admin mapping";

/**
 * The qualified id of the Backstage notification channel's personal identity
 * strategy (`<pluginId>.<strategyId>`), where a Backstage user ref
 * (`user:<ns>/<name>`) is a person's address. A proven link lives here as an
 * active `login` row; a vouched link as an active `vouched` row. Pinned by a
 * test so a rename cannot silently disconnect the identity wiring.
 */
export const BACKSTAGE_CHANNEL_STRATEGY_ID = "notification-backstage.backstage";

/** Whether a link method is proof by the person (only the OAuth connect is). */
export function isProvenIdentityLink({
  method,
}: {
  method: BackstageIdentityLinkMethod;
}): boolean {
  return method === "oauth";
}

/** The words a person reads for a link method. */
export function identityLinkLabel({
  method,
}: {
  method: BackstageIdentityLinkMethod;
}): string {
  return method === "oauth" ? "connected" : BACKSTAGE_VOUCHED_LABEL;
}

/**
 * Normalize a directory key before matching: trim, lowercase and collapse inner
 * whitespace. A DN keeps its attribute order; only case and spacing are
 * canonicalized, so two spellings of the same DN match and two different DNs do
 * not.
 */
export function normalizeDirectoryKey({ key }: { key: string }): string {
  return key.trim().toLowerCase().replaceAll(/\s+/g, " ");
}

/** Group entries by their normalized directory key. */
function groupByNormalizedKey<T extends { key: string }>(
  entries: readonly T[],
): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const entry of entries) {
    const normalized = normalizeDirectoryKey({ key: entry.key });
    const list = map.get(normalized) ?? [];
    list.push(entry);
    map.set(normalized, list);
  }
  return map;
}

/** One Checkstack account side of a directory match. */
export const checkstackDirectoryEntrySchema = z.object({
  userId: z.string().min(1).max(128),
  key: z.string().min(1).max(2000),
});

/** One Backstage user side of a directory match. */
export const backstageDirectoryEntrySchema = z.object({
  userRef: backstageEntityRefSchema,
  key: z.string().min(1).max(2000),
});

/**
 * A Backstage User entity as the directory mapping reads it: its ref and its
 * directory-key annotation (or its name). The admin picks the key on each side.
 */
export const backstageUserEntitySchema = z.object({
  kind: z.string().min(1).max(64),
  metadata: z.object({
    name: z.string().min(1).max(256),
    namespace: z.string().min(1).max(128).default("default"),
    annotations: z.record(z.string(), z.string()).optional(),
  }),
});
export type BackstageUserEntity = z.infer<typeof backstageUserEntitySchema>;

/** A confirmed 1:1 directory match. */
export const directoryMatchSchema = z.object({
  userRef: backstageEntityRefSchema,
  userId: z.string().min(1).max(128),
  key: z.string().min(1).max(2000),
});
export type DirectoryMatch = z.infer<typeof directoryMatchSchema>;

/** A key that maps to more than one account on either side: never auto-links. */
export const ambiguousDirectoryKeySchema = z.object({
  key: z.string().min(1).max(2000),
  userRefs: z.array(backstageEntityRefSchema),
  userIds: z.array(z.string().min(1).max(128)),
});
export type AmbiguousDirectoryKey = z.infer<typeof ambiguousDirectoryKeySchema>;

/** The directory-key dry run: N matched, M ambiguous, K unmatched. */
export const directoryMatchPlanSchema = z.object({
  matched: z.array(directoryMatchSchema),
  ambiguous: z.array(ambiguousDirectoryKeySchema),
  unmatchedBackstage: z.array(backstageEntityRefSchema),
  unmatchedCheckstack: z.array(z.string().min(1).max(128)),
});
export type DirectoryMatchPlan = z.infer<typeof directoryMatchPlanSchema>;

/**
 * Match two sides by their normalized directory keys. A key present exactly
 * once on each side is a match; a key present more than once on either side is
 * ambiguous and NEVER links; the rest are unmatched. The caller shows the counts
 * ("412 matched, 3 ambiguous") and the admin confirms the matches in bulk.
 */
export function planDirectoryMatches({
  checkstack,
  backstage,
}: {
  checkstack: readonly z.infer<typeof checkstackDirectoryEntrySchema>[];
  backstage: readonly z.infer<typeof backstageDirectoryEntrySchema>[];
}): DirectoryMatchPlan {
  const checkstackByKey = groupByNormalizedKey(checkstack);
  const backstageByKey = groupByNormalizedKey(backstage);

  const matched: DirectoryMatch[] = [];
  const ambiguous: AmbiguousDirectoryKey[] = [];
  const matchedBackstage = new Set<string>();
  const matchedCheckstack = new Set<string>();

  for (const [key, backstageEntries] of backstageByKey) {
    const checkstackEntries = checkstackByKey.get(key) ?? [];
    if (checkstackEntries.length === 0) continue;
    if (backstageEntries.length > 1 || checkstackEntries.length > 1) {
      ambiguous.push({
        key,
        userRefs: backstageEntries.map((entry) => entry.userRef).toSorted(),
        userIds: checkstackEntries.map((entry) => entry.userId).toSorted(),
      });
      continue;
    }
    const backstageEntry = backstageEntries[0];
    const checkstackEntry = checkstackEntries[0];
    if (backstageEntry === undefined || checkstackEntry === undefined) continue;
    matched.push({
      userRef: backstageEntry.userRef,
      userId: checkstackEntry.userId,
      key,
    });
    matchedBackstage.add(backstageEntry.userRef);
    matchedCheckstack.add(checkstackEntry.userId);
  }

  const unmatchedBackstage = backstage
    .map((entry) => entry.userRef)
    .filter((ref) => !matchedBackstage.has(ref))
    .toSorted();
  const unmatchedCheckstack = checkstack
    .map((entry) => entry.userId)
    .filter((id) => !matchedCheckstack.has(id))
    .toSorted();

  return {
    matched: matched.toSorted((a, b) => a.userRef.localeCompare(b.userRef)),
    ambiguous: ambiguous.toSorted((a, b) => a.key.localeCompare(b.key)),
    unmatchedBackstage,
    unmatchedCheckstack,
  };
}

/** The directory-key dry run's counts, as the admin reads them. */
export const identityMappingCountsSchema = z.object({
  /** Keys present exactly once on each side: these link. */
  matched: z.number().int(),
  /** Keys present more than once on either side: never linked. */
  ambiguous: z.number().int(),
  /** Backstage users with no Checkstack account on the key. */
  noAccount: z.number().int(),
});
export type IdentityMappingCounts = z.infer<typeof identityMappingCountsSchema>;

/** The admin's directory-key mapping dry run. */
export const identityMappingPreviewSchema = z.object({
  /** Which method produced the matches ("directory" or "same-idp"). */
  method: backstageIdentityMatchMethodSchema,
  counts: identityMappingCountsSchema,
  matched: z.array(directoryMatchSchema),
  ambiguous: z.array(ambiguousDirectoryKeySchema),
  unmatchedBackstage: z.array(backstageEntityRefSchema),
  /** A line people read, e.g. "412 matched, 37 with no account, 2 ambiguous". */
  summary: z.string().min(1).max(500),
});
export type IdentityMappingPreview = z.infer<typeof identityMappingPreviewSchema>;

/** The result of confirming a set of directory-key matches. */
export const identityMappingConfirmResultSchema = z.object({
  /** Links stored (a vouched personal identity + an audit entry). */
  confirmed: z.number().int(),
  /** Matches skipped because the address already belonged to someone else. */
  skipped: z.number().int(),
});
export type IdentityMappingConfirmResult = z.infer<typeof identityMappingConfirmResultSchema>;

/** One identity audit-log entry. */
export const backstageIdentityAuditEntrySchema = z.object({
  at: z.iso.datetime(),
  /** The actor: a person id, or `service:backstage` for an OAuth connect. */
  actor: z.string().min(1).max(256),
  action: z.enum(["oauth-connect", "same-idp-vouch", "directory-confirm", "disconnect"]),
  method: backstageIdentityLinkMethodSchema.optional(),
  userRef: backstageEntityRefSchema.optional(),
  userId: z.string().min(1).max(128).optional(),
  detail: z.string().max(2000).optional(),
});
export type BackstageIdentityAuditEntry = z.infer<typeof backstageIdentityAuditEntrySchema>;
