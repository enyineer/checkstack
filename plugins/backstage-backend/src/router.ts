import {
  createUserScopedRpcClient,
  forwardableAuthHeadersFrom,
  implementContract,
  readScopeOf,
} from "@checkstack/backend-api";
import {
  backstageContract,
  type LinkReview,
} from "@checkstack/backstage-common";
import { CatalogApi } from "@checkstack/catalog-common";

import { canonicalEntityRef, suggestFor, toClaim } from "./service";
import type { BackstageLinkStore } from "./store";

const os = implementContract(backstageContract);

export interface BackstageRouterDeps {
  store: BackstageLinkStore;
  /** Loopback base URL for the user-scoped RPC client. */
  internalUrl: string;
}

function ignoredByOf(user: { type: string; id?: string; pluginId?: string } | undefined): string {
  if (!user) return "unknown";
  return user.type === "service" ? `service:${user.pluginId ?? "unknown"}` : (user.id ?? "unknown");
}

export function createBackstageRouter({ store, internalUrl }: BackstageRouterDeps) {
  const reportEntityLink = os.reportEntityLink.handler(async ({ input }) => {
    await store.upsert({
      entityRef: canonicalEntityRef({ entityRef: input.entityRef }),
      systemId: input.systemId,
      location: input.location,
    });
    return { stored: true };
  });

  const listLinkReview = os.listLinkReview.handler(async ({ context }) => {
    readScopeOf({ context });
    const userClient = createUserScopedRpcClient({
      internalUrl,
      forwardHeaders: forwardableAuthHeadersFrom(context.requestHeaders),
    });
    const { systems } = await userClient.forPlugin(CatalogApi).listSystems();
    const readable = new Map(systems.map((system) => [system.id, system.name]));
    const stored = await store.listAll();
    const visible = stored.filter((row) => readable.has(row.systemId));

    const claims = visible
      .filter((row) => !row.ignored)
      .map((row) => toClaim({ row, systemName: readable.get(row.systemId) ?? row.systemId }));
    const ignored = visible
      .filter((row) => row.ignored)
      .map((row) => toClaim({ row, systemName: readable.get(row.systemId) ?? row.systemId }));

    const entityRefs = [...new Set(visible.map((row) => row.entityRef))];
    const linkedByEntity = new Map<string, Set<string>>();
    for (const row of visible) {
      const set = linkedByEntity.get(row.entityRef) ?? new Set<string>();
      set.add(row.systemId);
      linkedByEntity.set(row.entityRef, set);
    }
    const systemRefs = systems.map((system) => ({ id: system.id, name: system.name }));
    const suggestions = entityRefs.flatMap((entityRef) =>
      suggestFor({
        entityRef,
        systems: systemRefs,
        linkedSystemIds: linkedByEntity.get(entityRef) ?? new Set<string>(),
      }),
    );

    const review: LinkReview = {
      claims: claims.slice(0, 100),
      suggestions: suggestions.slice(0, 100),
      ignored: ignored.slice(0, 100),
    };
    return review;
  });

  const rejectEntityLink = os.rejectEntityLink.handler(async ({ input, context }) => {
    const entityRef = canonicalEntityRef({ entityRef: input.entityRef });
    await store.setIgnored({
      entityRef,
      systemId: input.systemId,
      ignoredBy: ignoredByOf(context.user),
      ...(input.reason === undefined ? {} : { reason: input.reason }),
    });
    return { ignored: true };
  });

  const restoreEntityLink = os.restoreEntityLink.handler(async ({ input }) => {
    await store.clearIgnored({
      entityRef: canonicalEntityRef({ entityRef: input.entityRef }),
      systemId: input.systemId,
    });
    return { restored: true };
  });

  const acceptSuggestedLink = os.acceptSuggestedLink.handler(async ({ input }) => {
    const entityRef = canonicalEntityRef({ entityRef: input.entityRef });
    await store.upsert({ entityRef, systemId: input.systemId, location: input.location });
    const row = await store.get({ entityRef, systemId: input.systemId });
    if (!row) throw new Error("The link was not stored.");
    return toClaim({ row, systemName: row.systemId });
  });

  const getLinkReviewEntry = os.getLinkReviewEntry.handler(async ({ input }) => {
    const row = await store.get({
      entityRef: canonicalEntityRef({ entityRef: input.entityRef }),
      systemId: input.systemId,
    });
    return row ? toClaim({ row, systemName: row.systemId }) : null;
  });

  return {
    reportEntityLink,
    listLinkReview,
    rejectEntityLink,
    restoreEntityLink,
    acceptSuggestedLink,
    getLinkReviewEntry,
  };
}
