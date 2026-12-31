import { notificationAcknowledgeActionExtensionPoint } from "@checkstack/notification-backend-api";
import {
  runUpgradeStep,
  OUTWARD_STALE_AFTER_SECONDS,
  createBackendPlugin,
  coreServices,
  containsPattern,
  createUserScopedRpcClient,
  forwardableAuthHeadersFrom,
  type SafeDatabase,
  namesToResources,
} from "@checkstack/backend-api";
import { extractErrorMessage, type Hook } from "@checkstack/common";
import { AuthApi, authGrantHooks } from "@checkstack/auth-common";
import {
  automationActionExtensionPoint,
  automationTriggerExtensionPoint,
} from "@checkstack/automation-backend-api";
import { NotificationApi } from "@checkstack/notification-common";
import {
  ACTIVE_PROBLEMS_PAGE,
  type ActiveProblem,
  ProblemsApi,
  problemHooks,
} from "@checkstack/problems-common";
import { IncidentApi, incidentHooks } from "@checkstack/incident-common";
import { triageHooks } from "@checkstack/triage-common";
import { voiceHooks } from "@checkstack/voice-backend-api";
import { emitAttachmentsChanged, emitUserRemoved } from "./lifecycle";
import { type EmitHookFn } from "@checkstack/backend-api";
import { CatalogApi, catalogResourceTypes } from "@checkstack/catalog-common";
import { createCachedScope } from "@checkstack/cache-utils";
import {
  connectionStoreRef,
  connectionUsageExtensionPoint,
} from "@checkstack/integration-backend-api";
import { searchProviderExtensionPoint } from "@checkstack/command-backend-api";
import { resolveRoute } from "@checkstack/common";
import {
  pagingSyncProviderExtensionPoint,
  scheduleProviderExtensionPoint,
} from "@checkstack/oncall-backend-api";
import {
  oncallAccess,
  oncallCapabilities,
  oncallContract,
  oncallRoutes,
  oncallTourContribution,
  pluginMetadata,
  type ProblemAlertCause,
  policyResource,
  scheduleResource,
} from "@checkstack/oncall-common";
import {
  createSystemAccessResolver,
  triageAcknowledgeExtensionPoint,
  triageCoverageGapExtensionPoint,
  triageTaskSourceExtensionPoint,
} from "@checkstack/triage-backend-api";
import { tourChapterExtensionPoint } from "@checkstack/tips-backend-api";
import { onCatalogResourceDeleted } from "@checkstack/catalog-backend-api";
import { ilike, inArray } from "drizzle-orm";
import { createOnCallDirectory } from "./directory";
import { createExternalShiftsReader } from "./external-shifts";
import { createProviderConnections } from "./provider-connections";
import { createPagingSyncHandlers } from "./paging-sync-router";
import {
  createLateBoundInbound,
  type PagingSyncInboundDeps,
} from "./paging-sync-inbound";
import { createPagingSyncProviderRegistry } from "./paging-sync-providers";
import { PagingSyncService } from "./paging-sync-service";
import { PagingSyncStore } from "./paging-sync-store";
import { pageSyncLinks } from "./paging-sync-views";
import { createProviderHandlers, mappingScopeOf } from "./provider-router";
import { ExternalUserMappings } from "./user-mapping";
import { createVerifiedEmailLoader } from "./verified-emails";
import { OnCallResolver } from "./on-call";
import {
  createNativeScheduleProvider,
  createScheduleProviderRegistry,
} from "./providers";
import { createAlertHandoff } from "./alert-handoff";
import { createAcknowledgePageAction } from "./acknowledge-action";
import { createOncallActions, onCallTriggers } from "./automations";
import {
  onCallCheckJob,
  PageStepPayloadSchema,
  pageStepJobId,
  pageStepWorker,
  pageSweepJob,
  PageSyncPayloadSchema,
  PageHandoffPayloadSchema,
  pageHandoffJobId,
  pageHandoffWorker,
  pageProblemCheckJob,
  pageSyncJobId,
  pageSyncSweepJob,
  pageSyncWorker,
  SWEEP_GRACE_MS,
} from "./jobs";
import { OnCallChangeDetector } from "./on-call-changes";
import { removeMissingTeams } from "./deleted-teams";
import { backfillMigratedOwners } from "./ownership-backfill";
import { PageStore } from "./page-store";
import { PageViews } from "./page-views";
import { chainOfResult, PagingService } from "./paging-service";
import { matchPagesWithProblems, onProblemOpened } from "./problem-paging";
import { sendRemovalNotices } from "./removal-notices";
import { createOncallRouter } from "./router";
import { ACCESS_CHECK_BATCH, chunked } from "./policy-warnings";
import * as schema from "./schema";
import { SecretsApi } from "@checkstack/secrets-common";
import { OncallService, type OncallTransaction } from "./service";
import { createOncallConnectionUsages } from "./connection-usage";
import { createUnreachableOnCallCoverageGap } from "./coverage-gap";
import { createOnCallTaskSource } from "./triage-source";

/**
 * How often an event that opens, ends or answers a page is tried again: about
 * half an hour, longer than a restart or a database failover takes.
 */
const LISTENER_RETRIES = 10;
/**
 * An answer from a phone call waits until the step has reached everybody, which
 * a slow channel can delay by minutes.
 */
const CALL_ANSWER_RETRIES = 8;

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    const scheduleRegistration = env.registerResource({
      resource: scheduleResource,
    });
    const policyRegistration = env.registerResource({
      resource: policyResource,
    });
    env.registerCapabilities(Object.values(oncallCapabilities));

    // The registry of schedule providers. Owned here, filled through the
    // extension point: external providers (GoAlert, PagerDuty) and the native
    // one register the same way, in any load order (registration is buffered).
    // External providers get `{ connectionId }` resolved into the integration
    // connection's config (secrets resolved by the secrets platform).
    const connections = createProviderConnections({
      getStore: () => env.getService(connectionStoreRef),
    });
    const providers = createScheduleProviderRegistry({ connections });
    env.registerExtensionPoint({
      ref: scheduleProviderExtensionPoint,
      create: ({ plugin }) => ({
        register: (provider) => providers.register({ owner: plugin, provider }),
      }),
    });

    // The registry of paging-sync providers (PagerDuty, Opsgenie style): they
    // mirror the page lifecycle to an external incident system and may call
    // back (acknowledge / resolve). The callbacks handed to a provider are
    // bound to it and late bound to the page services built in `init`.
    let inboundDeps: PagingSyncInboundDeps | undefined;
    const pagingSyncProviders = createPagingSyncProviderRegistry({
      connections,
      createInbound: ({ providerId }) =>
        createLateBoundInbound({ providerId, getDeps: () => inboundDeps }),
    });
    env.registerExtensionPoint({
      ref: pagingSyncProviderExtensionPoint,
      create: ({ plugin }) => ({
        register: (provider) =>
          pagingSyncProviders.register({ owner: plugin, provider }),
      }),
    });

    env.registerInit({
      clients: {
        auth: AuthApi,
        catalog: CatalogApi,
        notification: NotificationApi,
        problems: ProblemsApi,
      },
      schema,
      deps: {
        logger: coreServices.logger,
        rpc: coreServices.rpc,
        rpcClient: coreServices.rpcClient,
        cacheManager: coreServices.cacheManager,
        secrets: coreServices.secrets,
      },
      init: async ({
        clients: { auth, catalog, notification, problems },
        logger,
        database,
        rpc,
        rpcClient,
        cacheManager,
        secrets,
      }) => {
        // Welcome-tour chapter (shown in the UI and listed by the assistant).
        env
          .getExtensionPoint(tourChapterExtensionPoint)
          .register(oncallTourContribution);

        const db = database as SafeDatabase<typeof schema>;
        const service = new OncallService(db);
        for (const usage of createOncallConnectionUsages({ db })) {
          env.getExtensionPoint(connectionUsageExtensionPoint).register(usage);
        }
        const triageAcknowledge = env.getExtensionPoint(
          triageAcknowledgeExtensionPoint,
        );

        // Native schedules are served through the same provider interface.
        env
          .getExtensionPoint(scheduleProviderExtensionPoint)
          .register(createNativeScheduleProvider({ service }));

        const cache = createCachedScope({
          cacheManager,
          pluginId: pluginMetadata.pluginId,
          defaultTtlMs: 60_000,
          onError: ({ op, error }) => {
            logger.warn(`oncall cache ${op} failed: ${String(error)}`);
          },
        });
        const directory = createOnCallDirectory({ auth, catalog, cache });
        // External people become Checkstack users by manual mapping, else by
        // verified email; the result is applied after the shared-cache read.
        const mappings = new ExternalUserMappings(
          db,
          createVerifiedEmailLoader({ auth, cache }),
        );
        const resolver = new OnCallResolver({
          service,
          providers,
          directory,
          readExternal: createExternalShiftsReader({
            cache,
            mapUsers: async ({ schedule, refs }) =>
              mappings.resolve({ scope: mappingScopeOf({ schedule }), refs }),
          }),
        });
        const providerHandlers = createProviderHandlers({
          service,
          providers,
          connections,
          mappings,
          directory,
          cache,
        });

        // ─── Paging ────────────────────────────────────────────────────────
        // Every page, its timeline and the "on call changed" baseline live in
        // Postgres; escalation timers are delayed queue jobs that re-read the
        // page, so any pod runs any step and a duplicate is a no-op.
        const pageStore = new PageStore(db);
        const syncStore = new PagingSyncStore(db);
        const pageViews = new PageViews({
          store: pageStore,
          service,
          directory,
          syncLinks: ({ pageId }) =>
            pageSyncLinks({
              store: syncStore,
              providers: pagingSyncProviders,
              pageId,
            }),
        });
        let emitHookFn: EmitHookFn | undefined;
        // Lifecycle announcements from background cleanups (a deleted system,
        // team or user); they only run after `afterPluginsReady` wired the hook.
        const emitLifecycleHook: EmitHookFn = async (args) => {
          await emitHookFn?.(args);
        };
        const emit = async <T>(
          hook: Hook<T>,
          payload: T,
          tx: OncallTransaction,
        ): Promise<void> => {
          await emitHookFn?.({ hook, payload, tx });
        };

        const resolveOnCall = async ({
          systemId,
          at,
        }: {
          systemId: string;
          at: Date;
        }) =>
          chainOfResult({
            result: await resolver.resolveForSystem({ systemId, at }),
          });

        const stepWorker = env.registerWorker({
          ...pageStepWorker,
          payload: PageStepPayloadSchema,
          handler: async ({ data: { pageId, kind, level, cycle } }) => {
            await (kind === "notify"
              ? paging.runNotifyStep({ pageId, level, cycle })
              : paging.runTimeoutStep({ pageId, level, cycle }));
          },
        });

        const handoffWorker = env.registerWorker({
          ...pageHandoffWorker,
          payload: PageHandoffPayloadSchema,
          handler: async ({ data: { pageId } }) => {
            await paging.runHandoffStep({ pageId });
          },
        });

        // Mirroring pages to external incident systems: a durable outbox in
        // Postgres, one queue job per event, a sweep for lost jobs.
        const publicUrl = process.env.BASE_URL;
        const pageUrl = ({ pageId }: { pageId: string }): string | null =>
          publicUrl
            ? new URL(
                resolveRoute(oncallRoutes.routes.pageDetail, { pageId }),
                publicUrl,
              ).toString()
            : null;
        const syncWorker = env.registerWorker({
          ...pageSyncWorker,
          payload: PageSyncPayloadSchema,
          handler: async ({ data: { pageId, targetId } }) => {
            await pagingSync.drain({ pageId, targetId });
          },
        });
        const pagingSync: PagingSyncService = new PagingSyncService({
          store: syncStore,
          providers: pagingSyncProviders,
          pageStore,
          systemName: ({ systemId }) =>
            directory.targetName({ kind: "system", id: systemId }),
          userNames: ({ ids }) => directory.userNames({ ids }),
          pageUrl,
          schedule: async ({ pageId, targetId, rowId, delaySeconds }) => {
            await syncWorker.enqueue({
              data: { pageId, targetId },
              jobId: pageSyncJobId({ pageId, targetId, rowId }),
              startDelay: delaySeconds,
            });
          },
          logger,
        });

        /** Of these users, the ones holding the operate rule through their roles. */
        const usersWithOperate = ({ userIds }: { userIds: string[] }) =>
          auth.filterUsersByAccessRule({
            userIds,
            accessRule: oncallAccess.page.operate.qualifiedId,
          });

        const paging: PagingService = new PagingService({
          store: pageStore,
          sync: pagingSync,
          resolveOnCall,
          userNames: ({ ids }) => directory.userNames({ ids }),
          systemName: ({ systemId }) =>
            directory.targetName({ kind: "system", id: systemId }),
          scheduleTimeZone: async ({ scheduleId }) => {
            const schedule = await service.getScheduleRow({ id: scheduleId });
            return schedule?.timeZone ?? null;
          },
          owningTeam: async ({ systemId }) => {
            const owners = await directory.ownerTeamIds({
              kind: "system",
              ids: [systemId],
            });
            return owners.get(systemId) ?? null;
          },
          teamMembers: async ({ teamId }) => {
            const members = await directory.teamMembers({ teamIds: [teamId] });
            return members.get(teamId) ?? [];
          },
          notifyUsers: async (args) => {
            const { notified } = await notification.notifyUsers(args);
            return notified;
          },
          problemIsOpen: async ({ problemId, episode }) => {
            const active = await problems.listActiveProblems({
              problemIds: [problemId],
            });
            return active.some(
              (problem) =>
                episode === null ||
                episode === undefined ||
                problem.episode <= episode,
            );
          },
          setResponder: async ({ problemId, userId, onlyIfUnset }) => {
            await problems.setProblemResponder({
              id: problemId,
              userId,
              onlyIfUnset,
            });
          },
          mayOperatePages: async ({ userId, systemId }) => {
            const operators = await usersWithOperate({ userIds: [userId] });
            const reachable = await auth.listAccessibleObjectIds({
              userId,
              userType: "user",
              objectType: catalogResourceTypes.system,
              objectIds: [systemId],
              action: "operate",
              hasGlobalAccess: operators.includes(userId),
            });
            return reachable.includes(systemId);
          },
          // Triage owns the acknowledge capability: it runs the same
          // authorization as the Acknowledge button, as this user.
          acknowledgeOnHome: ({ userId, systemId }) =>
            triageAcknowledge.acknowledgeAs({ userId, systemId }),
          emit,
          handoff: createAlertHandoff({
            resolver,
            providers,
            service,
            secrets,
            logger,
            pageUrl,
          }),
          schedule: {
            step: async ({ pageId, kind, level, cycle, delaySeconds }) => {
              await stepWorker.enqueue({
                data: { pageId, kind, level, cycle },
                jobId: pageStepJobId({ pageId, kind, level, cycle }),
                startDelay: delaySeconds,
              });
            },
            handoff: async ({ pageId, attempt, delaySeconds }) => {
              await handoffWorker.enqueue({
                data: { pageId },
                jobId: pageHandoffJobId({ pageId, attempt }),
                startDelay: delaySeconds,
              });
            },
          },
          logger,
        });

        /** Page for a problem as it is now (or assign the responder). */
        const openForProblem = ({
          problem,
          cause,
        }: {
          problem: ActiveProblem | undefined;
          cause?: ProblemAlertCause;
        }) =>
          onProblemOpened({
            problem,
            cause,
            paging,
            resolveOnCall,
            setResponder: async ({ problemId, userId, onlyIfUnset }) => {
              await problems.setProblemResponder({
                id: problemId,
                userId,
                onlyIfUnset,
              });
            },
          });

        inboundDeps = {
          store: syncStore,
          pageStore,
          paging: {
            acknowledge: (args) => paging.acknowledge(args),
            resolve: (args) => paging.resolve(args),
          },
          mapActor: async ({ scope, actor }) => {
            const matches = await mappings.resolve({
              scope,
              refs: [
                {
                  externalId: actor.externalId ?? actor.email ?? "",
                  name: actor.name ?? null,
                  email: actor.email ?? null,
                  checkstackUserId: null,
                },
              ],
            });
            return matches.values().next().value?.userId ?? null;
          },
        };
        const pagingSyncHandlers = createPagingSyncHandlers({
          store: syncStore,
          providers: pagingSyncProviders,
          connections,
        });

        const detector = new OnCallChangeDetector({
          service,
          resolver,
          directory,
          store: pageStore,
          emit,
        });

        env.registerJob({
          ...pageSweepJob,
          run: async ({ logger: jobLogger }) => {
            const rearmed = await paging.sweepOverdue({
              graceMs: SWEEP_GRACE_MS,
              limit: 200,
            });
            if (rearmed > 0)
              jobLogger.debug(
                `[oncall] re-armed ${rearmed} overdue page timer(s)`,
              );
            await paging.sweepHandoffs({ graceMs: SWEEP_GRACE_MS, limit: 200 });
            await paging.purgeDeletedSystems();
          },
        });
        env.registerJob({
          ...pageSyncSweepJob,
          run: async ({ logger: jobLogger }) => {
            const requeued = await pagingSync.sweep({ limit: 200 });
            if (requeued > 0) {
              jobLogger.debug(
                `[oncall] re-enqueued ${requeued} stalled page sync delivery(ies)`,
              );
            }
          },
        });
        env.registerJob({
          ...pageProblemCheckJob,
          run: async ({ logger: jobLogger }) => {
            const { opened, resolved } = await matchPagesWithProblems({
              store: pageStore,
              paging,
              listActiveProblems: (input) => problems.listActiveProblems(input),
              pageSize: ACTIVE_PROBLEMS_PAGE,
              policyFiltersFor: (args) => resolver.policyFiltersFor(args),
              openFor: openForProblem,
            });
            if (opened + resolved > 0) {
              jobLogger.info(
                `[oncall] matched on-call alerts with open problems: opened ${opened}, resolved ${resolved}`,
              );
            }
          },
        });
        env.registerJob({
          ...onCallCheckJob,
          run: async ({ logger: jobLogger }) => {
            const changed = await detector.detect();
            if (changed.length > 0) {
              jobLogger.debug(
                `[oncall] who is on call changed on ${changed.length} schedule(s)`,
              );
            }
          },
        });

        // Automation triggers (hook backed) and actions.
        const automationTriggers = env.getExtensionPoint(
          automationTriggerExtensionPoint,
        );
        for (const trigger of onCallTriggers)
          automationTriggers.register(trigger);
        const automationActions = env.getExtensionPoint(
          automationActionExtensionPoint,
        );
        for (const action of createOncallActions())
          automationActions.register(action);

        // "Acknowledge" on page notifications: chat buttons and, through the
        // platform's direct acknowledge, a key press in a phone call.
        env
          .getExtensionPoint(notificationAcknowledgeActionExtensionPoint)
          .register(
            createAcknowledgePageAction({
              isPageOpen: async ({ pageId }) => {
                const page = await pageStore.getPage({ id: pageId });
                return page?.status === "open";
              },
            }),
          );

        /** Of these people, the ones nothing outside the app reaches. */
        const usersWithoutAlertChannel = async ({
          userIds,
        }: {
          userIds: string[];
        }) => {
          const found = await Promise.all(
            chunked({ items: userIds, size: ACCESS_CHECK_BATCH }).map((batch) =>
              rpcClient
                .forPlugin(NotificationApi)
                .listUsersWithoutAlertChannel({ userIds: batch }),
            ),
          );
          return found.flatMap((batch) => batch.userIds);
        };
        rpc.registerRouter({
          router: createOncallRouter({
            service,
            resolver,
            directory,
            providers,
            providerHandlers,
            pagingSyncHandlers,
            paging,
            pageStore,
            pageViews,
            systemAccess: createSystemAccessResolver(rpcClient),
            pageLinkReader: ({ context }) => {
              // A service holds every rule; anyone else is re-entered as
              // themselves, so each object's own read gate decides.
              const client =
                context.user?.type === "service"
                  ? rpcClient
                  : createUserScopedRpcClient({
                      internalUrl:
                        process.env.INTERNAL_URL || "http://localhost:3000",
                      forwardHeaders: forwardableAuthHeadersFrom(
                        context.requestHeaders,
                      ),
                    });
              return {
                getProblem: ({ id }) =>
                  client.forPlugin(ProblemsApi).getProblem({ id }),
                getIncident: ({ id }) =>
                  client.forPlugin(IncidentApi).getIncident({ id }),
              };
            },
            secretNames: () =>
              rpcClient.forPlugin(SecretsApi).listSecretNames(),
            installedProblemKinds: async () => {
              const kinds = await rpcClient
                .forPlugin(ProblemsApi)
                .listProblemKinds();
              return kinds.map((kind) => kind.kindId);
            },
            usersWithoutAlertChannel,
            usersWithOperate,
            usersWithTeamOperate: async ({ userIds, systemIds }) => {
              const holdsGrant = async (userId: string): Promise<boolean> => {
                if (systemIds === null) {
                  const { hasGrant } = await auth.hasAnyTypeGrant({
                    userId,
                    userType: "user",
                    objectType: catalogResourceTypes.system,
                    action: "operate",
                  });
                  return hasGrant;
                }
                for (const objectIds of chunked({
                  items: systemIds,
                  size: ACCESS_CHECK_BATCH,
                })) {
                  const reachable = await auth.listAccessibleObjectIds({
                    userId,
                    userType: "user",
                    objectType: catalogResourceTypes.system,
                    objectIds,
                    action: "operate",
                    hasGlobalAccess: false,
                  });
                  if (reachable.length > 0) return true;
                }
                return false;
              };
              const verdicts = await Promise.all(
                userIds.map((id) => holdsGrant(id)),
              );
              return userIds.filter((_, index) => verdicts[index]);
            },
            teamAccess: {
              managesAnyTeam: async ({ userId }) => {
                const { isTeamManager } = await auth.isTeamManager({ userId });
                return isTeamManager;
              },
              membership: async ({ userId, teamId }) => {
                const verdict = await auth.isManagerOfTeam({ userId, teamId });
                return {
                  isManager: verdict.isManager,
                  isMember: verdict.isMember,
                  teamExists: verdict.teamExists,
                };
              },
            },
            onSystemChanged: async ({ scheduleId }) => {
              try {
                await detector.detect(
                  scheduleId ? { scheduleIds: [scheduleId] } : {},
                );
              } catch (error) {
                logger.warn(
                  `On-call change check failed: ${extractErrorMessage(error)}`,
                );
              }
            },
          }),
          contract: oncallContract,
        });

        // Names of schedules and policies in the teams' access editor.
        scheduleRegistration.provide({
          resolver: {
            resolve: async ({ ids }) => {
              if (ids.length === 0)
                return namesToResources({ names: new Map() });
              const rows = await db
                .select({
                  id: schema.schedules.id,
                  name: schema.schedules.name,
                })
                .from(schema.schedules)
                .where(inArray(schema.schedules.id, ids));
              return namesToResources({
                names: new Map(rows.map((r) => [r.id, r.name])),
              });
            },
            search: async ({ query, limit }) => {
              const rows = await db
                .select({
                  id: schema.schedules.id,
                  name: schema.schedules.name,
                })
                .from(schema.schedules)
                .where(ilike(schema.schedules.name, containsPattern(query)))
                .limit(limit);
              return { items: rows.map((r) => ({ id: r.id, name: r.name })) };
            },
          },
        });
        policyRegistration.provide({
          resolver: {
            resolve: async ({ ids }) => {
              if (ids.length === 0)
                return namesToResources({ names: new Map() });
              const rows = await db
                .select({
                  id: schema.escalationPolicies.id,
                  name: schema.escalationPolicies.name,
                })
                .from(schema.escalationPolicies)
                .where(inArray(schema.escalationPolicies.id, ids));
              return namesToResources({
                names: new Map(rows.map((r) => [r.id, r.name])),
              });
            },
            search: async ({ query, limit }) => {
              const rows = await db
                .select({
                  id: schema.escalationPolicies.id,
                  name: schema.escalationPolicies.name,
                })
                .from(schema.escalationPolicies)
                .where(
                  ilike(schema.escalationPolicies.name, containsPattern(query)),
                )
                .limit(limit);
              return { items: rows.map((r) => ({ id: r.id, name: r.name })) };
            },
          },
        });

        env.getExtensionPoint(triageCoverageGapExtensionPoint).register(
          createUnreachableOnCallCoverageGap({
            resolver,
            usersWithoutAlertChannel,
          }),
        );

        // "My tasks": the systems the signed-in user is on call for NOW,
        // resolved from schedules (replaces the catalog's contact-label guess).
        env.getExtensionPoint(triageTaskSourceExtensionPoint).register(
          createOnCallTaskSource({
            service,
            resolver,
            directory,
            accessResolver: createSystemAccessResolver(rpcClient),
            isBuiltinProvider: (providerId) => providers.isBuiltin(providerId),
          }),
        );

        // The change is stored: a message that cannot be sent never undoes it.
        const tellManagers = async (
          args: Pick<
            Parameters<typeof sendRemovalNotices>[0],
            "result" | "removed" | "removedId"
          >,
        ): Promise<void> => {
          try {
            await sendRemovalNotices({
              ...args,
              ownerTeam: async ({ objectType, id }) => {
                const { owners } = await auth.getObjectOwners({
                  objectType,
                  objectIds: [id],
                  fallbackToEditors: true,
                });
                return owners[0]?.teamId;
              },
              teamMembers: async ({ teamId }) => {
                const members = await directory.teamMembers({
                  teamIds: [teamId],
                });
                return members.get(teamId) ?? [];
              },
              usersWithRule: ({ accessRule }) =>
                auth.listUsersWithAccessRule({ accessRule }),
              notifyUsers: (input) => notification.notifyUsers(input),
            });
          } catch (error) {
            logger.warn(
              `Could not tell the managers about a changed schedule or policy: ${extractErrorMessage(error)}`,
            );
          }
        };

        // A deleted user leaves no rotation slot, override or escalation target.
        env.onUserDeleted({
          handler: async ({ userId }) => {
            const removed = await service.removeUserEverywhere({
              userId,
              onWritten: ({ tx, result }) =>
                emitUserRemoved({
                  emitHook: emitLifecycleHook,
                  ...result,
                  tx,
                }),
            });
            await pageStore.forgetUser({ userId });
            await mappings.removeUser({ userId });
            await tellManagers({
              result: removed,
              removed: "person",
              removedId: userId,
            });
            logger.debug(`Removed on-call entries of deleted user ${userId}`);
          },
        });

        env.getExtensionPoint(searchProviderExtensionPoint).register({
          commands: [
            {
              id: "schedules",
              label: "On-call schedules",
              subtitle: "Who is on call, rotations and overrides",
              icon: "PhoneCall",
              route: resolveRoute(oncallRoutes.routes.schedules),
              gate: { procedure: oncallContract.listSchedules },
            },
            {
              id: "create-schedule",
              label: "New on-call schedule",
              subtitle: "Build a rotation",
              icon: "PhoneCall",
              route: resolveRoute(oncallRoutes.routes.scheduleCreate),
              gate: { procedure: oncallContract.createSchedule },
            },
          ],
        });

        logger.debug(
          `On-call initialized (schedule providers: ${providers.ids().join(", ")}; paging-sync providers: ${pagingSyncProviders.ids().join(", ") || "none"}).`,
        );
        return {
          service,
          directory,
          paging,
          openForProblem,
          setEmitHook: (fn: typeof emitHookFn) => {
            emitHookFn = fn;
          },
          problems,
          auth,
          tellManagers,
        };
      },
      afterPluginsReady: async ({ onHook, emitHook, initResult, logger }) => {
        const {
          service,
          directory,
          paging,
          openForProblem,
          setEmitHook,
          problems,
          auth,
          tellManagers,
        } = initResult;
        setEmitHook(emitHook);

        // A timer lost with the last restart is due on time, not at the sweep.
        // Not fatal: the sweep still catches what this could not arm.
        try {
          await paging.rearmTimers({ limit: 1000 });
        } catch (error) {
          logger.warn(
            `[oncall] could not re-arm the page timers: ${extractErrorMessage(error)}`,
          );
        }

        // A deleted system or group leaves no attachment behind.
        for (const targetKind of ["system", "group"] as const) {
          onCatalogResourceDeleted({
            onHook,
            resourceType: catalogResourceTypes[targetKind],
            workerGroup: `oncall-${targetKind}-cleanup`,
            handler: async ({ id }) => {
              // First, while the attachment still says where its alerts went.
              if (targetKind === "system") {
                await paging.endForDeletedSystem({ systemId: id });
              }
              await service.removeAttachmentsOfTarget({
                targetKind,
                targetId: id,
                onWritten: ({ tx, result }) =>
                  emitAttachmentsChanged({ emitHook, links: result, tx }),
              });
            },
          });
        }

        const activeProblem = async ({ problemId }: { problemId: string }) => {
          const [problem] = await problems.listActiveProblems({
            problemIds: [problemId],
          });
          return problem;
        };
        // A problem on a system with on-call started, came back after it closed,
        // or is still there when its mute ends: page (policy) or assign the
        // responder (schedule alone). One that got worse pages where the policy's
        // minimum severity held it back. Once per cluster.
        for (const [event, hook, cause] of [
          ["opened", problemHooks.opened, "started"],
          ["returned", problemHooks.flapping, "started"],
          ["unmuted", problemHooks.unmuted, "started"],
          ["escalated", problemHooks.escalated, "rose"],
        ] as const) {
          onHook({
            hook,
            listener: async ({ problemId }) => {
              await openForProblem({
                problem: await activeProblem({ problemId }),
                cause,
              });
            },
            options: {
              mode: "work-queue",
              workerGroup: `oncall-problem-${event}`,
              maxRetries: LISTENER_RETRIES,
              staleAfterSeconds: OUTWARD_STALE_AFTER_SECONDS,
            },
          });
        }
        // Resolving the problem resolves its pages. When it is back already, the
        // page of this time stays.
        onHook({
          hook: problemHooks.resolved,
          listener: async ({ problemId }) => {
            const problem = await activeProblem({ problemId });
            await paging.resolveForProblem({
              problemId,
              episode: problem?.episode,
            });
          },
          options: {
            mode: "work-queue",
            workerGroup: "oncall-problem-closed",
            maxRetries: LISTENER_RETRIES,
            staleAfterSeconds: "never",
          },
        });
        // An incident resolving (or being deleted) resolves the pages raised
        // for it. Domain to domain, in the allowed direction: oncall imports
        // incident-common, never the reverse.
        for (const [event, hook] of [
          ["resolved", incidentHooks.resolved],
          ["deleted", incidentHooks.deleted],
        ] as const) {
          onHook({
            hook,
            listener: async ({ incidentId }) => {
              await paging.resolveForIncident({ incidentId });
            },
            options: {
              mode: "work-queue",
              workerGroup: `oncall-incident-${event}`,
              maxRetries: LISTENER_RETRIES,
              // Ends pages: an open page must not outlive its incident.
              staleAfterSeconds: "never",
            },
          });
        }
        // Home triage "Acknowledge" for a system acknowledges its open pages.
        onHook({
          hook: triageHooks.systemAcknowledged,
          listener: async ({ systemId, userId, acknowledgedAt, source }) => {
            await paging.acknowledgeForSystem({
              systemId,
              userId,
              acknowledgedAt: new Date(acknowledgedAt),
              source,
            });
          },
          options: {
            mode: "work-queue",
            workerGroup: "oncall-triage-ack",
            maxRetries: LISTENER_RETRIES,
            staleAfterSeconds: "never",
          },
        });

        // A phone call of a page notification ended: record on the page whether it
        // reached the person and a Decline, and for Escalate move the page on at
        // once. Once per cluster; the paging service makes the move itself
        // exactly-once.
        onHook({
          hook: voiceHooks.callFinished,
          listener: async ({
            notificationId,
            outcome,
            status,
            detail,
            willRetry,
            answered,
          }) => {
            if (!notificationId) return;
            await paging.handleCallFinished({
              call: {
                notificationId,
                outcome,
                status,
                detail,
                willRetry,
                answered,
              },
            });
          },
          options: {
            mode: "work-queue",
            workerGroup: "oncall-call-finished",
            maxRetries: CALL_ANSWER_RETRIES,
            staleAfterSeconds: OUTWARD_STALE_AFTER_SECONDS,
          },
        });

        // Schedules and policies the first migration created from "on call"
        // contacts get their system's owning team (idempotent).
        void runUpgradeStep({
          name: "Giving on-call schedules and policies their owning team",
          logger,
          run: () =>
            backfillMigratedOwners({
              service,
              directory,
              auth,
              logger,
              scheduleType: scheduleResource.type,
              policyType: policyResource.type,
            }),
        });

        // A deleted team leaves no attachment and no place in an escalation policy.
        const removeTeam = async ({ teamId }: { teamId: string }) => {
          await service.removeAttachmentsOfTarget({
            targetKind: "team",
            targetId: teamId,
            onWritten: ({ tx, result }) =>
              emitAttachmentsChanged({ emitHook, links: result, tx }),
          });
          const removed = await service.removeTeamFromPolicies({
            teamId,
            onWritten: ({ tx, result }) =>
              emitUserRemoved({ emitHook, ...result, tx }),
          });
          await tellManagers({
            result: removed,
            removed: "team",
            removedId: teamId,
          });
        };
        void runUpgradeStep({
          name: "Removing deleted teams from escalation policies",
          logger,
          run: async () =>
            removeMissingTeams({
              teamIds: await service.policyTeamIds(),
              teamExists: async ({ teamId }) =>
                (await auth.getTeam({ teamId })) !== undefined,
              removeTeam,
            }),
        });
        onHook({
          hook: authGrantHooks.teamDeleted,
          listener: async ({ teamId }) => {
            await removeTeam({ teamId });
          },
          options: {
            mode: "work-queue",
            workerGroup: "oncall-team-cleanup",
            staleAfterSeconds: "never",
          },
        });
      },
    });
  },
});
