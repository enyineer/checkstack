import type { AuthUser } from "@checkstack/backend-api";
import {
  catalogAccess,
  catalogResourceTypes,
} from "@checkstack/catalog-common";
import {
  filterAccessibleIds,
  type SystemAccessResolver,
} from "@checkstack/triage-backend-api";

/**
 * The page rows a caller may see: pages of systems the caller can read (the
 * global system read rule, or a team grant on the system). A service principal
 * holds every rule. This is the handler-enforced authorization of `listPages`
 * and `getPage`; `page-access.test.ts` pins it per principal kind.
 */
export async function filterReadablePages<T extends { systemId: string }>({
  principal,
  pages,
  resolver,
}: {
  principal: AuthUser;
  pages: readonly T[];
  resolver: SystemAccessResolver;
}): Promise<T[]> {
  if (pages.length === 0) return [];
  const { ids } = await filterAccessibleIds({
    principal,
    accessRule: catalogAccess.system.read,
    resourceType: catalogResourceTypes.system,
    ids: pages.map((p) => p.systemId),
    resolver,
  });
  const allowed = new Set(ids);
  return pages.filter((p) => allowed.has(p.systemId));
}

/**
 * The newest pages a caller may see. The readable systems are decided first and
 * the database filters by them, so the limit counts only rows the caller sees.
 */
export async function listReadablePages<T extends { systemId: string }>({
  principal,
  filter,
  systemId,
  limit,
  store,
  resolver,
}: {
  principal: AuthUser;
  filter: "active" | "history" | "all";
  systemId?: string;
  limit: number;
  store: {
    pageSystemIds(args: {
      filter: "active" | "history" | "all";
      systemIds?: string[];
    }): Promise<string[]>;
    listPages(args: {
      filter: "active" | "history" | "all";
      systemIds?: string[];
      limit: number;
    }): Promise<T[]>;
  };
  resolver: SystemAccessResolver;
}): Promise<T[]> {
  const candidates = await store.pageSystemIds({
    filter,
    systemIds: systemId ? [systemId] : undefined,
  });
  const readable = await filterReadablePages({
    principal,
    pages: candidates.map((id) => ({ systemId: id })),
    resolver,
  });
  return store.listPages({
    filter,
    systemIds: readable.map((entry) => entry.systemId),
    limit,
  });
}

/** What a notified-user acknowledgement decides. */
export type NotifiedAckVerdict = "allowed" | "forbidden";

/**
 * May the caller acknowledge this page because they were paged on it? A person
 * the page was sent to may acknowledge THAT page, whatever rules they hold:
 * paging someone is the decision that they answer for it, and without this a
 * chat button or a key press in a call would fail for an on-call person who
 * lacks the operate rule. It grants nothing else (no resolve, no other page,
 * no read access): `acknowledgePage` keeps its own rule for everyone not
 * paged. Services and applications never acknowledge. Pure; pinned per
 * principal kind by `notified-ack.test.ts`.
 */
export function canAcknowledgeNotified({
  principalType,
  notifiedToCaller,
}: {
  principalType: string | undefined;
  notifiedToCaller: boolean;
}): NotifiedAckVerdict {
  return principalType === "user" && notifiedToCaller ? "allowed" : "forbidden";
}
