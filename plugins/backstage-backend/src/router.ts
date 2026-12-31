import { unknownName } from "@checkstack/common";
import {
  createUserScopedRpcClient,
  forwardableAuthHeadersFrom,
  implementContract,
  readScopeOf,
} from "@checkstack/backend-api";
import type { IdentityAuditAction } from "@checkstack/auth-common";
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
  teamSyncAuditDetails,
  type TeamSyncAuthPort,
  type TeamSyncCatalogPort,
  type TeamSyncLockPort,
} from "./team-sync";
import type { BackstageTeamSyncStore } from "./team-sync-store";
import {
  filterMatchesAgainstPlan,
  previewIdentityMapping as previewIdentityMappingService,
  type AccountNamesPort,
  type IdentityMappingAuthPort,
  type IdentityMappingCatalogPort,
} from "./identity-mapping";

const os = implementContract(backstageContract);

/** The team-sync wiring the router calls. */
export interface BackstageTeamSyncServices {
  store: BackstageTeamSyncStore;
  /** Serializes one provider's applies across pods. */
  lock: TeamSyncLockPort;
  auth: TeamSyncAuthPort;
  catalog: TeamSyncCatalogPort;
  /** The Backstage import providers (id + readable name + catalog URL). */
  listProviders(): Promise<Array<{ id: string; name: string; target: string }>>;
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
  auth: IdentityMappingAuthPort & AccountNamesPort;
  /** Vouch one Backstage user for a Checkstack user (the personal-identity store). */
  vouch(args: {
    userId: string;
    userRef: string;
    matchedBy: string;
  }): Promise<{ ok: boolean; reason: string | null }>;
  /** Append one identity audit entry (the existing audit log, no parallel log). */
  recordAuditEvent(args: {
    actorId: string;
    action: IdentityAuditAction;
    targetUserId?: string;
    details: Record<string, unknown>;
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
  /** The system's name as the caller may read it. */
  const systemNameFor = async ({
    context,
    systemId,
  }: {
    context: { requestHeaders?: Headers };
    systemId: string;
  }): Promise<string> => {
    const system = await createUserScopedRpcClient({
      internalUrl,
      forwardHeaders: forwardableAuthHeadersFrom(context.requestHeaders),
    })
      .forPlugin(CatalogApi)
      .getSystem({ systemId })
      .catch(() => null);
    return system?.name ?? unknownName({ thing: "system" });
  };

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
      .map((row) => toClaim({ row, systemName: readable.get(row.systemId) ?? unknownName({ thing: "system" }) }));
    const ignoredRows = visible.filter((row) => row.ignored).slice(0, 100);
    const names = await identity.auth.accountNames(
      ignoredRows.flatMap((row) => (row.ignoredBy ? [row.ignoredBy] : [])),
    );
    const ignored = ignoredRows.map((row) => {
      const name = names.get(row.ignoredBy ?? "");
      return {
        ...toClaim({ row, systemName: readable.get(row.systemId) ?? unknownName({ thing: "system" }) }),
        ...(name === undefined ? {} : { ignoredByName: name }),
      };
    });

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
      ignored,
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

  const acceptSuggestedLink = os.acceptSuggestedLink.handler(async ({ input, context }) => {
    const entityRef = canonicalEntityRef({ entityRef: input.entityRef });
    await store.upsert({ entityRef, systemId: input.systemId, location: input.location });
    const row = await store.get({ entityRef, systemId: input.systemId });
    if (!row) throw new Error("The link was not stored.");
    return toClaim({ row, systemName: await systemNameFor({ context, systemId: row.systemId }) });
  });

  const getLinkReviewEntry = os.getLinkReviewEntry.handler(async ({ input, context }) => {
    const row = await store.get({
      entityRef: canonicalEntityRef({ entityRef: input.entityRef }),
      systemId: input.systemId,
    });
    return row
      ? toClaim({ row, systemName: await systemNameFor({ context, systemId: row.systemId }) })
      : null;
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

  const applyTeamSync = os.applyTeamSync.handler(async ({ input, context }) => {
    const result = await applyTeamSyncService({
      previewId: input.previewId,
      store: teamSync.store,
      auth: teamSync.auth,
      catalog: teamSync.catalog,
      lock: teamSync.lock,
      providerId: input.providerId,
      loadOptions: () => teamSync.optionsFor(input.providerId),
    });
    // Audit every apply with the acting admin (the existing identity audit log,
    // no parallel log): who ran the sync, for which provider and what it did.
    const actorId =
      context.user?.type === "service"
        ? `service:${context.user.pluginId ?? "unknown"}`
        : (context.user?.id ?? "unknown");
    await identity.recordAuditEvent({
      actorId,
      action: "team-sync-applied",
      details: teamSyncAuditDetails({ providerId: input.providerId, result }),
    });
    return result;
  });

  // ─── Identity mapping (plan v2, decision 10) ─────────────────────────

  const previewIdentityMapping = os.previewIdentityMapping.handler(async ({ input }) =>
    previewIdentityMappingService({
      catalog: identity.catalog,
      auth: identity.auth,
      providerId: input.providerId,
      method: input.method,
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
      const matchedByPrefix =
        input.method === "same-idp" ? "backstage-same-idp" : "backstage-directory";

      // Re-validate the client-supplied matches against the plan, so "ambiguous
      // never links" holds at WRITE time and not only in the preview: a key the
      // matcher would call ambiguous (present more than once on either side) is
      // dropped, never vouched.
      const plan = await previewIdentityMappingService({
        catalog: identity.catalog,
        auth: identity.auth,
        providerId: input.providerId,
        method: input.method,
        backstageKey: input.backstageKey,
        checkstackProvider: input.checkstackProvider,
      });
      const matches = filterMatchesAgainstPlan({ matches: input.matches, plan });

      let confirmed = 0;
      let skipped = 0;
      for (const match of matches) {
        const result = await identity.vouch({
          userId: match.userId,
          userRef: match.userRef,
          matchedBy: `${matchedByPrefix}:${match.key}`.slice(0, 500),
        });
        if (!result.ok) {
          skipped += 1;
          continue;
        }
        await identity.recordAuditEvent({
          actorId,
          action: "channel-identity-vouched",
          targetUserId: match.userId,
          details: {
            userRef: match.userRef,
            method: input.method,
            providerId: input.providerId,
            detail:
              input.method === "same-idp"
                ? `Vouched the Backstage user ${match.userRef} for this account by the shared sign-in provider (provider ${input.providerId}).`
                : `Vouched the Backstage user ${match.userRef} for this account by a directory key (provider ${input.providerId}).`,
          },
        });
        confirmed += 1;
      }
      return { confirmed, skipped: skipped + input.matches.length - matches.length };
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
