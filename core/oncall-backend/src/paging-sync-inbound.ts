import type {
  PagingSyncActorRef,
  PagingSyncInbound,
  PagingSyncInboundResult,
} from "@checkstack/oncall-backend-api";
import type { PageStore } from "./page-store";
import type { PageAnswer } from "./paging-service";
import type { PagingSyncStore } from "./paging-sync-store";
import type { MappingScope } from "./user-mapping";

/** What the inbound callbacks need from the host. */
export interface PagingSyncInboundDeps {
  store: PagingSyncStore;
  pageStore: Pick<
    PageStore,
    "getPage" | "pageIdsNotifiedTo" | "addEvents" | "listEvents"
  >;
  /** The host's page operations; `originProviderId` stops the change echoing back. */
  paging: {
    acknowledge(args: {
      pageId: string;
      userId: string;
      via: "external";
      originProviderId: string;
    }): Promise<PageAnswer>;
    resolve(args: {
      pageId: string;
      originProviderId: string;
    }): Promise<PageAnswer>;
  };
  /** The Checkstack user an external person maps to (manual mapping, verified email), if any. */
  mapActor(args: {
    scope: MappingScope;
    actor: PagingSyncActorRef;
  }): Promise<string | null>;
}

const answerStatus = (
  answer: PageAnswer,
): PagingSyncInboundResult["status"] => {
  switch (answer) {
    case "done": {
      return "applied";
    }
    case "already": {
      return "already-applied";
    }
    case "closed": {
      return "page-closed";
    }
    case "not-found": {
      return "unknown-link";
    }
  }
};

/** Merge the answers of every page linked to one external id (normally one). */
const mergeStatus = (
  statuses: PagingSyncInboundResult["status"][],
): PagingSyncInboundResult["status"] => {
  for (const preferred of [
    "applied",
    "unattributed",
    "already-applied",
    "page-closed",
  ] as const) {
    if (statuses.includes(preferred)) return preferred;
  }
  return "unknown-link";
};

/**
 * The callbacks of ONE provider (bound to its qualified id: it can only touch
 * pages synced through itself). Idempotent: an external system delivers a
 * webhook at least once, and the page transitions are conditional updates, so
 * a repeat answers `already-applied` and changes nothing.
 */
export function createPagingSyncInbound({
  providerId,
  deps,
}: {
  providerId: string;
  deps: PagingSyncInboundDeps;
}): PagingSyncInbound {
  /**
   * Who the acknowledgement is attributed to: the mapped external person, else
   * the first person who was paged at the page's current level (the incident
   * was acknowledged on their behalf), else nobody.
   */
  const attributeTo = async ({
    pageId,
    actor,
    connectionRef,
  }: {
    pageId: string;
    actor: PagingSyncActorRef | null | undefined;
    connectionRef: string;
  }): Promise<string | null> => {
    if (actor && (actor.externalId || actor.email)) {
      const mapped = await deps.mapActor({
        scope: { providerId, connectionRef },
        actor,
      });
      if (mapped) return mapped;
    }
    const page = await deps.pageStore.getPage({ id: pageId });
    if (!page) return null;
    const events = await deps.pageStore.listEvents({ pageId });
    const atLevel = events.find(
      (event) =>
        event.type === "notified" &&
        event.userId !== null &&
        event.level === page.currentLevel &&
        event.cycle === page.cycle,
    );
    return (
      atLevel?.userId ??
      events.find((e) => e.type === "notified")?.userId ??
      null
    );
  };

  return {
    acknowledge: async ({ externalId, actor }) => {
      const links = await deps.store.linksByExternalId({
        providerId,
        externalId,
      });
      const statuses: PagingSyncInboundResult["status"][] = [];
      for (const link of links) {
        // A page that already moved on needs no attribution: a repeated webhook
        // must not leave a note on the timeline each time.
        const current = await deps.pageStore.getPage({ id: link.pageId });
        if (!current) {
          statuses.push("unknown-link");
          continue;
        }
        if (current.status !== "open") {
          statuses.push(
            current.status === "acknowledged"
              ? "already-applied"
              : "page-closed",
          );
          continue;
        }
        const userId = await attributeTo({
          pageId: link.pageId,
          actor,
          connectionRef: link.connectionRef,
        });
        if (!userId) {
          // Still tell the page why nobody answered it.
          await deps.pageStore.addEvents({
            pageId: link.pageId,
            events: [
              {
                type: "note",
                detail: `The external tool acknowledged this on-call alert${actor?.name ? ` (${actor.name})` : ""}, but nobody could be credited with it`,
              },
            ],
          });
          statuses.push("unattributed");
          continue;
        }
        statuses.push(
          answerStatus(
            await deps.paging.acknowledge({
              pageId: link.pageId,
              userId,
              via: "external",
              originProviderId: providerId,
            }),
          ),
        );
      }
      return { status: mergeStatus(statuses) };
    },
    resolve: async ({ externalId }) => {
      const links = await deps.store.linksByExternalId({
        providerId,
        externalId,
      });
      const statuses: PagingSyncInboundResult["status"][] = [];
      for (const link of links) {
        statuses.push(
          answerStatus(
            await deps.paging.resolve({
              pageId: link.pageId,
              originProviderId: providerId,
            }),
          ),
        );
      }
      return { status: mergeStatus(statuses) };
    },
    openLinks: async ({ limit }) => {
      const links = await deps.store.openLinks({ providerId, limit });
      return links.map((link) => ({
        externalId: link.externalId,
        connectionId: link.connectionId,
      }));
    },
  };
}

/**
 * The inbound callbacks of a provider, available the moment the provider
 * registers (its plugin may initialize before on-call's own `init` has built
 * the page services). Calls made before that fail loudly instead of being lost.
 */
export function createLateBoundInbound({
  providerId,
  getDeps,
}: {
  providerId: string;
  getDeps: () => PagingSyncInboundDeps | undefined;
}): PagingSyncInbound {
  const bound = (): PagingSyncInbound => {
    const deps = getDeps();
    if (!deps) {
      throw new Error("On-call is not ready yet; retry the callback shortly.");
    }
    return createPagingSyncInbound({ providerId, deps });
  };
  return {
    acknowledge: async (args) => bound().acknowledge(args),
    resolve: async (args) => bound().resolve(args),
    openLinks: async (args) => bound().openLinks(args),
  };
}
