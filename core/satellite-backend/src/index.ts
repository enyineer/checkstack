import { createRuleGatedAccessResolver, notificationFollowExtensionPoint, notificationResourceAccessExtensionPoint } from "@checkstack/notification-backend-api";
import { hostServices } from "@checkstack/backend-api/host";
import { AuthApi } from "@checkstack/auth-common";
import * as schema from "./schema";
import type { SafeDatabase } from "@checkstack/backend-api";
import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import {
  satelliteCapabilities,
  satelliteAccess,
  satelliteRoutes,
  satelliteContract,
  pluginMetadata,
  satelliteSettingsPage,
} from "@checkstack/satellite-common";
import { chunk, resolveRoute } from "@checkstack/common";
import { searchProviderExtensionPoint } from "@checkstack/command-backend-api";
import {
  ScriptPackagesApi,
  scriptPackagesChangedHook,
  sandboxPolicyChangedHook,
} from "@checkstack/script-packages-common";
import { resolveSatelliteRunSecrets } from "./run-secret-resolver";
import { satelliteCheckBridgeExtensionPoint } from "@checkstack/satellite-backend-api/host";
import { SatelliteCheckBridgeHost } from "./check-bridge";
import { SatelliteService } from "./service";
import { createSatelliteRouter } from "./router";
import { createSatelliteFollowResourceSync } from "./follow-resource-sync";
import { createSatelliteLivenessCache } from "./liveness-cache";
import { HeartbeatMonitor } from "./heartbeat-monitor";
import { SatelliteWsHandler } from "./satellite-ws-handler";
import { ConfigRelay } from "./config-relay";
import { entityKindExtensionPoint } from "@checkstack/gitops-backend-api";
import { registerSatelliteGitOpsKinds } from "./satellite-gitops-kinds";
import { entityExtensionPoint, withEntityWrite, type EntityHandle } from "@checkstack/automation-backend-api";
import {
  createSatelliteConnectionRead,
  satelliteChangeToPayload,
  satelliteConnectionEntity,
  type SatelliteConnectionState,
} from "./entity";
import { satelliteTriggers } from "./automations";
import { buildSatelliteProblemDispatch, satelliteProblemReport } from "./problems";
import { problemKindExtensionPoint } from "@checkstack/problems-backend-api";
import {
  NotificationApi,
  targetToRegistration,
} from "@checkstack/notification-common";
import {
  satelliteAlertType,
  satelliteOfflineProblem,
  satelliteTarget,
} from "@checkstack/satellite-common";
import { satelliteCapabilityExtensionPoint } from "@checkstack/satellite-backend-api";
import { SatelliteCapabilityRegistryImpl } from "./capability-registry";
import { satelliteHooks } from "@checkstack/satellite-common";
import { createConnectionMirror } from "./connection-mirror";
import {
  satelliteCapabilityConfigChangedHook,
  satelliteAccessRevokedHook,
  satelliteTestRunRequestedHook,
  type SatelliteAccessRevoked,
} from "./internal-hooks";
import {
  createSatelliteLifecycle,
  type SatelliteRemovedEmission,
} from "./satellite-lifecycle";
import { createScopedCache } from "@checkstack/cache-api";
import { createSatelliteTestRunRouter } from "./test-run-router";
import { heartbeatCheckJob } from "./jobs";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerCapabilities(Object.values(satelliteCapabilities));

    // ─── Satellite capability extension point (dependency inversion) ─────
    // satellite-backend OWNS the telemetry/capability contract; domain plugins
    // (logstream / metricstream) CONTRIBUTE handlers by kind. Registration is
    // buffered here (register phase) so load order does not matter; the WS
    // handler + the broadcast config-change relay are wired in
    // afterPluginsReady. See capability-registry.ts.
    const capabilityRegistry = new SatelliteCapabilityRegistryImpl();
    env.registerExtensionPoint({
      ref: satelliteCapabilityExtensionPoint,
      create: ({ plugin }) => capabilityRegistry.forOwner({ plugin }),
    });

    // ─── Satellite check bridge (dependency inversion) ───────────────────
    // satellite-backend OWNS the bridge contract (assignments out, results in,
    // config secrets on request) as a SINGLE-OWNER extension point; the plugin
    // that owns health checks CONTRIBUTES the implementation. Satellite never
    // imports it. See check-bridge.ts.
    const checkBridge = new SatelliteCheckBridgeHost();
    env.registerExtensionPoint({
      ref: satelliteCheckBridgeExtensionPoint,
      create: ({ plugin }) =>
      checkBridge.forOwner({ pluginId: plugin.pluginId }),
    }
    );

    // Created once in init; reused by the WS handler + heartbeat monitor.
    env.registerInit({
      clients: {
        notification: NotificationApi,
        scriptPackages: ScriptPackagesApi,
        auth: AuthApi,
      },
      schema,
      deps: {
        logger: coreServices.logger,
        rpc: coreServices.rpc,
        signalService: coreServices.signalService,
        cacheManager: coreServices.cacheManager,
        wsRegistry: hostServices.wsRegistry,
        secrets: coreServices.secrets,
        platformInfo: coreServices.platformInfo,
      },
      init: async ({
        clients: { notification: notificationClient, auth: authClient },
        logger,
        platformInfo,
        database,
        rpc,
        signalService,
        cacheManager,
      }) => {
        // ─── Problems: "Satellite offline" ──────────────────────────────────
        // The heartbeat-lost edge reports `bad`, a reconnect reports `clear`;
        // the problems platform owns the lifecycle (recovery time, flapping)
        // and calls `notify` from its outbox for the messages that are due.
        // Registered in init: contributions are not allowed from register().
        const offlineProblems = env
          .getExtensionPoint(problemKindExtensionPoint)
          .register({ kind: satelliteOfflineProblem,
            notify: async (context) => {
              await notificationClient.notifyFollowers(
                buildSatelliteProblemDispatch({ context }),
              );
            },
          });
        // Declare the followable satellite target and the connectivity alert
        // type: notifyFollowers rejects an alert type no plugin registered, so
        // without this every connected / offline notification is dropped.
        const follows = env.getExtensionPoint(notificationFollowExtensionPoint);
        follows.registerTarget(satelliteTarget);
        follows.registerAlertType(satelliteAlertType);
        // Satellites carry no per-object grants: a person reads their
        // notifications with the satellite read rule; a team channel only
        // while a current manager of the team holds it.
        env.getExtensionPoint(notificationResourceAccessExtensionPoint).register(
          createRuleGatedAccessResolver({
            targetTypeIds: [satelliteTarget.id],
            readRule: satelliteAccess.satellite.read,
            authClient,
          }),
        );
        // ─── Automation Platform: reactive connection entity ─────────────
        // Satellite connection state is the `satellite-connection` entity
        // (reactive automation engine §10.6, §9.1), PLUGIN-BACKED (Model B) and
        // COMPUTE-ON-READ: its `status` is DERIVED on read from the DURABLE, shared
        // `satellites.lastHeartbeatAt` column (the single liveness source of truth,
        // same as the admin list), and `lastConnectionEvent` is the only extra
        // durable column (the deriver's event discriminator). There is NO stored
        // status copy and NO framework `entity_state` mirror, so EVERY pod computes
        // the same state AND a stale row self-heals to offline once the heartbeat
        // ages out (this fixes the horizontal-scaling bug twice: the old in-memory
        // map made pod A's satellite invisible to pod B, and the prior fix's stored
        // status got stuck `online` after a pod crash because the heartbeat-lost
        // EDGE was detected pod-locally). The three lifecycle sites (connect /
        // disconnect / heartbeat-lost) write the liveness inputs through
        // `handle.mutate`, and the framework records full transition HISTORY in
        // `entity_transitions`.
        //
        // The `satellite.connected` / `.disconnected` / `.heartbeat_lost` trigger
        // events are DERIVED from its changes (no hook-backed triggers). The
        // ENTITY-DRIVEN triggers below stay registered so they remain in the
        // editor's trigger catalog + payload-introspectable, and a `toPayload`
        // mapper makes the runtime `trigger.payload` match their `payloadSchema`
        // (mirroring incident / catalog / dependency / healthcheck).
        const entity = env.getExtensionPoint(entityExtensionPoint);
        entity.declareNonReactiveState({
          table: "satellites",
          reason: "bookkeeping",
          note: "lastHeartbeatAt is the raw liveness timestamp; the connection status is computed from it on read.",
        });
        logger.debug("🛰️ Initializing Satellite Backend...");

        // ONE service instance for the whole plugin: the follow-resource sync
        // is attached to it in afterPluginsReady, so router / GitOps writes
        // keep the notification resources in step too.
        const service = new SatelliteService(
          database as SafeDatabase<typeof schema>,
        );

        // `satellite.removed` can only be emitted once hooks are available
        // (afterPluginsReady binds it). Deletes cannot happen before then: the
        // RPC server and GitOps syncs start after every plugin is ready.
        let emitSatelliteRemoved:
          | ((input: SatelliteRemovedEmission) => Promise<void>)
          | undefined;
        let emitAccessRevoked:
          | ((payload: SatelliteAccessRevoked) => Promise<void>)
          | undefined;

        // The ONE write path for satellites, shared by the RPC router and
        // the GitOps kind so their side effects cannot diverge.
        const lifecycle = createSatelliteLifecycle({
          service,
          signalService,
          logger,
          emitAccessRevoked: async (payload) => {
            await emitAccessRevoked?.(payload);
          },
          emitRemoved: async ({ satelliteId, tx }) => {
            if (!emitSatelliteRemoved) {
              logger.warn(
                `satellite.removed for ${satelliteId} not emitted: hooks are not ready yet`,
              );
              return;
            }
            await emitSatelliteRemoved({ satelliteId, tx });
          },
        });

        // ─── GitOps Entity Kind Registration ─────────────────────────────
        const kindRegistry = env.getExtensionPoint(entityKindExtensionPoint);
        registerSatelliteGitOpsKinds({
          kindRegistry,
          getLifecycle: () => lifecycle,
        });

        // Declare the reactive `satellite-connection` entity once. PLUGIN-
        // BACKED, COMPUTE-ON-READ: `read` computes status from the durable
        // `satellites.lastHeartbeatAt` (+ reads `lastConnectionEvent`) via the
        // service (the source of truth — no stored status copy, no
        // `entity_state` mirror, globally consistent from any pod). The handle
        // is the only typed path that drives connection-state changes (reactive
        // automation engine §4.2); it is reused by the WS handler + heartbeat
        // monitor wired in afterPluginsReady.
        const satelliteEntityHandle: EntityHandle<SatelliteConnectionState> =
          entity.defineEntity({
          ...satelliteConnectionEntity,
          read: createSatelliteConnectionRead(service),
          triggers: satelliteTriggers,
          toPayload: satelliteChangeToPayload,
        });

        const router = createSatelliteRouter({
          service,
          lifecycle,
          livenessCache: createSatelliteLivenessCache({ cacheManager }),
          platformInfo,
          capabilities: capabilityRegistry,
        });
        rpc.registerRouter({ router, contract: satelliteContract });

        // Register the "Satellites" navigation command in the command palette
        // so the sidebar destination is reachable from Cmd+K. Gated on manage
        // (the page is entirely manage-gated, mirroring the nav entry).
        env.getExtensionPoint(searchProviderExtensionPoint).register({
          settings: { pages: [satelliteSettingsPage] },
          commands: [
            {
              id: "list",
              label: "Satellites",
              subtitle: "View and manage satellite agents",
              icon: "Satellite",
              route: resolveRoute(satelliteRoutes.routes.list),
              gate: { anyRule: [satelliteAccess.satellite.manage] },
            },
          ],
        });

        logger.debug("✅ Satellite Backend initialized.");
        return {
          satelliteEntityHandle,
          offlineProblems,
          service,
          bindSatelliteRemovedEmitter: (
            emit: (input: SatelliteRemovedEmission) => Promise<void>,
          ) => {
            emitSatelliteRemoved = emit;
          },
          bindAccessRevokedEmitter: (
            emit: (payload: SatelliteAccessRevoked) => Promise<void>,
          ) => {
            emitAccessRevoked = emit;
          },
        };
      },
      afterPluginsReady: async ({ clients: { notification: notificationClient, scriptPackages: scriptPackagesClient },
        initResult,
        logger,
        signalService,
        wsRegistry,
        secrets,
        cacheManager,
        onHook,
        emitHook,
      }) => {
        const { resolver: secretResolver } = secrets;
        const {
          satelliteEntityHandle,
          offlineProblems,
          service,
          bindSatelliteRemovedEmitter,
          bindAccessRevokedEmitter,
        } = initResult;
        bindSatelliteRemovedEmitter(({ satelliteId, tx }) =>
          emitHook({
            hook: satelliteHooks.satelliteRemoved,
            payload: { satelliteId },
            tx,
          }),
        );

        // A consumer of the durable hook, so a failed cleanup is tried again.
        onHook({
          hook: satelliteHooks.satelliteRemoved,
          listener: async ({ satelliteId }) => {
            await offlineProblems.deleteForSubject({ satelliteId });
          },
          options: {
            mode: "work-queue",
            workerGroup: "satellite-problems",
            // Cleaning up is worth doing however late.
            staleAfterSeconds: "never",
          },
        });
        bindAccessRevokedEmitter((payload) =>
          emitHook({ hook: satelliteAccessRevokedHook, payload }),
        );

        // Wire ConfigRelay to the contributed health-check bridge
        const configRelay = new ConfigRelay(async () => ({
          getAssignmentsForSatellite: async (satelliteId: string) =>
            checkBridge.getAssignmentsForSatellite({ satelliteId }),
        }));

        // Wire result handler — ingests satellite results into healthcheck-backend
        // Declared before the WS handler because its `mirror` closure notifies
        // on recovery. The closure only runs after a connection, so ordering is
        // not a correctness issue - but reading a `const` declared 150 lines
        // below the closure that captures it is needlessly hard to verify.

        // "Test now" on a satellite location: routed across pods through the
        // SHARED cache + a broadcast hook (see test-run-router.ts).
        const testRunRouter = createSatelliteTestRunRouter({
          cache: createScopedCache({
            pluginId: pluginMetadata.pluginId,
            provider: cacheManager.getProvider(),
          }),
          emitRequest: (input) =>
            emitHook({ hook: satelliteTestRunRequestedHook, payload: input }),
        });

        const wsHandler = new SatelliteWsHandler(
          service,
          configRelay,
          {
            handleResult: async ({ satelliteId, sourceLabel, result }) => {
              await checkBridge.ingestResult({
                satelliteId,
                sourceLabel,
                result,
              });
              logger.debug(
                `Ingested result from satellite ${satelliteId} (${sourceLabel}): ` +
                  `config=${result.configId} status=${result.status}`,
              );
            },
          },
          logger,
          createConnectionMirror({
            signalService,
            logger,
            // Drive connect/disconnect through `handle.mutate` (Model B):
            // `apply` UPDATEs the satellite row's durable liveness columns
            // (`lastHeartbeatAt` + `lastConnectionEvent`) — the globally-
            // readable source of truth — and returns the view (status COMPUTED
            // from `lastHeartbeatAt`). The framework snapshots `prev` via
            // `read`, records the transition (durable history), and emits the
            // change; the deriver re-fires the equivalent trigger events.
            write: async ({ satelliteId, lastEvent, lastHeartbeatAt, connectionId }) => {
              await withEntityWrite({
                handle: satelliteEntityHandle,
                id: satelliteId,
                apply: () =>
                  service.applyConnectionState({
                    satelliteId,
                    lastEvent,
                    lastHeartbeatAt,
                    connectionId,
                  }),
              });
            },
            onConnected: async ({ satelliteId, lastHeartbeatAt }) => {
              // A reconnect clears its "Satellite offline" problem (a clear with
              // nothing open is a no-op, so a routine redeploy notifies nobody).
              // Best-effort: a failed report must never fail the connection.
              try {
                const satellite = await service.getSatellite(satelliteId);
                if (satellite) {
                  await offlineProblems.report(
                    satelliteProblemReport({
                      satelliteId,
                      name: satellite.name,
                      region: satellite.region,
                      lastHeartbeatAt: lastHeartbeatAt ?? null,
                      condition: "clear",
                      observedAt: new Date(),
                    }),
                  );
                }
              } catch (error) {
                logger.debug(
                  `Failed to clear the offline problem of satellite ${satelliteId}: ${String(error)}`,
                );
              }
            },
          }),
          {
            // Script-package distribution: carry the desired lockfile hash in
            // assignment payloads + persist per-satellite reconcile state.
            // Satellites pull blobs from CORE (getManifest/downloadBlob),
            // never the registry.
            getDesiredLockfileHash: async () => {
              const state = await scriptPackagesClient.getInstallState();
              return state.lockfileHash;
            },
            reportSyncState: async (input) => {
              await scriptPackagesClient.reportSatelliteSyncState(input);
            },
            getManifest: ({ lockfileHash }) =>
              scriptPackagesClient.getManifest({ lockfileHash }),
            getBlobBase64: async ({ integrity }) => {
              try {
                const res = await scriptPackagesClient.downloadBlob({ integrity });
                return res.data;
              } catch {
                return null;
              }
            },
          },
          {
            // JIT secret delivery: resolve a collector's declared secretEnv
            // (read from the satellite's own assignment) via the central
            // resolver. Values are returned over the WS channel per-run and
            // never persisted.
            resolveRunSecrets: async ({ satelliteId, configId, collectorId }) =>
              resolveSatelliteRunSecrets({
                satelliteId,
                configId,
                collectorId,
                getAssignedCheck: (input) =>
                  checkBridge.getAssignedCheck(input),
                resolver: secretResolver,
              }),
            // JIT config-secret delivery: resolve the `x-secret` fields of the
            // satellite's own assignment (markers / references) to values.
            resolveConfigSecrets: async ({ satelliteId, configId }) =>
              checkBridge.resolveConfigSecrets({ satelliteId, configId }),
          },
          {
            // Global sandbox-policy relay: carry the resolved cluster-wide
            // policy in the `authenticated` payload so a satellite enforces it
            // from its first run, and push it on change. A satellite stays
            // FAIL-CLOSED (deny egress) until this first relay arrives, so a
            // read failure here can never loosen its sandbox.
            getCurrentPolicy: async () => {
              return scriptPackagesClient.getSandboxPolicy();
            },
          },
          // Telemetry / capability routing: buffered handler registry from the
          // register phase. Routes telemetry_batch / capability_status by kind
          // and builds capability_config; entirely off the health-result path.
          capabilityRegistry,
          testRunRouter,
        );

        // Register satellite WebSocket endpoint via the scoped WS registry
        // pluginId "satellite" is auto-prefixed → available at /api/ws/satellite
        wsRegistry.register("/", wsHandler);
        // Runs BEFORE the request drain and the dependents' flushes: satellites
        // get a 1001 close frame (they reconnect to another pod), and message
        // handlers still running (results, forwarded telemetry) finish before
        // the plugins that consume them flush. Idempotent.
        env.registerShutdownHook({
          name: "close-satellite-connections",
          phase: "quiesce",
          timeoutMs: 5000,
          run: ({ signal }) => wsHandler.shutdown({ signal }),
        });
        logger.debug("✅ Satellite WebSocket endpoint registered at /api/ws/satellite");

        // Register the satellite notification target (idempotent; also on the
        // follow extension point) + seed its resources, so a user can follow a
        // specific satellite's connectivity. Best-effort and never fatal: a
        // satellite that cannot be followed is far less bad than a satellite
        // plugin that refuses to boot.
        service.setFollowResourceSync(
          createSatelliteFollowResourceSync({ notificationClient, logger }),
        );
        try {
          await notificationClient.registerNotificationTarget(
            targetToRegistration(satelliteTarget),
          );
          const existing = await service.listSatellites();
          // One call takes at most 1000 resources.
          for (const part of chunk({ items: existing, size: 1000 })) {
            await notificationClient.upsertNotificationResources({
              targetTypeId: satelliteTarget.id,
              resources: part.map((sat) => ({
                resourceKey: sat.id,
                displayLabel: sat.name,
              })),
            });
          }
        } catch (error) {
          logger.debug(
            `Failed to bootstrap satellite notification target: ${String(error)}`,
          );
        }

        // Setup heartbeat monitor
        const heartbeatMonitor = new HeartbeatMonitor(
          service,
          signalService,
          logger,
          {
            // Drive the online → offline (heartbeat-lost) edge through
            // `handle.mutate`. `apply` flips ONLY `lastConnectionEvent` to
            // `"heartbeat_lost"` (the aged `lastHeartbeatAt` is left untouched —
            // it is what made the computed status `offline`). The framework
            // records the transition (durable history) and the deriver re-fires
            // `satellite.heartbeat_lost`. The mutate is idempotent: once
            // `lastConnectionEvent === "heartbeat_lost"`, the monitor's
            // predicate is false and re-runs (on any pod) are no-ops. This is
            // the durable, any-pod offline-on-timeout backstop: a pod that dies
            // without flipping its satellites to offline leaves a stale state
            // only until ANY pod's monitor observes the heartbeat timeout.
            mirror: async (satelliteId) => {
              await withEntityWrite({
                handle: satelliteEntityHandle,
                id: satelliteId,
                apply: () =>
                  service.applyConnectionState({
                    satelliteId,
                    lastEvent: "heartbeat_lost",
                  }),
              });
            },
          },
          {
            // A satellite going quiet is the one connectivity event an operator
            // must not miss: the checks it runs simply stop producing results,
            // so without this the failure is visible only as a flat graph.
            notifyOffline: async ({ satelliteId, name, region, lastHeartbeatAt }) => {
              await offlineProblems.report(
                satelliteProblemReport({
                  satelliteId,
                  name,
                  region,
                  lastHeartbeatAt,
                  condition: "bad",
                  observedAt: new Date(),
                }),
              );
            },
          },
        );

        // Check heartbeats at the same interval as the heartbeat itself.
        env.registerJob({
          ...heartbeatCheckJob,
          run: async () => {
            await heartbeatMonitor.checkHeartbeats();
          },
        });

        // Push config to connected satellites on assignment changes
        // (the health-check plugin calls `notifyAssignmentsChanged` when its
        // assignments change; satellite does not know where they come from).
        checkBridge.bindAssignmentPusher(() =>
          wsHandler.pushConfigUpdateToAll(),
        );

        // A replaced token or a deleted satellite ends its open connections,
        // whichever pod holds them.
        onHook({
          hook: satelliteAccessRevokedHook,
          listener: async (payload) => {
            wsHandler.revokeAccess(payload);
          },
          options: { mode: "broadcast" },
        });

        // Deliver a test run when THIS pod holds the satellite's socket; every
        // pod receives the hook (broadcast), the others ignore it.
        checkBridge.bindTestRunner((input) => testRunRouter.request(input));
        onHook({
          hook: satelliteTestRunRequestedHook,
          listener: async ({ correlationId, satelliteId }) => {
            await testRunRouter.deliver({
              correlationId,
              satelliteId,
              isConnectedHere: (id) => wsHandler.isConnectedHere(id),
              send: (id, message) => wsHandler.sendTestRun(id, message),
            });
          },
          options: { mode: "broadcast" },
        });

        // Fan the script-packages.changed broadcast out to THIS instance's
        // connected satellites. Every core instance subscribes in broadcast
        // mode, so each pushes to its own satellites; offline satellites
        // converge via the assignment-carried lockfile hash on reconnect.
        onHook({
          hook: scriptPackagesChangedHook,
          listener: async ({ lockfileHash }) => {
            wsHandler.pushRefreshScriptPackagesToAll(lockfileHash);
          },
          options: { mode: "broadcast" },
        });

        // Fan the global sandbox-policy change out to THIS instance's connected
        // satellites (push-on-change relay). Broadcast mode so every core pod
        // pushes to its own satellites; offline satellites converge via the
        // policy carried in `authenticated` on reconnect.
        onHook({
          hook: sandboxPolicyChangedHook,
          listener: async ({ policy }) => {
            wsHandler.pushSandboxPolicyToAll(policy);
          },
          options: { mode: "broadcast" },
        });

        // Capability-config relay: a domain plugin's
        // `notifyCapabilityConfigChanged` emits this domain event; every pod
        // receives it (broadcast) and re-pushes `capability_config` to its OWN
        // connected satellites (mirrors the sandbox-policy relay above). The
        // config is rebuilt fresh from the domain plugin's durable tables, so a
        // missed event self-heals on the next connect.
        capabilityRegistry.bindConfigChangeEmitter((input) => {
          void emitHook({
            hook: satelliteCapabilityConfigChangedHook,
            payload: input,
          });
        });
        onHook({
          hook: satelliteCapabilityConfigChangedHook,
          listener: async (input) => {
            await wsHandler.pushCapabilityConfig(input);
          },
          options: { mode: "broadcast" },
        });

        logger.debug("✅ Satellite Backend afterPluginsReady complete.");
      },
    });
  },
});
