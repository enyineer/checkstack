import {
  coreServices,
  createBackendPlugin,
  type SafeDatabase,
} from "@checkstack/backend-api";
import type { InferClient } from "@checkstack/common";
import { aiGuidanceExtensionPoint } from "@checkstack/ai-backend-api";
import { entityExtensionPoint } from "@checkstack/automation-backend-api";
import { CATALOG_SYSTEM_ENTITY_KIND } from "@checkstack/catalog-backend-api";
import { entityLinkProviderExtensionPoint } from "@checkstack/embed-backend-api";
import { gitopsProviderTypeExtensionPoint, gitopsHooks } from "@checkstack/gitops-backend-api";
import { GitOpsApi } from "@checkstack/gitops-common";
import { AuthApi } from "@checkstack/auth-common";
import { NotificationApi } from "@checkstack/notification-common";
import {
  BACKSTAGE_CHANNEL_STRATEGY_ID,
  backstageImportExtrasSchema,
  backstageImportPlanSchema,
  backstageContract,
  backstageProviderName,
  pluginMetadata,
  type TeamSyncOptions,
} from "@checkstack/backstage-common";

import { buildBackstageGuidance } from "./ai/guidance";
import { createBackstageEntityLinkProvider } from "./entity-link-provider";
import {
  BACKSTAGE_IMPORT_PROVIDER_TYPE_ID,
  createBackstageImportProviderType,
  readBackstageAnnotatedEntities,
  readBackstageGroups,
  readBackstageUserKeys,
} from "./import-provider";
import { createBackstageRouter } from "./router";
import { createSystemDeletedCleanup } from "./system-deleted-cleanup";
import {
  readImportedLinksFromProvenance,
  reportProviderLinks,
  type AnnotationReporterPort,
} from "./reporter";
import * as schema from "./schema";
import { createBackstageLinkStore, type BackstageLinkStore } from "./store";
import {
  applyTeamSync as applyTeamSyncService,
  previewTeamSync as previewTeamSyncService,
  teamSyncAuditDetails,
  type TeamSyncAuthPort,
  type TeamSyncCatalogPort,
} from "./team-sync";
import { createBackstageTeamSyncStore } from "./team-sync-store";
import type {
  IdentityMappingAuthPort,
  IdentityMappingCatalogPort,
} from "./identity-mapping";

type AuthClient = InferClient<typeof AuthApi>;
type NotificationClient = InferClient<typeof NotificationApi>;
type GitOpsClient = InferClient<typeof GitOpsApi>;

/** The `user:<ns>/<name>` ref of a stored personal-identity address, if any. */
function addressEntityRef({ address }: { address: unknown }): string | undefined {
  if (
    typeof address === "object" &&
    address !== null &&
    "entityRef" in address &&
    typeof address.entityRef === "string"
  ) {
    return address.entityRef;
  }
  return undefined;
}

/** The auth calls the team sync needs, over the service RPC client. */
function buildTeamAuth(auth: AuthClient): TeamSyncAuthPort {
  return {
    listTeams: async () => {
      const teams = await auth.getTeams();
      return teams.map((team) => ({ id: team.id, name: team.name }));
    },
    getTeamMembers: async (teamId) => {
      const team = await auth.getTeam({ teamId });
      return (team?.members ?? []).map((member) => member.id);
    },
    createTeam: async ({ name }) => {
      const created = await auth.createTeam({ name });
      return created.id;
    },
    addUserToTeam: async ({ teamId, userId }) => {
      await auth.addUserToTeam({ teamId, userId });
    },
    removeUserFromTeam: async ({ teamId, userId }) => {
      await auth.removeUserFromTeam({ teamId, userId });
    },
  };
}

/** The catalog + identity resolution the team sync needs. */
function buildTeamCatalog({
  gitops,
  notification,
}: {
  gitops: GitOpsClient;
  notification: NotificationClient;
}): TeamSyncCatalogPort {
  return {
    listGroups: async (providerId) => {
      const runtime = await gitops.getProviderRuntimeConfig({ providerId });
      return readBackstageGroups({
        target: runtime.target,
        ...(runtime.authToken === null ? {} : { authToken: runtime.authToken }),
      });
    },
    resolveUserIds: async (refs) => {
      const wanted = new Set(refs);
      const { identities } = await notification.listChannelIdentities({
        strategyId: BACKSTAGE_CHANNEL_STRATEGY_ID,
      });
      const map = new Map<string, string>();
      for (const identity of identities) {
        const entityRef = addressEntityRef({ address: identity.address });
        if (entityRef !== undefined && wanted.has(entityRef)) {
          map.set(entityRef, identity.userId);
        }
      }
      return map;
    },
  };
}

/** The team-sync options of a provider, from its import config. */
async function teamSyncOptionsOf(
  gitops: GitOpsClient,
  providerId: string,
): Promise<TeamSyncOptions> {
  const runtime = await gitops.getProviderRuntimeConfig({ providerId });
  const extras = backstageImportExtrasSchema.parse(runtime.config ?? {});
  return {
    createTeamPerGroup: extras.createTeamPerOwnerGroup,
    ...(extras.fallbackTeamId === undefined
      ? {}
      : { fallbackTeamId: extras.fallbackTeamId }),
    ...(extras.groupTeamMap === undefined
      ? {}
      : { groupTeamMap: extras.groupTeamMap }),
  };
}

/** The Backstage side of the identity mapping: catalog users with a key. */
function buildIdentityCatalog(gitops: GitOpsClient): IdentityMappingCatalogPort {
  return {
    listUserKeys: async ({ providerId, key }) => {
      const runtime = await gitops.getProviderRuntimeConfig({ providerId });
      return readBackstageUserKeys({
        target: runtime.target,
        ...(runtime.authToken === null ? {} : { authToken: runtime.authToken }),
        key,
      });
    },
  };
}

/** The Checkstack side of the identity mapping: account ids per provider. */
export function buildIdentityAuth(auth: AuthClient): IdentityMappingAuthPort {
  return {
    listAccountKeys: async (providerId) => {
      const entries: Array<{ userId: string; key: string }> = [];
      let afterId: string | undefined;
      for (;;) {
        // Never swallow a failure here: `listUserIdentityFacts` answers an
        // UNKNOWN provider with users that simply have no account id (the
        // empty side is the correct dry-run answer), but a refusal of the
        // `backstage` service scope must surface loudly - swallowing it would
        // silently match the Checkstack side against nothing. The scope is
        // pinned by `auth-service-scope.test.ts`.
        const page = await auth.listUserIdentityFacts({
          providerId,
          ...(afterId === undefined ? {} : { afterId }),
          limit: 1000,
        });
        for (const user of page.users) {
          if (user.accountId !== undefined) {
            entries.push({ userId: user.id, key: user.accountId });
          }
        }
        if (!page.nextAfterId) break;
        afterId = page.nextAfterId;
      }
      return entries;
    },
  };
}

/**
 * The annotation-link reporter the schedule and the post-sync hook share. The
 * catalog is read as the import's service account (`getProviderRuntimeConfig`);
 * the annotation links go through the same store path `reportEntityLink` uses,
 * and the import-created systems' links carry the `imported` provenance.
 */
function buildAnnotationReporter({
  gitops,
  store,
}: {
  gitops: GitOpsClient;
  store: BackstageLinkStore;
}): AnnotationReporterPort {
  return {
    readAnnotatedEntities: async (providerId) => {
      const runtime = await gitops.getProviderRuntimeConfig({ providerId });
      return readBackstageAnnotatedEntities({
        target: runtime.target,
        ...(runtime.authToken === null ? {} : { authToken: runtime.authToken }),
      });
    },
    upsertAnnotationLink: (link) => store.upsert(link),
    readImportedLinks: (providerId) =>
      readImportedLinksFromProvenance({
        providerId,
        listProvenance: (input) => gitops.listProvenance(input),
      }),
    upsertImportedLink: (link) => store.upsertImported(link),
  };
}

/**
 * The Backstage glue backend: the component-to-system link store (annotation
 * links + the audited reject list), the review/reject procedures, the team sync
 * (plan v2, decision 3) and the directory-key identity mapping (decision 10),
 * and the entity-link provider the embed platform resolves
 * `resolveEntityLinks` through. It imports the embed PLATFORM (never the
 * reverse) and calls auth / notification / gitops over RPC as a service.
 */
export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      schema,
      clients: {
        auth: AuthApi,
        notification: NotificationApi,
        gitops: GitOpsApi,
      },
      deps: {
        rpc: coreServices.rpc,
        logger: coreServices.logger,
      },
      init: async ({ rpc, database, logger, clients: { auth, notification, gitops } }) => {
        const db = database as SafeDatabase<typeof schema>;
        const store = createBackstageLinkStore({ db });
        const teamStore = createBackstageTeamSyncStore({ db });
        const internalUrl = process.env.INTERNAL_URL || "http://localhost:3000";

        rpc.registerRouter({
          router: createBackstageRouter({
            store,
            internalUrl,
            teamSync: {
              store: teamStore,
              auth: buildTeamAuth(auth),
              catalog: buildTeamCatalog({ gitops, notification }),
              listProviders: async () => {
                const providers = await gitops.listProviders();
                return providers
                  .filter((provider) => provider.type === BACKSTAGE_IMPORT_PROVIDER_TYPE_ID)
                  .map((provider) => ({
                    id: provider.id,
                    name: backstageProviderName({
                      config: provider.config,
                      target: provider.target,
                    }),
                    target: provider.target,
                  }));
              },
              previewImport: async (providerId) => {
                const result = await gitops.previewProviderSync({ providerId });
                if (!result.ok || result.plan === null) {
                  return { ok: false, plan: null, error: result.error };
                }
                const parsed = backstageImportPlanSchema.safeParse(result.plan);
                return parsed.success
                  ? { ok: true, plan: parsed.data, error: null }
                  : { ok: false, plan: null, error: "The preview returned an unexpected shape." };
              },
              optionsFor: (providerId) => teamSyncOptionsOf(gitops, providerId),
            },
            identity: {
              catalog: buildIdentityCatalog(gitops),
              auth: buildIdentityAuth(auth),
              vouch: async ({ userId, userRef, matchedBy }) =>
                notification.vouchChannelIdentity({
                  strategyId: BACKSTAGE_CHANNEL_STRATEGY_ID,
                  userId,
                  address: { entityRef: userRef },
                  matchedBy,
                }),
              recordAuditEvent: async ({ actorId, action, targetUserId, details }) => {
                await auth.recordIdentityAuditEvent({
                  actorId,
                  action,
                  ...(targetUserId === undefined ? {} : { targetUserId }),
                  details,
                });
              },
            },
          }),
          contract: backstageContract,
        }
        );

        // A deleted catalog system leaves no dangling link (the table has no FK
        // into the catalog schema). `work-queue` = once per cluster, the
        // cleanup is a write.
        const onSystemDeleted = createSystemDeletedCleanup({ store });
        env.getExtensionPoint(entityExtensionPoint).onEntityChanged({
          kind: CATALOG_SYSTEM_ENTITY_KIND,
          handler: async (change) => {
            if (change.next !== null) return; // tombstone only
            const removed = await onSystemDeleted({ systemId: change.id });
            logger.debug(
              `Removed ${removed} Backstage link(s) of deleted system: ${change.id}`,
            );
          },
          delivery: {
            mode: "work-queue",
            workerGroup: "backstage-system-cleanup",
          },
        });

        // Resolve host entity refs to systems for `embed.resolveEntityLinks`.
        env
          .getExtensionPoint(entityLinkProviderExtensionPoint)
          .register(createBackstageEntityLinkProvider({ store }));

        // The `backstage` GitOps import provider type (plan v2, decision 3).
        env
          .getExtensionPoint(gitopsProviderTypeExtensionPoint)
          .register(createBackstageImportProviderType());

        // AI parity: the link review, the team sync and the identity mapping
        // are discoverable and doable by agents (see `.claude/rules/ai-parity.md`).
        const aiGuidance = env.getExtensionPoint(aiGuidanceExtensionPoint);
        for (const section of buildBackstageGuidance()) {
          aiGuidance.register(section);
        }

        // The annotation-link reporter (plan v2, decision 1): read the catalog
        // as the import's service account and store the annotation links, so a
        // real deployment (no browser session) still resolves them. Runs on a
        // schedule here and after every catalog sync (the post-sync hook).
        const annotationReporter = buildAnnotationReporter({ gitops, store });
        env.registerJob({
          id: "report-links",
          intervalSeconds: 300,
          run: async ({ logger: jobLogger }) => {
            const providers = await gitops.listProviders();
            const backstageProviders = providers.filter(
              (provider) => provider.type === BACKSTAGE_IMPORT_PROVIDER_TYPE_ID,
            );
            for (const provider of backstageProviders) {
              const report = await reportProviderLinks({
                port: annotationReporter,
                providerId: provider.id,
              });
              jobLogger.debug(
                `Backstage link report: provider ${provider.id} annotation=${report.annotation} imported=${report.imported}`,
              );
            }
          },
        });

        logger.debug("✅ Backstage backend initialized.");
      },
      afterPluginsReady: async ({
        onHook,
        logger,
        database,
        clients: { auth, notification, gitops },
      }) => {
        const db = database as SafeDatabase<typeof schema>;
        const teamStore = createBackstageTeamSyncStore({ db });
        const linkStore = createBackstageLinkStore({ db });
        const annotationReporter = buildAnnotationReporter({ gitops, store: linkStore });
        const teamAuth = buildTeamAuth(auth);
        const teamCatalog = buildTeamCatalog({ gitops, notification });
        // The import sync worker's post-sync hook: report the catalog's
        // annotation links (and the import-created links) and keep the teams in
        // step after a Backstage catalog sync (plan v2, decisions 1 and 3). Runs
        // once per provider across pods (work-queue mode).
        onHook({
          hook: gitopsHooks.providerSyncCompleted,
          listener: async ({ providerId }) => {
            const runtime = await gitops.getProviderRuntimeConfig({
              providerId,
            });
            if (runtime.type !== BACKSTAGE_IMPORT_PROVIDER_TYPE_ID) return;

            // A catalog change re-reads the annotations and the import links, so
            // a link appears (or refreshes) as soon as the catalog does.
            const report = await reportProviderLinks({
              port: annotationReporter,
              providerId,
            });
            logger.debug(
              `Backstage link report: provider ${providerId} annotation=${report.annotation} imported=${report.imported}`,
            );

            const options = await teamSyncOptionsOf(gitops, providerId);
            if (!options.createTeamPerGroup) return;
            const plan = await previewTeamSyncService({
              store: teamStore,
              auth: teamAuth,
              catalog: teamCatalog,
              providerId,
              options,
            });
            const result = await applyTeamSyncService({
              plan,
              store: teamStore,
              auth: teamAuth,
              providerId,
            });
            // Audit the AUTOMATIC apply exactly like the manual one, with the
            // system actor: an ordinary catalog sync must never change team
            // membership without an audit trail (plan v2, decision 3).
            await auth.recordIdentityAuditEvent({
              actorId: "service:backstage",
              action: "team-sync-applied",
              details: teamSyncAuditDetails({ providerId, result }),
            });
            logger.debug(
              `Backstage team sync: provider ${providerId} created=${result.created} updated=${result.updated} added=${result.added} removed=${result.removed}`,
            );
          },
          options: { mode: "work-queue", workerGroup: "backstage-team-sync" },
        });
      },
    });
  },
});

export { createBackstageLinkStore } from "./store";
export {
  buildEntityLinkResolution,
  suggestFor,
  type BackstageLinkRow,
  type SystemRef,
} from "./service";
