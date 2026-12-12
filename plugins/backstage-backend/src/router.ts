import {
  createUserScopedRpcClient,
  forwardableAuthHeadersFrom,
  implementContract,
  readScopeOf,
} from "@checkstack/backend-api";
import {
  backstageContract,
  type BackstageImportPlan,
  type LinkReview,
  type TeamSyncOptions,
} from "@checkstack/backstage-common";
import { CatalogApi } from "@checkstack/catalog-common";

import { canonicalEntityRef, suggestFor, toClaim } from "./service";
import type { BackstageLinkStore } from "./store";
import {
  applyTeamSync as applyTeamSyncService,
  previewTeamSync as previewTeamSyncService,
  type TeamSyncAuthPort,
  type TeamSyncCatalogPort,
} from "./team-sync";
import type { BackstageTeamSyncStore } from "./team-sync-store";
import {
  previewIdentityMapping as previewIdentityMappingService,
  type IdentityMappingAuthPort,
  type IdentityMappingCatalogPort,
} from "./identity-mapping";

const os = implementContract(backstageContract);

/** The team-sync wiring the router calls. */
export interface BackstageTeamSyncServices {
  store: BackstageTeamSyncStore;
  auth: TeamSyncAuthPort;
  catalog: TeamSyncCatalogPort;
  /** The Backstage import providers (id + catalog URL). */
  listProviders(): Promise<Array<{ id: string; target: string }>>;
  /** Preview a provider's import (dry run). */
  previewImport(providerId: string): Promise<{
    ok: boolean;
    plan: BackstageImportPlan | null;
    error: string | null;
  }>;
  /** The sync options of a provider (from its config). */
  optionsFor(providerId: string): Promise<TeamSyncOptions>;
}

/** The identity-mapping wiring the router calls. */
export interface BackstageIdentityServices {
  catalog: IdentityMappingCatalogPort;
  auth: IdentityMappingAuthPort;
  /** Vouch one Backstage user for a Checkstack user (the personal-identity store). */
  vouch(args: {
    userId: string;
    userRef: string;
    matchedBy: string;
  }): Promise<{ ok: boolean; reason: string | null }>;
  /** Write one identity audit entry. */
  recordAudit(args: {
    actorId: string;
    userId: string;
    userRef: string;
    detail: string;
  }): Promise<void>;
}

export interface BackstageRouterDeps {
  store: BackstageLinkStore;
  /** Loopback base URL for the user-scoped RPC client. */
  internalUrl: string;
  teamSync: BackstageTeamSyncServices;
  identity: BackstageIdentityServices;
}

function ignoredByOf(user: { type: string; id?: string; pluginId?: string } | undefined): string {
  if (!user) return "unknown";
  return user.type === "service" ? `service:${user.pluginId ?? "unknown"}` : (user.id ?? "unknown");
}

export function createBackstageRouter({
  store,
  internalUrl,
  teamSync,
  identity,
}: BackstageRouterDeps) {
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

  // ─── Team sync (plan v2, decision 3) ─────────────────────────────────

  const listImportProviders = os.listImportProviders.handler(async () =>
    teamSync.listProviders(),
  );

  const previewImport = os.previewImport.handler(async ({ input }) =>
    teamSync.previewImport(input.providerId),
  );

  const previewTeamSync = os.previewTeamSync.handler(async ({ input }) =>
    previewTeamSyncService({
      store: teamSync.store,
      auth: teamSync.auth,
      catalog: teamSync.catalog,
      providerId: input.providerId,
      options: await teamSync.optionsFor(input.providerId),
    }),
  );

  const applyTeamSync = os.applyTeamSync.handler(async ({ input }) => {
    const plan = await previewTeamSyncService({
      store: teamSync.store,
      auth: teamSync.auth,
      catalog: teamSync.catalog,
      providerId: input.providerId,
      options: await teamSync.optionsFor(input.providerId),
    });
    return applyTeamSyncService({
      plan,
      store: teamSync.store,
      auth: teamSync.auth,
      providerId: input.providerId,
    });
  });

  // ─── Identity mapping (plan v2, decision 10) ─────────────────────────

  const previewIdentityMapping = os.previewIdentityMapping.handler(async ({ input }) =>
    previewIdentityMappingService({
      catalog: identity.catalog,
      auth: identity.auth,
      providerId: input.providerId,
      backstageKey: input.backstageKey,
      checkstackProvider: input.checkstackProvider,
    }),
  );

  const confirmIdentityMapping = os.confirmIdentityMapping.handler(
    async ({ input, context }) => {
      const actorId =
        context.user?.type === "service"
          ? `service:${context.user.pluginId ?? "unknown"}`
          : (context.user?.id ?? "unknown");
      let confirmed = 0;
      let skipped = 0;
      for (const match of input.matches) {
        const result = await identity.vouch({
          userId: match.userId,
          userRef: match.userRef,
          matchedBy: `backstage-directory:${match.key}`.slice(0, 500),
        });
        if (!result.ok) {
          skipped += 1;
          continue;
        }
        await identity.recordAudit({
          actorId,
          userId: match.userId,
          userRef: match.userRef,
          detail: `Vouched the Backstage user ${match.userRef} for this account by a directory key (provider ${input.providerId}).`,
        });
        confirmed += 1;
      }
      return { confirmed, skipped };
    },
  );

  return {
    reportEntityLink,
    listLinkReview,
    rejectEntityLink,
    restoreEntityLink,
    acceptSuggestedLink,
    getLinkReviewEntry,
    listImportProviders,
    previewImport,
    previewTeamSync,
    applyTeamSync,
    previewIdentityMapping,
    confirmIdentityMapping,
  };
}
