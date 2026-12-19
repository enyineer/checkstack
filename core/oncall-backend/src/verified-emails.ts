import type { InferClient } from "@checkstack/common";
import { AuthApi } from "@checkstack/auth-common";
import type { CachedScope } from "@checkstack/cache-utils";
import { buildVerifiedEmailIndex } from "@checkstack/oncall-backend-api";

type AuthClient = InferClient<typeof AuthApi>;

const PAGE_SIZE = 1000;
/** A user whose email just became verified is matched within this long. */
export const VERIFIED_EMAILS_TTL_MS = 60_000;

/** Verified email (lower case) to Checkstack user id. */
export type VerifiedEmailIndex = ReadonlyMap<string, string>;

/**
 * The verified-email index, built from the auth plugin's identity facts and
 * kept on the SHARED platform cache (one entry for every pod), so matching
 * external people costs no user-table walk per read. Only a VERIFIED,
 * non-placeholder email ever matches: the same rule identity linking applies.
 */
export function createVerifiedEmailLoader({
  auth,
  cache,
}: {
  auth: AuthClient;
  cache: CachedScope;
}): () => Promise<VerifiedEmailIndex> {
  return async () => {
    const entries = await cache.wrap<Array<[string, string]>>({
      key: "verified-email-index",
      loader: async () => {
        const users: Array<{
          id: string;
          email: string;
          emailVerified: boolean;
          emailIsPlaceholder: boolean;
        }> = [];
        let afterId: string | undefined;
        // Keyset walk over EVERY user (no page cap): a user past the first
        // pages must still match. Only the cursor advancing is required, so
        // a misbehaving server cannot loop forever.
        for (;;) {
          const result = await auth.listUserIdentityFacts({
            limit: PAGE_SIZE,
            ...(afterId === undefined ? {} : { afterId }),
          });
          users.push(...result.users);
          if (!result.nextAfterId || result.nextAfterId === afterId) break;
          afterId = result.nextAfterId;
        }
        return [...buildVerifiedEmailIndex({ users })];
      },
      ttlMs: VERIFIED_EMAILS_TTL_MS,
    });
    return new Map(entries);
  };
}
