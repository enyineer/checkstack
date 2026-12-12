import type { AuthUser } from "@checkstack/backend-api";
import type { WallLinkCreatorView } from "./wall-links";

/** The slice of auth's service client the creator re-check needs. */
export interface CreatorPrincipalReader {
  enrichUserPrincipal(input: { userId: string }): Promise<{
    id: string;
    name: string;
    roles: string[];
    accessRules: string[];
    teamIds: string[];
  } | null>;
}

/** JSON-safe form of a view, so it can live on the shared platform cache. */
type StoredCreatorView =
  | { state: "gone" }
  | {
      state: "known";
      userId: string;
      name: string;
      roles: string[];
      accessRules: string[];
      teamIds: string[];
      readableSystemIds: string[] | null;
    };

/** How long a creator's resolved view is reused (bounds how stale a revoke can be). */
export const CREATOR_VIEW_TTL_MS = 60_000;

export interface CreatorViewCache {
  read(args: {
    userId: string;
    ttlMs: number;
    load: () => Promise<StoredCreatorView>;
  }): Promise<StoredCreatorView>;
}

/**
 * Resolve what a wall link's creator can see RIGHT NOW: their live roles,
 * rules and teams (auth), then the systems they may read (the directory's own
 * engine, the same one the create gate uses). Cached on the SHARED cache for a
 * minute so a kiosk polling every 30 s does not re-resolve it on every read.
 * Throws when the view cannot be determined (the caller fails closed).
 */
export function createCreatorViewResolver({
  authClient,
  readableSystemIds,
  cache,
}: {
  authClient: CreatorPrincipalReader;
  /** The directory's readable-system read for a principal (`null` = cannot tell). */
  readableSystemIds: (args: { principal: AuthUser }) => Promise<Set<string> | null>;
  cache: CreatorViewCache;
}): (args: { userId: string }) => Promise<WallLinkCreatorView> {
  return async ({ userId }) => {
    const stored = await cache.read({
      userId,
      ttlMs: CREATOR_VIEW_TTL_MS,
      load: async (): Promise<StoredCreatorView> => {
        const enriched = await authClient.enrichUserPrincipal({ userId });
        if (!enriched) return { state: "gone" };
        const readable = await readableSystemIds({
          principal: {
            type: "user",
            id: enriched.id,
            name: enriched.name,
            roles: enriched.roles,
            accessRules: enriched.accessRules,
            teamIds: enriched.teamIds,
          },
        });
        return {
          state: "known",
          userId: enriched.id,
          name: enriched.name,
          roles: enriched.roles,
          accessRules: enriched.accessRules,
          teamIds: enriched.teamIds,
          readableSystemIds: readable ? [...readable] : null,
        };
      },
    });
    if (stored.state === "gone") return { state: "gone" };
    return {
      state: "known",
      userId: stored.userId,
      name: stored.name,
      roles: stored.roles,
      accessRules: stored.accessRules,
      teamIds: stored.teamIds,
      readableSystemIds: stored.readableSystemIds
        ? new Set(stored.readableSystemIds)
        : null,
    };
  };
}
