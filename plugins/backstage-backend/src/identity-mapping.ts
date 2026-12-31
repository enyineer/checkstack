import { countLabel, unknownName } from "@checkstack/common";
import {
  planDirectoryMatches,
  type BackstageIdentityMatchMethod,
  type CheckstackAccount,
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

/** Reads the names behind account ids (an account that is gone is left out). */
export interface AccountNamesPort {
  accountNames(userIds: readonly string[]): Promise<ReadonlyMap<string, string>>;
}

/** The Checkstack side: users with their account id on a sign-in provider. */
export interface IdentityMappingAuthPort {
  listAccountKeys(providerId: string): Promise<Array<CheckstackAccount & { key: string }>>;
}

/** The preview's readable counts line. */
export function identityMappingSummary(counts: {
  matched: number;
  noAccount: number;
  ambiguous: number;
}): string {
  return `${counts.matched} matched, ${counts.noAccount} without an account, ${countLabel({ count: counts.ambiguous, singular: "key" })} shared by several people`;
}

/**
 * Match the two sides by their normalized directory keys and return the
 * matched / ambiguous / unmatched result with the counts an admin reads
 * ("412 matched, 37 without an account, 2 keys shared by several people"). Reads only.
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
  const accounts = new Map(
    checkstack.map(({ userId, name, email }) => [
      userId,
      { userId, name, ...(email === undefined ? {} : { email }) },
    ]),
  );
  // Every id of the plan comes from this list.
  const accountOf = (userId: string): CheckstackAccount =>
    accounts.get(userId) ?? { userId, name: unknownName({ thing: "user" }) };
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
    matched: plan.matched.map((match) => ({ ...match, account: accountOf(match.userId) })),
    ambiguous: plan.ambiguous.map(({ userIds, ...entry }) => ({
      ...entry,
      accounts: userIds.map((userId) => accountOf(userId)),
    })),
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
