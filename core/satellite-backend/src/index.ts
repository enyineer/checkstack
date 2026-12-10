import * as schema from "./schema";
import type { SafeDatabase } from "@checkstack/backend-api";
import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import {
  satelliteCapabilities,
  satelliteAccess,
  satelliteRoutes,
  satelliteContract,
  pluginMetadata,
  HEARTBEAT_INTERVAL_MS,
  satelliteSettingsPage,
} from "@checkstack/satellite-common";
import { resolveRoute } from "@checkstack/common";
import { searchProviderExtensionPoint } from "@checkstack/command-backend";
import { ScriptPackagesApi } from "@checkstack/script-packages-common";
import {
  scriptPackagesChangedHook,
  sandboxPolicyChangedHook,
} from "@checkstack/script-packages-backend";
import { secretResolverRef } from "@checkstack/secrets-backend";
import { resolveSatelliteRunSecrets } from "./run-secret-resolver";
import {
  SatelliteCheckBridgeRegistryImpl,
  satelliteCheckBridgeExtensionPoint,
} from "./check-bridge";
import { SatelliteService } from "./service";
import { createSatelliteRouter } from "./router";
import { createSatelliteLivenessCache } from "./liveness-cache";
import { HeartbeatMonitor } from "./heartbeat-monitor";
import { SatelliteWsHandler } from "./satellite-ws-handler";
import { ConfigRelay } from "./config-relay";
import { entityKindExtensionPoint } from "@checkstack/gitops-backend";
import { registerSatelliteGitOpsKinds } from "./satellite-gitops-kinds";
import {
  automationTriggerExtensionPoint,
  entityExtensionPoint,
  withEntityWrite,
  type EntityHandle,
} from "@checkstack/automation-backend";
import {
  SATELLITE_CONNECTION_ENTITY_KIND,
  createSatelliteConnectionRead,
  deriveSatelliteConnectionEvents,
  satelliteChangeToPayload,
  satelliteConnectionStateSchema,
  type SatelliteConnectionState,
} from "./entity";
import { satelliteTriggers } from "./automations";
import { buildSatelliteConnectionNotification } from "./connection-notifications";
import {
  NotificationApi,
  targetToRegistration,
} from "@checkstack/notification-common";
import {
  createSatelliteSubject,
  satelliteConnectionSubscription,
  satelliteTarget,
} from "@checkstack/satellite-common";
import {
  SatelliteCapabilityRegistryImpl,
  satelliteCapabilityExtensionPoint,
} from "./capability-registry";
import { satelliteCapabilityConfigChangedHook } from "./hooks";

// Queue and job constants
const HEARTBEAT_QUEUE = "satellite-heartbeat";
const HEARTBEAT_JOB_ID = "satellite-heartbeat-check";
const HEARTBEAT_WORKER_GROUP = "satellite-heartbeat-worker";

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
    env.registerExtensionPoint(satelliteCapabilityExtensionPoint, ({ plugin }) => ({
      registerCapability: (handler) =>
        capabilityRegistry.registerCapability({ handler, plugin }),
      notifyCapabilityConfigChanged: (input) =>
        capabilityRegistry.notifyCapabilityConfigChanged(input),
    }));

    // ─── Satellite check bridge (dependency inversion) ───────────────────
    // satellite-backend OWNS the health-check bridge contract (assignments out,
    // results in, config secrets on request); the plugin that owns health
    // checks CONTRIBUTES the implementation. Satellite never imports it. See
    // check-bridge.ts.
    const checkBridge = new SatelliteCheckBridgeRegistryImpl();
    env.registerExtensionPoint(satelliteCheckBridgeExtensionPoint, () => checkBridge);
    // Created once in init; reused by the WS handler + heartbeat monitor.
    let satelliteEntityHandle: EntityHandle<SatelliteConnectionState>;

    // ─── GitOps Entity Kind Registration ─────────────────────────────
    let gitopsService: SatelliteService | undefined;

    env.registerInit({
      schema,
      deps: {
        logger: coreServices.logger,
        rpc: coreServices.rpc,
        rpcClient: coreServices.rpcClient,
        signalService: coreServices.signalService,
        queueManager: coreServices.queueManager,
        cacheManager: coreServices.cacheManager,
        wsRegistry: coreServices.wsRegistry,
        secretResolver: secretResolverRef,
      },
      init: async ({ logger, database, rpc, signalService, cacheManager }) => {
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
        const automationTriggers = env.getExtensionPoint(
          automationTriggerExtensionPoint,
        );
        for (const trigger of satelliteTriggers) {
          automationTriggers.registerTrigger(trigger);
        }

        const entity = env.getExtensionPoint(entityExtensionPoint);
        entity.registerChangeDeriver({
          kind: SATELLITE_CONNECTION_ENTITY_KIND,
          derive: deriveSatelliteConnectionEvents,
          toPayload: satelliteChangeToPayload,
        });
        entity.declareNonReactiveState({
          table: "satellites",
          reason: "bookkeeping",
          note: "lastHeartbeatAt is the raw liveness timestamp; the satellite-connection entity's reactive status is computed from it on read.",
        });
        const kindRegistry = env.getExtensionPoint(entityKindExtensionPoint);
        registerSatelliteGitOpsKinds({
          kindRegistry,
          getService: () => {
            if (!gitopsService) throw new Error("SatelliteService not initialized");
            return gitopsService;
          },
        });

        logger.debug("🛰️ Initializing Satellite Backend...");

        const service = new SatelliteService(
          database as SafeDatabase<typeof schema>,
        );
        gitopsService = service;

        // Declare the reactive `satellite-connection` entity once. PLUGIN-
        // BACKED, COMPUTE-ON-READ: `read` computes status from the durable
        // `satellites.lastHeartbeatAt` (+ reads `lastConnectionEvent`) via the
        // service (the source of truth — no stored status copy, no
        // `entity_state` mirror, globally consistent from any pod). The handle
        // is the only typed path that drives connection-state changes (reactive
        // automation engine §4.2); it is reused by the WS handler + heartbeat
        // monitor wired in afterPluginsReady.
        satelliteEntityHandle = entity.defineEntity({
          kind: SATELLITE_CONNECTION_ENTITY_KIND,
          state: satelliteConnectionStateSchema,
          read: createSatelliteConnectionRead(service),
        });

        const router = createSatelliteRouter({
          service,
          signalService,
          logger,
          livenessCache: createSatelliteLivenessCache({ cacheManager }),
        });
        rpc.registerRouter(router, satelliteContract);

        // Register the "Satellites" navigation command in the command palette
        // so the sidebar destination is reachable from Cmd+K. Gated on manage
        // (the page is entirely manage-gated, mirroring the nav entry).
        env.getExtensionPoint(searchProviderExtensionPoint).registerSearchProvider({
          settings: { pages: [satelliteSettingsPage] },
          commands: [
            {
              id: "list",
              title: "Satellites",
              subtitle: "View and manage satellite agents",
              iconName: "Satellite",
              route: resolveRoute(satelliteRoutes.routes.list),
              requiredAccessRules: [satelliteAccess.satellite.manage],
            },
          ],
        });

        logger.debug("✅ Satellite Backend initialized.");
      },
      afterPluginsReady: async ({
        database,
        queueManager,
        logger,
        signalService,
        wsRegistry,
        rpcClient,
        secretResolver,
        onHook,
        emitHook,
      }) => {
        const service = new SatelliteService(
          database as SafeDatabase<typeof schema>,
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
        const notificationClient = rpcClient.forPlugin(NotificationApi);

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
          {
            // Drive connect/disconnect through `handle.mutate` (Model B):
            // `apply` UPDATEs the satellite row's durable liveness columns
            // (`lastHeartbeatAt` + `lastConnectionEvent`) — the globally-
            // readable source of truth — and returns the view (status COMPUTED
            // from `lastHeartbeatAt`). The framework snapshots `prev` via
            // `read`, records the transition (durable history), and emits the
            // change; the deriver re-fires the equivalent trigger events.
            mirror: async ({ satelliteId, lastEvent, lastHeartbeatAt }) => {
              // Snapshot liveness BEFORE the write so a RECOVERY can be told
              // apart from a routine reconnect. Only a satellite that was
              // actually offline produces a "back online" notification -
              // otherwise every redeploy would notify subscribers about a
              // satellite that was never missed.
              const before =
                lastEvent === "connected"
                  ? await service.getSatellite(satelliteId)
                  : undefined;

              await withEntityWrite({
                handle: satelliteEntityHandle,
                id: satelliteId,
                apply: () =>
                  service.applyConnectionState({
                    satelliteId,
                    lastEvent,
                    lastHeartbeatAt,
                  }),
              });

              if (before?.status !== "offline") return;

              // Best-effort: a failed recovery notice must never surface as a
              // failed connection.
              try {
                const notification = buildSatelliteConnectionNotification({
                  event: "connected",
                  satelliteId,
                  name: before.name,
                  region: before.region,
                });
                await notificationClient.notifyForSubscription({
                  specId: satelliteConnectionSubscription.specId,
                  resourceKeys: [satelliteId],
                  subjects: [
                    createSatelliteSubject({
                      id: satelliteId,
                      name: before.name,
                      url: resolveRoute(satelliteRoutes.routes.list),
                    }),
                  ],
                  ...notification,
                });
              } catch (error) {
                logger.debug(
                  `Failed to notify satellite recovery for ${satelliteId}: ${String(error)}`,
                );
              }
            },
          },
          {
            // Script-package distribution: carry the desired lockfile hash in
            // assignment payloads + persist per-satellite reconcile state.
            // Satellites pull blobs from CORE (getManifest/downloadBlob),
            // never the registry.
            getDesiredLockfileHash: async () => {
              const spClient = rpcClient.forPlugin(ScriptPackagesApi);
              const state = await spClient.getInstallState();
              return state.lockfileHash;
            },
            reportSyncState: async (input) => {
              const spClient = rpcClient.forPlugin(ScriptPackagesApi);
              await spClient.reportSatelliteSyncState(input);
            },
            getManifest: async ({ lockfileHash }) => {
              const spClient = rpcClient.forPlugin(ScriptPackagesApi);
              const res = await spClient.getManifest({ lockfileHash });
              return res.entries;
            },
            getBlobBase64: async ({ integrity }) => {
              const spClient = rpcClient.forPlugin(ScriptPackagesApi);
              try {
                const res = await spClient.downloadBlob({ integrity });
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
                getAssignmentsForSatellite: (id) =>
                  configRelay.getAssignmentsForSatellite(id),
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
              const spClient = rpcClient.forPlugin(ScriptPackagesApi);
              return spClient.getSandboxPolicy();
            },
          },
          // Telemetry / capability routing: buffered handler registry from the
          // register phase. Routes telemetry_batch / capability_status by kind
          // and builds capability_config; entirely off the health-result path.
          capabilityRegistry,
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

        // Register the satellite notification target + seed its resources, so a
        // user can subscribe to a specific satellite's connectivity. Best-effort
        // and never fatal: a satellite that cannot be subscribed to is far less
        // bad than a satellite plugin that refuses to boot.
        try {
          await notificationClient.registerNotificationTarget(
            targetToRegistration(satelliteTarget),
          );
          const existing = await service.listSatellites();
          if (existing.length > 0) {
            await notificationClient.upsertNotificationResources({
              targetTypeId: satelliteTarget.targetTypeId,
              resources: existing.map((sat) => ({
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
            notifyOffline: async ({ satelliteId, name, region }) => {
              const notification = buildSatelliteConnectionNotification({
                event: "heartbeat_lost",
                satelliteId,
                name,
                region,
              });
              await notificationClient.notifyForSubscription({
                specId: satelliteConnectionSubscription.specId,
                resourceKeys: [satelliteId],
                subjects: [
                  createSatelliteSubject({
                    id: satelliteId,
                    name,
                    url: resolveRoute(satelliteRoutes.routes.list),
                  }),
                ],
                ...notification,
              });
            },
          },
        );

        const queue = queueManager.getQueue<Record<string, never>>(
          HEARTBEAT_QUEUE,
        );

        // Subscribe to heartbeat check jobs
        await queue.consume(
          async () => {
            await heartbeatMonitor.checkHeartbeats();
          },
          {
            consumerGroup: HEARTBEAT_WORKER_GROUP,
            maxRetries: 0,
          },
        );

        // Schedule heartbeat check at the same interval as the heartbeat itself
        const intervalSeconds = Math.round(HEARTBEAT_INTERVAL_MS / 1000);
        await queue.scheduleRecurring(
          {},
          {
            jobId: HEARTBEAT_JOB_ID,
            intervalSeconds,
          },
        );

        logger.debug(
          `✅ Satellite heartbeat monitor scheduled (every ${intervalSeconds}s).`,
        );

        // Push config to connected satellites on assignment changes
        // (the health-check plugin calls `notifyAssignmentsChanged` when its
        // assignments change; satellite does not know where they come from).
        checkBridge.bindAssignmentPusher(() =>
          wsHandler.pushConfigUpdateToAll(),
        );

        // Fan the script-packages.changed broadcast out to THIS instance's
        // connected satellites. Every core instance subscribes in broadcast
        // mode, so each pushes to its own satellites; offline satellites
        // converge via the assignment-carried lockfile hash on reconnect.
        onHook(
          scriptPackagesChangedHook,
          async ({ lockfileHash }) => {
            wsHandler.pushRefreshScriptPackagesToAll(lockfileHash);
          },
          { mode: "broadcast" },
        );

        // Fan the global sandbox-policy change out to THIS instance's connected
        // satellites (push-on-change relay). Broadcast mode so every core pod
        // pushes to its own satellites; offline satellites converge via the
        // policy carried in `authenticated` on reconnect.
        onHook(
          sandboxPolicyChangedHook,
          async ({ policy }) => {
            wsHandler.pushSandboxPolicyToAll(policy);
          },
          { mode: "broadcast" },
        );

        // Capability-config relay: a domain plugin's
        // `notifyCapabilityConfigChanged` emits this domain event; every pod
        // receives it (broadcast) and re-pushes `capability_config` to its OWN
        // connected satellites (mirrors the sandbox-policy relay above). The
        // config is rebuilt fresh from the domain plugin's durable tables, so a
        // missed event self-heals on the next connect.
        capabilityRegistry.bindConfigChangeEmitter((input) => {
          void emitHook(satelliteCapabilityConfigChangedHook, input);
        });
        onHook(
          satelliteCapabilityConfigChangedHook,
          async (input) => {
            await wsHandler.pushCapabilityConfig(input);
          },
          { mode: "broadcast" },
        );

        logger.debug("✅ Satellite Backend afterPluginsReady complete.");
      },
    });
  },
});

// Re-export hooks for other plugins to use
export { satelliteHooks } from "./hooks";

// Satellite capability extension point: domain plugins (logstream /
// metricstream) import these to contribute telemetry/capability handlers.
export {
  satelliteCapabilityExtensionPoint,
  type SatelliteCapabilityHandler,
  type SatelliteCapabilityRegistry,
} from "./capability-registry";

// Satellite check bridge: the plugin that owns health checks imports these to
// contribute assignments / result ingest / config-secret resolution, so the
// satellite platform never imports a health-check package.
export {
  satelliteCheckBridgeExtensionPoint,
  type SatelliteCheckBridge,
  type SatelliteCheckBridgeRegistry,
  type SatelliteConfigSecrets,
} from "./check-bridge";
