import {
  coreServices,
  createBackendPlugin,
  type SafeDatabase,
} from "@checkstack/backend-api";
import type { InferClient } from "@checkstack/common";
import { aiGuidanceExtensionPoint } from "@checkstack/ai-backend-api";
import { entityExtensionPoint } from "@checkstack/automation-backend-api";
import { CATALOG_SYSTEM_ENTITY_KIND } from "@checkstack/catalog-backend-api";
import { catalogResourceTypes } from "@checkstack/catalog-common";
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
  BACKSTAGE_IMPORT_PROVIDER_TYPE_ID,
  pluginMetadata,
} from "@checkstack/backstage-common";

import { buildBackstageGuidance } from "./ai/guidance";
import { createBackstageEntityLinkProvider } from "./entity-link-provider";
import {
  createBackstageImportProviderType,
  readBackstageCatalogReport,
  readBackstageGroups,
  readBackstageUserKeys,
} from "./import-provider";
import { createBackstageRouter } from "./router";
import { createSystemDeletedCleanup } from "./system-deleted-cleanup";
import {
  describeReport,
  readImportedLinksFromProvenance,
  reportProviderLinks,
  type AnnotationReporterPort,
} from "./reporter";
import * as schema from "./schema";
import { createBackstageLinkStore, type BackstageLinkStore } from "./store";
import {
  type TeamSyncAuthPort,
  type TeamSyncCatalogPort,
} from "./team-sync";
import { createBackstageTeamSyncStore, type BackstageTeamSyncStore } from "./team-sync-store";
import { assignSystemOwners, type SystemOwnersPort } from "./system-owners";
import type {
  AccountNamesPort,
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

/** The team settings of a provider, from its import config. */
async function teamSettingsOf(
  gitops: GitOpsClient,
  providerId: string,
): Promise<Awaited<ReturnType<SystemOwnersPort["loadSettings"]>>> {
  const runtime = await gitops.getProviderRuntimeConfig({ providerId });
  const extras = backstageImportExtrasSchema.parse(runtime.config ?? {});
  return {
    defaultOwnerGroup: extras.defaultOwnerGroup,
    options: {
      createTeamPerGroup: extras.createTeamPerOwnerGroup,
      ...(extras.fallbackTeamId === undefined
        ? {}
        : { fallbackTeamId: extras.fallbackTeamId }),
      ...(extras.groupTeamMap === undefined
        ? {}
        : { groupTeamMap: extras.groupTeamMap }),
    },
  };
}

/** `auth.getObjectOwners` answers for at most this many ids. */
const OWNERS_PER_READ = 2000;

/** The reads and writes the owning teams of imported systems need. */
function buildSystemOwners({
  auth,
  gitops,
  store,
  teamStore,
  providerId,
}: {
  auth: AuthClient;
  gitops: GitOpsClient;
  store: BackstageLinkStore;
  teamStore: BackstageTeamSyncStore;
  providerId: string;
}): SystemOwnersPort {
  const objectType = catalogResourceTypes.system;
  return {
    loadSettings: () => teamSettingsOf(gitops, providerId),
    listManagedTeams: () => teamStore.listManaged(providerId),
    listTeamIds: async () => {
      const teams = await auth.getTeams();
      return teams.map((team) => team.id);
    },
    listAssigned: (systemIds) => store.listAssignedSystems(systemIds),
    listOwners: async (systemIds) => {
      const owners = new Map<string, string>();
      for (let start = 0; start < systemIds.length; start += OWNERS_PER_READ) {
        const page = await auth.getObjectOwners({
          objectType,
          objectIds: systemIds.slice(start, start + OWNERS_PER_READ),
        });
        for (const { objectId, teamId } of page.owners) owners.set(objectId, teamId);
      }
      return owners;
    },
    setOwner: ({ systemId, teamId }) => auth.setOwner({ objectType, objectId: systemId, teamId }),
    recordAssigned: (args) => store.recordAssignedSystem(args),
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
export function buildIdentityAuth(auth: AuthClient): IdentityMappingAuthPort & AccountNamesPort {
  return {
    accountNames: async (userIds) => {
      // Only people have names here: `service:<plugin>` is not an account.
      const ids = [...new Set(userIds)].filter((id) => !id.startsWith("service:"));
      if (ids.length === 0) return new Map();
      const { users } = await auth.listUserIdentityFacts({ userIds: ids, limit: 1000 });
      return new Map(users.map((user) => [user.id, user.name]));
    },
    listAccountKeys: async (providerId) => {
      const entries: Awaited<ReturnType<IdentityMappingAuthPort["listAccountKeys"]>> = [];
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
            entries.push({
              userId: user.id,
              key: user.accountId,
              name: user.name,
              ...(user.emailIsPlaceholder ? {} : { email: user.email }),
            });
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
  auth,
  gitops,
  store,
  teamStore,
}: {
  auth: AuthClient;
  gitops: GitOpsClient;
  store: BackstageLinkStore;
  teamStore: BackstageTeamSyncStore;
}): AnnotationReporterPort {
  return {
    readCatalog: async (providerId) => {
      const runtime = await gitops.getProviderRuntimeConfig({ providerId });
      return readBackstageCatalogReport({
        target: runtime.target,
        ...(runtime.authToken === null ? {} : { authToken: runtime.authToken }),
      });
    },
    upsertAnnotationLink: (link) => store.upsert(link),
    removeUndeclaredLinks: (args) => store.removeUndeclared(args),
    assignOwners: ({ providerId, imported, catalog }) =>
      assignSystemOwners({
        port: buildSystemOwners({ auth, gitops, store, teamStore, providerId }),
        imported,
        catalog,
      }),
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
        advisoryLock: coreServices.advisoryLock,
      },
      init: async ({
        rpc,
        database,
        logger,
        advisoryLock,
        clients: { auth, notification, gitops },
      }) => {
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
              lock: {
                withLock: ({ key, fn }) => advisoryLock.withXactLock({ key, fn }),
              },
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
              optionsFor: async (providerId) => {
                const { options } = await teamSettingsOf(gitops, providerId);
                return options;
              },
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
            staleAfterSeconds: "never",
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
        const annotationReporter = buildAnnotationReporter({ auth, gitops, store, teamStore });
        env.registerJob({
          id: "report-links",
          label: "Update links from Backstage",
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
              jobLogger.debug(describeReport({ providerId: provider.id, report }));
            }
          },
        });

        logger.debug("✅ Backstage backend initialized.");
      },
      afterPluginsReady: async ({
        onHook,
        logger,
        database,
        clients: { auth, gitops },
      }) => {
        const db = database as SafeDatabase<typeof schema>;
        const annotationReporter = buildAnnotationReporter({
          auth,
          gitops,
          store: createBackstageLinkStore({ db }),
          teamStore: createBackstageTeamSyncStore({ db }),
        });
        // The import sync worker's post-sync hook: report the catalog's
        // annotation links (and the import-created links) after a Backstage
        // catalog sync (plan v2, decision 1). Runs once per provider across pods
        // (work-queue mode). It never touches teams.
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
            logger.debug(describeReport({ providerId, report }));

            // Teams are NEVER created or changed here: a catalog sync only
            // refreshes links and gives new systems to teams there are. Creating teams and moving members is an explicit
            // admin action (`applyTeamSync`, after reading the preview).
          },
          options: { mode: "work-queue", workerGroup: "backstage-link-report", staleAfterSeconds: "never" },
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
