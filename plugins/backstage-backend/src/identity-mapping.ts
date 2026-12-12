import {
  planDirectoryMatches,
  type BackstageIdentityMatchMethod,
  type DirectoryMatch,
  type IdentityMappingPreview,
} from "@checkstack/backstage-common";

/**
 * The directory-key identity mapping (plan v2, decision 10): match Backstage
 * users to Checkstack accounts by a stable directory key on each side (a
 * Backstage user annotation and a Checkstack sign-in provider's account id).
 * The decision is the pure `planDirectoryMatches`; the ports read the two
 * sides. A key present exactly once on each side matches; one present more than
 * once is ambiguous and NEVER links. The admin confirms the matches in bulk.
 */

/** The Backstage side: users with their directory key. */
export interface IdentityMappingCatalogPort {
  listUserKeys(args: {
    providerId: string;
    key: string;
  }): Promise<Array<{ userRef: string; key: string }>>;
}

/** The Checkstack side: users with their account id on a sign-in provider. */
export interface IdentityMappingAuthPort {
  listAccountKeys(providerId: string): Promise<Array<{ userId: string; key: string }>>;
}

/** The dry run's readable counts line. */
export function identityMappingSummary(counts: {
  matched: number;
  noAccount: number;
  ambiguous: number;
}): string {
  return `${counts.matched} matched, ${counts.noAccount} with no account, ${counts.ambiguous} ambiguous`;
}

/**
 * Match the two sides by their normalized directory keys and return the
 * matched / ambiguous / unmatched result with the counts an admin reads
 * ("412 matched, 37 with no account, 2 ambiguous"). Reads only.
 */
export async function previewIdentityMapping({
  catalog,
  auth,
  providerId,
  method,
  backstageKey,
  checkstackProvider,
}: {
  catalog: IdentityMappingCatalogPort;
  auth: IdentityMappingAuthPort;
  providerId: string;
  method: BackstageIdentityMatchMethod;
  backstageKey: string;
  checkstackProvider: string;
}): Promise<IdentityMappingPreview> {
  const [backstage, checkstack] = await Promise.all([
    catalog.listUserKeys({ providerId, key: backstageKey }),
    auth.listAccountKeys(checkstackProvider),
  ]);
  const plan = planDirectoryMatches({
    checkstack: checkstack.map((entry) => ({ userId: entry.userId, key: entry.key })),
    backstage: backstage.map((entry) => ({ userRef: entry.userRef, key: entry.key })),
  });
  // A user under an ambiguous key is reported as ambiguous, not as "no account".
  const ambiguousRefs = new Set(plan.ambiguous.flatMap((entry) => entry.userRefs));
  const noAccount = plan.unmatchedBackstage.filter((ref) => !ambiguousRefs.has(ref)).length;
  const counts = {
    matched: plan.matched.length,
    noAccount,
    ambiguous: plan.ambiguous.length,
  };
  return {
    method,
    counts,
    matched: plan.matched,
    ambiguous: plan.ambiguous,
    unmatchedBackstage: plan.unmatchedBackstage,
    summary: identityMappingSummary(counts),
  };
}

/**
 * Keep only the client-supplied matches the plan would ALSO call a 1:1 match.
 * Enforces "ambiguous never links" at write time: a match whose (userRef,
 * userId) pair the matcher would call ambiguous is dropped, never vouched.
 */
export function filterMatchesAgainstPlan({
  matches,
  plan,
}: {
  matches: readonly DirectoryMatch[];
  plan: { matched: readonly DirectoryMatch[] };
}): DirectoryMatch[] {
  const allowed = new Set(plan.matched.map((match) => `${match.userRef}\u0000${match.userId}`));
  return matches.filter((match) => allowed.has(`${match.userRef}\u0000${match.userId}`));
}
