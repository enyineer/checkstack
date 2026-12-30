import { type WebSocketRouteHandler, type WsConnection, type WsConnectionHandlers } from "@checkstack/backend-api/host";

import { countLabel, extractErrorMessage } from "@checkstack/common";
import type { AuthenticatedSatellite, SatelliteService } from "./service";
import type { ConfigRelay } from "./config-relay";
import type { SatelliteConnectionEvent } from "./entity";
import {
  SatelliteToCoreMessageSchema,
  SATELLITE_PROTOCOL_BASELINE,
  SATELLITE_PROTOCOL_VERSION,
  TELEMETRY_DEDUPE_WINDOW,
  TELEMETRY_BUDGET_BYTES_PER_MIN,
  type CoreToSatelliteMessage,
  type ResultMessage,
  type SatelliteAssignment,
  type SatelliteToCoreMessage,
  type SatelliteWithStatus,
  type TelemetryBatchMessage,
  type CapabilityStatusMessage,
  type CapabilitySecretRequestMessage,
  type TestResultMessage,
  type TestRunMessage,
} from "@checkstack/satellite-common";
import type { SandboxPolicy, Logger } from "@checkstack/common";
import type { SatelliteCapabilityHandler } from "@checkstack/satellite-backend-api";
import {
  readCapabilityPayload,
  type SatelliteCapabilityRouter,
} from "./capability-registry";

/**
 * Optional plug-point for driving a satellite connection lifecycle edge into
 * the reactive `satellite-connection` entity (reactive automation engine
 * §10.6). Bound from `afterPluginsReady` where the entity handle is available —
 * when not provided, no entity state is mirrored (graceful no-op in unit tests).
 *
 * The WS handler calls `mirror` at the same connect / disconnect lifecycle
 * points it previously emitted the `satellite.connected` / `.disconnected`
 * hooks; the change-deriver re-fires the equivalent trigger events. The status
 * is COMPUTED on read from `lastHeartbeatAt`, so the sink carries the new
 * heartbeat value for the edge rather than a status: `now` on connect (online),
 * `null` on clean disconnect (offline immediately).
 */
export interface SatelliteConnectionEntitySink {
  mirror: (input: {
    satelliteId: string;
    lastEvent: SatelliteConnectionEvent;
    lastHeartbeatAt: Date | null;
    /**
     * The authenticated socket writing the edge (random per connection). A
     * `disconnected` edge is applied only while it is still the satellite's
     * current connection, so a late close of an old socket on another pod
     * cannot mark a satellite that already reconnected as disconnected.
     */
    connectionId: string;
  }) => Promise<void>;
}

/**
 * Callback for handling health check results received from satellites.
 */
export interface SatelliteResultHandler {
  handleResult(props: {
    satelliteId: string;
    sourceLabel: string;
    result: ResultMessage;
  }): Promise<void>;
}

/**
 * Optional plug-point for script-package distribution to satellites. Wired
 * from `afterPluginsReady` against the script-packages RPC. When absent,
 * satellites simply never receive a `scriptPackagesLockfileHash` or refresh
 * push (graceful no-op on installs without the plugin).
 */
export interface SatelliteScriptPackageSink {
  /** The desired lockfile hash to carry in assignment payloads, or null. */
  getDesiredLockfileHash(): Promise<string | null>;
  /** Persist a satellite's reconcile state for the admin UI. */
  reportSyncState(input: {
    satelliteId: string;
    lockfileHash: string | null;
    status: "pending" | "syncing" | "ready" | "error";
    errorMessage?: string;
  }): Promise<void>;
  /** Manifest entries and lockfile for a lockfile hash. */
  getManifest(input: { lockfileHash: string }): Promise<{
    entries: { name: string; version: string; integrity: string }[];
    bunLock?: string;
    stale?: boolean;
  }>;
  /** One content-addressed blob as base64, or null if not found. */
  getBlobBase64(input: { integrity: string }): Promise<string | null>;
}

/**
 * Optional plug-point for just-in-time secret delivery to satellites.
 * Wired from `afterPluginsReady` against `secretResolverRef`. When absent,
 * a `request_run_secrets` is answered with an error (no secrets available),
 * so a collector that declares `secretEnv` fails clearly rather than
 * running without it.
 *
 * The resolver reads the declared `secretEnv` from the satellite's persisted
 * assignment (the satellite does not choose which secrets), resolves ONLY
 * those refs, and returns the env map. Resolved values are never persisted.
 */
/** Receives `test_result` messages (see `test-run-router.ts`). */
export interface SatelliteTestRunSink {
  complete(input: {
    satelliteId: string;
    message: TestResultMessage;
  }): Promise<boolean>;
}

export interface SatelliteSecretSink {
  resolveRunSecrets(input: {
    satelliteId: string;
    configId: string;
    collectorId: string;
  }): Promise<Record<string, string>>;
  /**
   * Resolve an assignment's CONFIG secrets (`x-secret` strategy/collector
   * config fields holding internal markers or `${{ secrets.* }}`
   * references) to `fieldPath -> value` maps. Same least-privilege model:
   * core reads the satellite's own persisted assignment. Optional for
   * version-skew safety - an older core build simply lacks the method and
   * the handler replies with an error.
   */
  resolveConfigSecrets?(input: {
    satelliteId: string;
    configId: string;
  }): Promise<{
    strategy: Record<string, string>;
    collectors: Record<string, Record<string, string>>;
  }>;
}

/**
 * Optional plug-point for relaying the GLOBAL script-sandbox policy to
 * satellites. Wired from `afterPluginsReady` against the script-packages RPC.
 * When absent, the `authenticated` message omits `sandboxPolicy` (version-skew
 * safe) and the satellite stays FAIL-CLOSED until a policy arrives, so a
 * missing sink can never loosen a satellite's sandbox.
 */
export interface SatelliteSandboxPolicySink {
  /** The current resolved global sandbox policy to relay to satellites. */
  getCurrentPolicy(): Promise<SandboxPolicy>;
}

/**
 * Active satellite connection tracking.
 *
 * `allowedResults` is a per-connection cache of the (configId, systemId,
 * environmentId) runs the satellite is actually assigned. It authorizes inbound
 * `result` messages (a satellite may only report for what it is assigned) and
 * always matches the assignments last sent over this socket. It is pod-local
 * transport bookkeeping (`declareNonReactiveState`): the authoritative
 * assignment set lives in the durable healthcheck tables and is re-read on each
 * push. See {@link resultAuthKey}.
 */
/**
 * A telemetry dedupe-window entry: `processing` while the handler is in flight
 * (a racing resend is dropped), `done` once a TERMINAL outcome is known (a later
 * resend is re-acked with these counts).
 */
type TelemetryDedupeEntry =
  | { status: "processing" }
  | { status: "done"; accepted: number; rejected: number };

interface SatelliteConnection {
  /** The agent announced no protocol version: it was released before 1.0. */
  preVersioningAgent: boolean;
  satellite: SatelliteWithStatus;
  ws: WsConnection;
  /** Random id of this authenticated socket (see {@link SatelliteConnectionEntitySink}). */
  connectionId: string;
  /** Names the token this socket logged in with (see `SatelliteService`). */
  credential: string;
  /** When {@link credential} was last seen to be the current one (monotonic). */
  credentialCheckedAt: number;
  /** The socket is closed or being closed; nothing is read or sent anymore. */
  released: boolean;
  /** The liveness edges of this socket, written one after the other. */
  mirrored: Promise<void>;
  allowedResults: Set<string>;
  /** Fingerprint of the assignments last sent; undefined until `authenticated`. */
  sentAssignments: string | undefined;
  /**
   * What was pushed while the login was still going on, sent right after
   * `authenticated`. That message carries values read earlier (the sandbox
   * policy, the lockfile hash) and the agent applies them in the order they
   * arrive, so a newer value sent ahead of it would be undone.
   */
  heldMessages: CoreToSatelliteMessage[];
  /** When the assignments were last read for this socket (monotonic). */
  assignmentsReadAt: number;
  /** The assignments changed since they were last read. */
  assignmentsStale: boolean;
  /** The one refresh in progress; changes meanwhile make it read again. */
  refreshing: Promise<void> | undefined;
  refreshRetry: ReturnType<typeof setTimeout> | undefined;
  failedRefreshes: number;
  /**
   * Per-connection telemetry batchId dedupe window. An entry is created at
   * RECEIVE time as `{ status: "processing" }` BEFORE the handler is awaited, so
   * a resend that races a still-in-flight batch is dropped instead of
   * re-processed (the handlers are NOT idempotent). When the handler settles the
   * entry becomes `{ status: "done", accepted, rejected }` for a TERMINAL
   * outcome (a later resend is idempotently re-acked with the same counts), or is
   * DELETED for a transient/retryable outcome (so a legitimate resend
   * re-processes). Bounded to {@link TELEMETRY_DEDUPE_WINDOW} `done` entries
   * (oldest evicted). Pod-local transport bookkeeping, never a source of truth.
   */
  telemetryDedupe: Map<string, TelemetryDedupeEntry>;
  /** Start (ms epoch) of the current per-connection telemetry budget minute. */
  telemetryBudgetWindowStart: number;
  /** Bytes of telemetry ingested in the current budget minute. */
  telemetryBudgetBytesUsed: number;
}

/**
 * The per-connection authorization key of one run: which check, for which
 * system, in which environment. NUL cannot occur in an id.
 */
function resultAuthKey({
  configId,
  systemId,
  environmentId,
}: {
  configId: string;
  systemId: string;
  environmentId: string | null;
}): string {
  return [configId, systemId, environmentId ?? ""].join("\u0000");
}

/**
 * The runs a satellite may report for: every environment it was given, and a
 * run without one only for an assignment that has none. An agent released
 * before 1.0 may not know environments and report without one regardless.
 */
function buildAllowedResults({
  assignments,
  preVersioningAgent,
}: {
  assignments: ReadonlyArray<SatelliteAssignment>;
  preVersioningAgent: boolean;
}): Set<string> {
  return new Set(
    assignments.flatMap(({ configId, systemId, environments = [] }) => {
      const environmentIds: (string | null)[] = environments.map(({ id }) => id);
      if (environments.length === 0 || preVersioningAgent) {
        environmentIds.push(null);
      }
      return environmentIds.map((environmentId) =>
        resultAuthKey({ configId, systemId, environmentId }),
      );
    }),
  );
}

/** Tells one set of assignments from another without keeping it. */
function fingerprint(value: unknown): string {
  return new Bun.CryptoHasher("sha256")
    .update(JSON.stringify(value))
    .digest("hex");
}

/**
 * How old the last look at a socket's token may be when it reports something.
 * Replacing a token closes its sockets at once; this only bounds how long one
 * survives when that message got lost. Secrets always take a fresh look.
 */
const CREDENTIAL_MAX_AGE_MS = 15_000;

/**
 * How often the assignments of a connected satellite are read again without a
 * reason, so a lost change message never leaves it on an old set for long.
 */
export const ASSIGNMENT_RESYNC_MS = 5 * 60_000;

/** Longest pause between two attempts to read assignments that cannot be read. */
const REFRESH_RETRY_MAX_MS = 60_000;

/**
 * How long an unauthenticated socket may stay open before the core closes it.
 * Generous on purpose: a real satellite sends `authenticate` as its very first
 * frame, so even a slow link or a cold-starting core finishes well inside this.
 * It only bounds sockets that never authenticate (idle / abusive clients).
 */
export const SATELLITE_AUTH_DEADLINE_MS = 30_000;

/**
 * WebSocket handler for satellite connections.
 * Manages authentication, heartbeats, result ingestion, and config pushes.
 */
export class SatelliteWsHandler implements WebSocketRouteHandler {
  /**
   * Deadline for an unauthenticated socket (see
   * {@link SATELLITE_AUTH_DEADLINE_MS}). Instance-level so tests can shorten it.
   */
  authDeadlineMs = SATELLITE_AUTH_DEADLINE_MS;

  /** See {@link ASSIGNMENT_RESYNC_MS}. */
  resyncMs = ASSIGNMENT_RESYNC_MS;

  /** First pause before unreadable assignments are read again; it doubles. */
  refreshRetryBaseMs = 1000;

  /**
   * Pod-local live-socket registry: every authenticated satellite socket
   * physically held by THIS pod, oldest first. A satellite that reconnected can
   * have two for a while (its old one may be dead without being closed), and
   * whatever ends its access has to reach all of them. This is NOT the reactive
   * entity's source of truth (that is the durable `satellites` connection
   * columns, globally readable from any pod). It exists ONLY to route messages
   * to a socket this pod actually owns; a satellite connected to another pod is
   * simply absent here. Treat it as transport infrastructure, not state.
   */
  private connections = new Set<SatelliteConnection>();
  /**
   * Message handlers and disconnect mirrors still running on this pod. Tracked
   * so a graceful shutdown can wait for them before the database closes
   * (pod-local, in-flight work only, never a source of truth).
   */
  private inflight = new Set<Promise<unknown>>();

  constructor(
    private service: SatelliteService,
    private configRelay: ConfigRelay,
    private resultHandler: SatelliteResultHandler,
    private logger: Logger,
    /**
     * Optional. When set, the handler mirrors `online` / `offline`
     * connection state into the reactive `satellite-connection` entity at
     * the same lifecycle points it logs. Wired by `afterPluginsReady` so the
     * action graph stays decoupled from entity-handle availability.
     */
    private connectionEntitySink?: SatelliteConnectionEntitySink,
    /**
     * Optional. When set, assignment payloads carry the desired script-package
     * lockfile hash and the handler can push `refresh_script_packages` +
     * persist per-satellite sync state.
     */
    private scriptPackageSink?: SatelliteScriptPackageSink,
    /**
     * Optional. When set, the handler answers `request_run_secrets` by
     * resolving the collector's declared secretEnv just-in-time. When
     * unset, such a request is answered with an error.
     */
    private secretSink?: SatelliteSecretSink,
    /**
     * Optional. When set, the `authenticated` message carries the resolved
     * global sandbox policy and the handler can push `sandbox_policy` on change.
     * When unset, the field is omitted and the satellite stays fail-closed.
     */
    private sandboxPolicySink?: SatelliteSandboxPolicySink,
    /**
     * Optional. Routes inbound `telemetry_batch` / `capability_status` envelopes
     * to the registered capability handler for their `kind`, and builds the
     * `capability_config` pushed on connect / on change. When unset, telemetry
     * batches are answered with a non-retryable ack (no handler) and status
     * updates are dropped - the health-result path is unaffected either way.
     */
    private capabilityRouter?: SatelliteCapabilityRouter,
    /**
     * Optional. Receives a satellite's `test_result` ("Test now" on a
     * satellite location) and hands it to the waiting pod. When unset, test
     * results are dropped.
     */
    private testRunSink?: SatelliteTestRunSink,
  ) {}

  /** Whether THIS pod holds the satellite's socket. */
  isConnectedHere(satelliteId: string): boolean {
    return this.connectionsOf(satelliteId).length > 0;
  }

  /** Send an ad-hoc `test_run` to a satellite connected to THIS pod. */
  sendTestRun(satelliteId: string, message: TestRunMessage): void {
    // The newest socket: an older one may be dead without being closed.
    const conn = this.connectionsOf(satelliteId).at(-1);
    if (conn) this.send(conn, message);
  }

  private connectionsOf(satelliteId: string): SatelliteConnection[] {
    return [...this.connections].filter(
      ({ satellite }) => satellite.id === satelliteId,
    );
  }

  /**
   * Handle a new WebSocket connection (pre-authentication).
   * The satellite must send an `authenticate` message as its first message.
   * Implements WebSocketRouteHandler.onConnection.
   */
  onConnection(ws: WsConnection): WsConnectionHandlers {
    let conn: SatelliteConnection | undefined;
    // Set once the socket was rejected (failed / missing auth, deadline). Frames
    // already queued behind the rejection are ignored, so a single socket can
    // never trigger more than ONE token verification after a failure.
    let rejected = false;
    // A verification is in flight: further `authenticate` frames pipelined on
    // the same socket are dropped instead of each spawning a bcrypt verify.
    let authInFlight = false;
    // The socket is gone: a handshake still under way must not register it.
    let closed = false;

    const reject = (reason: string) => {
      rejected = true;
      clearTimeout(authDeadline);
      this.sendMessage(ws, { type: "auth_failed", reason });
      ws.close();
    };

    // Unauthenticated sockets get a bounded lifetime.
    const authDeadline = setTimeout(() => {
      if (!conn && !rejected) {
        this.logger.warn(
          "Satellite socket did not authenticate in time; closing",
        );
        reject("Authentication timed out");
      }
    }, this.authDeadlineMs);
    authDeadline.unref?.();

    const handleMessage = async (message: string) => {
      if (rejected) return;
      let parsed: ReturnType<typeof SatelliteToCoreMessageSchema.parse>;
      try {
        parsed = SatelliteToCoreMessageSchema.parse(JSON.parse(message));
      } catch {
        this.logger.warn("Invalid satellite message received");
        return;
      }

      // Pre-authentication: only accept `authenticate`
      if (!conn) {
        if (parsed.type !== "authenticate") {
          reject("Must authenticate first");
          return;
        }
        if (authInFlight) {
          this.logger.debug(
            "Ignoring authenticate frame while a verification is in flight",
          );
          return;
        }

        authInFlight = true;
        let login: AuthenticatedSatellite | undefined;
        try {
          login = await this.service.validateToken({
            clientId: parsed.clientId,
            token: parsed.token,
          });
        } finally {
          authInFlight = false;
        }

        if (!login) {
          reject("Invalid client ID or token");
          return;
        }
        // Deadline fired, or the socket closed, while verifying.
        if (rejected || closed) return;

        const { satellite } = login;
        clearTimeout(authDeadline);
        // Core and agent deploy independently: an agent AHEAD of this core is
        // legal (every field beyond the baseline is optional) but worth saying.
        const agentProtocol =
          parsed.protocolVersion ?? SATELLITE_PROTOCOL_BASELINE;
        if (agentProtocol > SATELLITE_PROTOCOL_VERSION) {
          this.logger.warn(
            `Satellite ${satellite.name} speaks protocol ${agentProtocol}, newer than this core's ${SATELLITE_PROTOCOL_VERSION}; fields it adds are ignored. Upgrade the core.`,
          );
        }
        // Registered before anything is read, so a change from here on reaches
        // this socket: a pushed assignment change is noted, a revoked token
        // closes it.
        const opened: SatelliteConnection = {
          preVersioningAgent: parsed.protocolVersion === undefined,
          satellite,
          ws,
          connectionId: crypto.randomUUID(),
          credential: login.credential,
          credentialCheckedAt: Number.NEGATIVE_INFINITY,
          released: false,
          mirrored: Promise.resolve(),
          allowedResults: new Set(),
          sentAssignments: undefined,
          heldMessages: [],
          assignmentsReadAt: performance.now(),
          assignmentsStale: false,
          refreshing: undefined,
          refreshRetry: undefined,
          failedRefreshes: 0,
          telemetryDedupe: new Map(),
          telemetryBudgetWindowStart: Date.now(),
          telemetryBudgetBytesUsed: 0,
        };
        conn = opened;
        this.connections.add(opened);
        try {
          await this.completeHandshake(opened, parsed);
        } catch (error) {
          // Not `auth_failed`: the credentials are fine. A plain close makes
          // the agent connect again, and it keeps the checks it has until then.
          this.logger.warn(
            `Could not complete the login of satellite ${satellite.name}; it will connect again: ${extractErrorMessage(error)}`,
          );
          this.release(opened, { close: { code: 1011, reason: "Try again" } });
        }
        return;
      }

      // Post-authentication: handle all message types
      const { satellite } = conn;
      if (parsed.type === "heartbeat" && !conn.preVersioningAgent) {
        // First, whatever the database is doing: it says the connection works.
        this.send(conn, { type: "heartbeat_ack" });
      }
      const authorized = await this.isStillAuthorized(conn, {
        maxAgeMs: CREDENTIAL_MAX_AGE_MS,
      });
      if (!authorized) return;

      switch (parsed.type) {
        case "heartbeat": {
          const recorded = await this.service.updateHeartbeat(satellite.id, {
            version: parsed.version,
          });
          // A heartbeat proves this socket is live. A record that says
          // otherwise is stale (the monitor saw a pause longer than the
          // offline threshold, or another pod's late close landed): re-apply
          // the connected edge, which also clears the offline problem.
          if (
            recorded &&
            recorded.lastConnectionEvent !== "connected"
          ) {
            await this.mirrorEdge(conn, "connected");
          }
          // Re-reported readiness converges without a reconnect too.
          if (parsed.strategyReadiness !== undefined) {
            await this.service.updateStrategyReadiness(
              satellite.id,
              parsed.strategyReadiness,
            );
          }
          // Re-advertised capabilities converge without a reconnect.
          if (parsed.capabilities !== undefined) {
            await this.service.updateCapabilities(
              satellite.id,
              parsed.capabilities,
            );
          }
          if (performance.now() - conn.assignmentsReadAt > this.resyncMs) {
            await this.refreshAssignments(conn);
          }
          break;
        }
        case "telemetry_batch": {
          await this.handleTelemetryBatch(conn, parsed, message);
          break;
        }
        case "capability_status": {
          await this.handleCapabilityStatus(satellite, parsed);
          break;
        }
        case "capability_secret_request": {
          await this.handleCapabilitySecretRequest(conn, parsed);
          break;
        }
        case "result": {
          // AUTHORIZATION (not just authentication): a satellite may only
          // report results for (configId, systemId) pairs it is actually
          // assigned, environment included. The handshake proves WHICH
          // satellite this is; this check
          // proves WHAT it may report for. Without it, a compromised satellite
          // could forge health data for any system (suppress a real outage,
          // raise false alarms, inject payloads into charts/aggregates).
          //
          // Reject = log + DROP the single message (do NOT close the socket):
          // a stale cache after a just-applied reassignment is corrected by the
          // `config_updated` push, and we must never tear down a connection
          // (and its legitimate results) over one unauthorized message.
          const environmentId = parsed.environmentId ?? null;
          const authKey = resultAuthKey({ ...parsed, environmentId });
          if (!conn.allowedResults.has(authKey)) {
            this.logger.warn(
              `Satellite ${satellite.name} (${satellite.region}) ` +
                `reported a result for unassigned config=${parsed.configId} ` +
                `system=${parsed.systemId} environment=${environmentId ?? "none"}; dropping (not in its assignment set)`,
            );
            // Refused for good, so the agent must not send it again.
            this.confirmResult(conn, parsed);
            break;
          }
          await this.resultHandler.handleResult({
            satelliteId: satellite.id,
            sourceLabel: `${satellite.name} (${satellite.region})`,
            result: parsed,
          });
          // Only now: a result that could not be stored is sent again.
          this.confirmResult(conn, parsed);
          break;
        }
        case "test_result": {
          const accepted =
            (await this.testRunSink?.complete({
              satelliteId: satellite.id,
              message: parsed,
            })) ?? false;
          if (!accepted) {
            this.logger.warn(
              `Satellite ${satellite.name} sent a test result for an unknown run; dropping`,
            );
          }
          break;
        }
        case "strategy_error": {
          this.logger.warn(
            `Satellite ${satellite.name} reports strategy error: ${parsed.strategyId} - ${parsed.message}`,
          );
          break;
        }
        case "script_package_sync_state": {
          // Persist the satellite's reconcile state for the admin UI.
          try {
            await this.scriptPackageSink?.reportSyncState({
              satelliteId: satellite.id,
              lockfileHash: parsed.lockfileHash,
              status: parsed.status,
              errorMessage: parsed.errorMessage,
            });
          } catch (error) {
            this.logger.error(
              `Failed to persist script-package sync state for ${satellite.name}:`,
              error,
            );
          }
          break;
        }
        case "request_script_package_manifest": {
          const manifest = (await this.scriptPackageSink?.getManifest({
            lockfileHash: parsed.lockfileHash,
          })) ?? { entries: [] };
          // No answer for a hash that is no longer current: a satellite of an
          // older release would install the empty list. Its request times out
          // and the refresh for the new install follows.
          if (manifest.stale) break;
          const { stale: _stale, ...reply } = manifest;
          this.send(conn, {
            type: "script_package_manifest",
            lockfileHash: parsed.lockfileHash,
            ...reply,
          });
          break;
        }
        case "request_script_package_blob": {
          const data =
            (await this.scriptPackageSink?.getBlobBase64({
              integrity: parsed.integrity,
            })) ?? null;
          this.send(conn, {
            type: "script_package_blob",
            integrity: parsed.integrity,
            data,
          });
          break;
        }
        case "request_run_secrets": {
          // JIT secret delivery: resolve ONLY the collector's declared
          // secretEnv (read from the persisted assignment, not chosen by
          // the satellite) and reply with the env map. On any failure,
          // reply with an error so the satellite fails the run clearly.
          if (!this.secretSink) {
            this.send(conn, {
              type: "run_secrets",
              requestId: parsed.requestId,
              error: "Secret delivery is not available on this core instance.",
            });
            break;
          }
          try {
            if (!(await this.isStillAuthorized(conn, { maxAgeMs: 0 }))) break;
            const env = await this.secretSink.resolveRunSecrets({
              satelliteId: satellite.id,
              configId: parsed.configId,
              collectorId: parsed.collectorId,
            });
            this.send(conn, {
              type: "run_secrets",
              requestId: parsed.requestId,
              env,
            });
          } catch (error) {
            this.send(conn, {
              type: "run_secrets",
              requestId: parsed.requestId,
              error: extractErrorMessage(error),
            });
          }
          break;
        }
        case "request_config_secrets": {
          // JIT config-secret delivery: resolve the `x-secret` fields of the
          // satellite's OWN assignment (strategy + collector configs) and
          // reply with field-path -> value maps. On any failure, reply with
          // an error so the satellite fails the run clearly.
          if (!this.secretSink?.resolveConfigSecrets) {
            this.send(conn, {
              type: "config_secrets",
              requestId: parsed.requestId,
              error:
                "Config-secret delivery is not available on this core instance.",
            });
            break;
          }
          try {
            if (!(await this.isStillAuthorized(conn, { maxAgeMs: 0 }))) break;
            const resolved = await this.secretSink.resolveConfigSecrets({
              satelliteId: satellite.id,
              configId: parsed.configId,
            });
            this.send(conn, {
              type: "config_secrets",
              requestId: parsed.requestId,
              strategy: resolved.strategy,
              collectors: resolved.collectors,
            });
          } catch (error) {
            this.send(conn, {
              type: "config_secrets",
              requestId: parsed.requestId,
              error: extractErrorMessage(error),
            });
          }
          break;
        }
        case "authenticate": {
          // Already authenticated, ignore duplicate auth attempts
          this.logger.debug(
            `Satellite ${satellite.name} sent duplicate authenticate`,
          );
          break;
        }
      }
    };

    const onMessage = (message: string): Promise<void> =>
      this.track(processMessage(message));

    const processMessage = async (message: string) => {
      try {
        await handleMessage(message);
      } catch (error) {
        // Never let one bad frame reject out of the socket callback (an
        // unhandled rejection there can take the process down).
        this.logger.error(
          `Satellite message handling failed: ${extractErrorMessage(error)}`,
        );
        if (!conn && !rejected) {
          reject("Authentication failed");
        }
      }
    };

    const onClose = () => {
      closed = true;
      clearTimeout(authDeadline);
      if (conn) this.release(conn);
    };

    return { onMessage, onClose };
  }

  /**
   * Everything between a valid token and the `authenticated` answer. Throws
   * when the satellite cannot be served right now.
   */
  private async completeHandshake(
    conn: SatelliteConnection,
    login: Extract<SatelliteToCoreMessage, { type: "authenticate" }>,
  ): Promise<void> {
    const { satellite } = conn;
    // The token can have been replaced between its check and the registration
    // of this socket, which then nobody told about it.
    if (!(await this.isStillAuthorized(conn, { maxAgeMs: 0 }))) return;

    // What the agent reports about itself is best-effort: never block the
    // login on it.
    if (login.capabilities !== undefined) {
      try {
        await this.service.updateCapabilities(satellite.id, login.capabilities);
      } catch (error) {
        this.logger.error(
          `Failed to persist capabilities for ${satellite.name}:`,
          error,
        );
      }
    }
    if (login.strategyReadiness !== undefined) {
      try {
        await this.service.updateStrategyReadiness(
          satellite.id,
          login.strategyReadiness,
        );
      } catch (error) {
        this.logger.error(
          `Failed to persist strategy readiness for ${satellite.name}:`,
          error,
        );
      }
    }

    // Carry the desired script-package lockfile hash as the durable
    // convergence backstop: a satellite that missed a refresh push reconciles
    // on connect.
    const scriptPackagesLockfileHash = await this.resolveDesiredLockfileHash();
    const sandboxPolicy = await this.resolveSandboxPolicy();

    // Last, and sent in the same turn: a set read earlier could already be
    // outdated. A change from here on marks the set stale and is pushed below.
    conn.assignmentsStale = false;
    conn.assignmentsReadAt = performance.now();
    const assignments = await this.configRelay.getAssignmentsForSatellite(
      satellite.id,
    );
    if (conn.released) return;
    this.setAssignments(conn, { assignments, scriptPackagesLockfileHash });
    this.send(conn, {
      type: "authenticated",
      satelliteId: satellite.id,
      assignments,
      ...(scriptPackagesLockfileHash === undefined
        ? {}
        : { scriptPackagesLockfileHash }),
      ...(sandboxPolicy === undefined ? {} : { sandboxPolicy }),
      protocolVersion: SATELLITE_PROTOCOL_VERSION,
      acknowledges: true,
    });
    for (const held of conn.heldMessages.splice(0)) this.send(conn, held);
    this.logger.info(
      `Satellite authenticated: ${satellite.name} (${satellite.region})`,
    );

    // Only a login that succeeded counts as connected. Best-effort like the
    // above; this is also the connect-time heartbeat write.
    // Without an entity sink (e.g. unit tests) it is written directly.
    await (this.connectionEntitySink
      ? this.mirrorEdge(conn, "connected")
      : this.service.updateHeartbeat(satellite.id, {}));

    // Push each capability's initial config right after `authenticated`
    // (e.g. the scrape targets bound to this satellite). A build failure for
    // one kind never blocks the others or the handshake.
    for (const handler of this.capabilityRouter?.listHandlers() ?? []) {
      await this.pushCapabilityConfigForHandler(conn, handler);
    }
    if (conn.assignmentsStale) await this.refreshAssignments(conn);
  }

  /**
   * Whether the token this socket logged in with is still the satellite's
   * token. If not, the socket is closed.
   */
  private async isStillAuthorized(
    conn: SatelliteConnection,
    { maxAgeMs }: { maxAgeMs: number },
  ): Promise<boolean> {
    if (conn.released) return false;
    const now = performance.now();
    if (now - conn.credentialCheckedAt < maxAgeMs) return true;
    const current = await this.service.getCredential(conn.satellite.id);
    if (conn.released) return false;
    if (current === conn.credential) {
      conn.credentialCheckedAt = now;
      return true;
    }
    this.logger.warn(
      `Closing a connection of satellite ${conn.satellite.name}: ${current === undefined ? "the satellite was deleted" : "its token was replaced"}`,
    );
    this.release(conn, {
      close: { code: 4001, reason: "Token no longer valid" },
      deleted: current === undefined,
    });
    return false;
  }

  /**
   * Close every socket of a satellite on THIS pod because its token no longer
   * counts. Every pod is told to (see `satelliteAccessRevokedHook`).
   */
  revokeAccess({
    satelliteId,
    reason,
  }: {
    satelliteId: string;
    reason: "token-replaced" | "deleted";
  }): void {
    for (const conn of this.connectionsOf(satelliteId)) {
      this.release(conn, {
        close: { code: 4001, reason: "Token no longer valid" },
        deleted: reason === "deleted",
      });
    }
  }

  /**
   * The end of a socket, whoever ended it: forget it and record the satellite
   * as disconnected. Runs once per socket.
   */
  private release(
    conn: SatelliteConnection,
    {
      close,
      deleted = false,
    }: {
      /** Close the socket too; omitted when it is closed already. */
      close?: { code: number; reason: string };
      /** The satellite is gone, so there is nothing to record about it. */
      deleted?: boolean;
    } = {},
  ): void {
    if (conn.released) return;
    conn.released = true;
    clearTimeout(conn.refreshRetry);
    this.connections.delete(conn);
    if (close) {
      try {
        conn.ws.close(close.code, close.reason);
      } catch {
        // Already closing.
      }
    }
    this.logger.info(
      `Satellite disconnected: ${conn.satellite.name} (${conn.satellite.region})`,
    );
    // A socket that never got as far as `authenticated` was never connected.
    if (deleted || conn.sentAssignments === undefined) return;
    void this.track(this.mirrorEdge(conn, "disconnected"));
  }

  /**
   * Drive a connect / disconnect edge into the reactive entity, in order per
   * socket. Best-effort: a failed write is logged, the heartbeat or the
   * heartbeat monitor corrects the record.
   *
   * `connected` stamps the heartbeat, so the computed status reads `online`;
   * `disconnected` clears it, so the status flips to `offline` IMMEDIATELY
   * instead of waiting for the heartbeat to age out. `lastConnectionEvent` stays
   * `"disconnected"` (non-null), so the entity still HAS state - the read only
   * omits a satellite that never connected.
   */
  private mirrorEdge(
    conn: SatelliteConnection,
    lastEvent: "connected" | "disconnected",
  ): Promise<void> {
    conn.mirrored = conn.mirrored.then(async () => {
      // Closed while the edge waited: the disconnect is the last word.
      if (lastEvent === "connected" && conn.released) return;
      try {
        await this.connectionEntitySink?.mirror({
          satelliteId: conn.satellite.id,
          lastEvent,
          lastHeartbeatAt: lastEvent === "connected" ? new Date() : null,
          connectionId: conn.connectionId,
        });
      } catch (error) {
        this.logger.error(
          `Failed to mirror satellite-connection (${lastEvent}) for ${conn.satellite.name}:`,
          error,
        );
      }
    });
    return conn.mirrored;
  }

  /**
   * Remember what was sent, so that what the satellite may report for always
   * matches what it was told to run: a removed assignment can no longer post
   * results, a new one can. Returns whether it differs from the last time.
   */
  private setAssignments(
    conn: SatelliteConnection,
    payload: {
      assignments: SatelliteAssignment[];
      scriptPackagesLockfileHash: string | null | undefined;
    },
  ): boolean {
    const next = fingerprint(payload);
    const changed = next !== conn.sentAssignments;
    conn.sentAssignments = next;
    conn.allowedResults = buildAllowedResults({
      assignments: payload.assignments,
      preVersioningAgent: conn.preVersioningAgent,
    });
    return changed;
  }

  /**
   * Bring one satellite's assignments up to date. One refresh at a time: a
   * change that arrives meanwhile makes it read once more at the end, so the
   * last thing sent is never older than the last change.
   *
   * When the assignments cannot be read, the satellite keeps the ones it has
   * and the read is repeated until it works or the socket closes.
   */
  private refreshAssignments(conn: SatelliteConnection): Promise<void> {
    conn.assignmentsStale = true;
    // The handshake reads them itself, and looks at the flag afterwards.
    if (conn.sentAssignments === undefined) return Promise.resolve();
    conn.refreshing ??= this.runRefresh(conn).finally(() => {
      conn.refreshing = undefined;
    });
    return conn.refreshing;
  }

  private async runRefresh(conn: SatelliteConnection): Promise<void> {
    clearTimeout(conn.refreshRetry);
    try {
      while (conn.assignmentsStale && !conn.released) {
        conn.assignmentsStale = false;
        conn.assignmentsReadAt = performance.now();
        await this.pushAssignments(conn);
      }
      conn.failedRefreshes = 0;
    } catch (error) {
      if (conn.released) return;
      const delay = Math.min(
        this.refreshRetryBaseMs * 2 ** conn.failedRefreshes,
        REFRESH_RETRY_MAX_MS,
      );
      conn.failedRefreshes++;
      this.logger.warn(
        `Could not read the checks of satellite ${conn.satellite.name}; it keeps its current ones, trying again in ${delay} ms: ${extractErrorMessage(error)}`,
      );
      conn.refreshRetry = setTimeout(
        () => void this.track(this.refreshAssignments(conn)),
        delay,
      );
      conn.refreshRetry.unref?.();
    }
  }

  private async pushAssignments(conn: SatelliteConnection): Promise<void> {
    const assignments = await this.configRelay.getAssignmentsForSatellite(
      conn.satellite.id,
    );
    const scriptPackagesLockfileHash = await this.resolveDesiredLockfileHash();
    if (conn.released) return;
    if (!this.setAssignments(conn, { assignments, scriptPackagesLockfileHash })) {
      return;
    }
    this.send(conn, {
      type: "config_updated",
      assignments,
      ...(scriptPackagesLockfileHash === undefined
        ? {}
        : { scriptPackagesLockfileHash }),
    });
    this.logger.debug(
      `Pushed config update to satellite ${conn.satellite.name}: ${countLabel({ count: assignments.length, singular: "assignment" })}`,
    );
  }

  /** Tell the agent that this result is dealt with, stored or refused. */
  private confirmResult(conn: SatelliteConnection, result: ResultMessage): void {
    if (result.resultId === undefined) return;
    this.send(conn, { type: "result_ack", resultId: result.resultId });
  }

  /**
   * Push a `refresh_script_packages` to every connected satellite. Called by
   * the `script-packages.changed` broadcast handler so each core instance
   * fans the refresh out to its own satellites. Best-effort liveness; the
   * assignment-carried hash is the durable backstop.
   */
  pushRefreshScriptPackagesToAll(lockfileHash: string): void {
    for (const conn of this.connections) {
      this.send(conn, {
        type: "refresh_script_packages",
        lockfileHash,
      });
    }
    this.logger.debug(
      `Pushed refresh_script_packages (${lockfileHash}) to ${this.connections.size} satellite(s)`,
    );
  }

  /**
   * Push the new global sandbox policy to EVERY connected satellite. Called by
   * the `script-sandbox.policy-changed` broadcast handler so each core instance
   * fans the change out to its own satellites (push-on-change relay).
   * Best-effort liveness; the policy carried in `authenticated` on (re)connect
   * is the durable backstop.
   */
  pushSandboxPolicyToAll(policy: SandboxPolicy): void {
    for (const conn of this.connections) {
      this.send(conn, { type: "sandbox_policy", policy });
    }
    this.logger.debug(
      `Pushed sandbox_policy to ${this.connections.size} satellite(s)`,
    );
  }

  // ─── Telemetry / capability routing ───────────────────────────────────────

  /**
   * Route one inbound `telemetry_batch`: dedupe by batchId, enforce the
   * per-connection byte budget, route to the registered handler for `kind`, and
   * ack. NOTHING here touches the health-result path. `raw` is the serialized
   * frame, used only to size the batch against the budget.
   */
  private async handleTelemetryBatch(
    conn: SatelliteConnection,
    msg: TelemetryBatchMessage,
    raw: string,
  ): Promise<void> {
    const { satellite } = conn;

    // Dedupe by batchId. `done` -> idempotently re-ack the remembered terminal
    // counts. `processing` -> a resend raced the in-flight original; DROP it
    // (no re-route, no ack) so the handler runs exactly once - the agent settles
    // on the original's ack. Only a batchId NOT in the window is processed.
    const remembered = conn.telemetryDedupe.get(msg.batchId);
    if (remembered) {
      if (remembered.status === "done") {
        this.send(conn, {
          type: "telemetry_ack",
          batchId: msg.batchId,
          accepted: remembered.accepted,
          rejected: remembered.rejected,
          retryable: false,
        });
      }
      return;
    }

    // Per-connection bytes/min budget: over-budget -> retryable ack + warn,
    // NEVER a disconnect. The window rolls once per minute. Checked BEFORE the
    // `processing` marker so an over-budget batch stays fully resend-eligible.
    const now = Date.now();
    if (now - conn.telemetryBudgetWindowStart >= 60_000) {
      conn.telemetryBudgetWindowStart = now;
      conn.telemetryBudgetBytesUsed = 0;
    }
    const bytes = Buffer.byteLength(raw, "utf8");
    if (
      conn.telemetryBudgetBytesUsed + bytes >
      TELEMETRY_BUDGET_BYTES_PER_MIN
    ) {
      this.logger.warn(
        `Satellite ${satellite.name} exceeded its telemetry byte budget; ` +
          `asking it to retry (kind=${msg.kind})`,
      );
      // Over-budget before any `processing` marker was set: send a plain
      // retryable ack (nothing to finalize; the batch stays resend-eligible).
      this.finalizeTelemetry(conn, msg.batchId, {
        accepted: 0,
        rejected: 0,
        retryable: true,
      });
      return;
    }
    conn.telemetryBudgetBytesUsed += bytes;

    const handler = this.capabilityRouter?.getHandler(msg.kind);
    if (!handler?.handleTelemetryBatch) {
      // No handler will ever accept this kind -> terminal, non-retryable.
      this.logger.warn(
        `Satellite ${satellite.name} sent telemetry for unhandled kind ` +
          `"${msg.kind}"; dropping (non-retryable)`,
      );
      this.finalizeTelemetry(conn, msg.batchId, {
        accepted: 0,
        rejected: 0,
        retryable: false,
      });
      return;
    }

    // Mark the batch in-flight BEFORE awaiting the handler so a resend that
    // races the (non-idempotent) handler is dropped by the dedupe check above
    // instead of being processed a second time.
    conn.telemetryDedupe.set(msg.batchId, { status: "processing" });

    const read = await readCapabilityPayload({
      handler,
      version: msg.version,
      payload: msg.payload,
    });
    if (!read.ok) {
      // A payload the handler cannot read will never be readable on a resend:
      // terminal, non-retryable, and loud.
      this.logger.warn(
        `Satellite ${satellite.name} sent a telemetry batch core cannot accept: ${read.reason}`,
      );
      this.finalizeTelemetry(conn, msg.batchId, {
        accepted: 0,
        rejected: 0,
        retryable: false,
      });
      return;
    }

    try {
      const outcome = await handler.handleTelemetryBatch({
        satelliteId: satellite.id,
        payload: read.payload,
        // Forward the envelope's per-group in-transit drop counts so the handler
        // can attribute the loss to the exact stream (a satellite-buffer drop,
        // distinct from any core drop).
        droppedByGroup: msg.droppedByGroup,
      });
      this.finalizeTelemetry(conn, msg.batchId, {
        accepted: outcome.accepted,
        rejected: outcome.rejected,
        retryable: outcome.retryable ?? false,
      });
    } catch (error) {
      // A throw is a TRANSIENT failure -> retryable, so the agent resends.
      this.logger.error(
        `Telemetry handler for kind "${msg.kind}" threw ` +
          `(satellite ${satellite.name}):`,
        error,
      );
      this.finalizeTelemetry(conn, msg.batchId, {
        accepted: 0,
        rejected: 0,
        retryable: true,
      });
    }
  }

  /**
   * Settle a telemetry batch and ack it. A TERMINAL outcome is remembered as
   * `done` (bounded window, oldest evicted) so a later resend is idempotently
   * re-acked; a RETRYABLE outcome DELETES the `processing` marker so a
   * legitimate resend re-processes (a delete of an absent key - e.g. the
   * over-budget path that never marked `processing` - is a harmless no-op).
   */
  private finalizeTelemetry(
    conn: SatelliteConnection,
    batchId: string,
    ack: { accepted: number; rejected: number; retryable: boolean },
  ): void {
    if (ack.retryable) {
      conn.telemetryDedupe.delete(batchId);
    } else {
      conn.telemetryDedupe.set(batchId, {
        status: "done",
        accepted: ack.accepted,
        rejected: ack.rejected,
      });
      // Bound the window: evict oldest (Map preserves insertion order). A
      // `processing` entry is never the oldest here (it was just re-set to
      // `done`), so eviction only removes settled entries.
      while (conn.telemetryDedupe.size > TELEMETRY_DEDUPE_WINDOW) {
        const oldest = conn.telemetryDedupe.keys().next().value;
        if (oldest === undefined) break;
        conn.telemetryDedupe.delete(oldest);
      }
    }
    this.send(conn, { type: "telemetry_ack", batchId, ...ack });
  }

  /**
   * Answer a `capability_secret_request` by routing it to the registered
   * handler's `resolveSecret` for `kind`, then replying with a
   * `capability_secret_response` (same requestId). No handler / no resolver for
   * the kind -> an error reply, so the agent skips that poll clearly rather than
   * hanging on a reply that never comes. Mirrors the health-check
   * `request_run_secrets` path: the handler enforces the binding (the satellite
   * names a resource; it does not choose an arbitrary secret), and the value
   * rides only this authenticated channel.
   */
  private async handleCapabilitySecretRequest(
    conn: SatelliteConnection,
    msg: CapabilitySecretRequestMessage,
  ): Promise<void> {
    const { satellite } = conn;
    const handler = this.capabilityRouter?.getHandler(msg.kind);
    if (!handler?.resolveSecret) {
      this.send(conn, {
        type: "capability_secret_response",
        requestId: msg.requestId,
        error: `No secret resolver for capability "${msg.kind}" on this core instance.`,
      });
      return;
    }
    const read = await readCapabilityPayload({
      handler,
      version: msg.version,
      payload: msg.payload,
    });
    if (!read.ok) {
      this.send(conn, {
        type: "capability_secret_response",
        requestId: msg.requestId,
        error: read.reason,
      });
      return;
    }
    try {
      if (!(await this.isStillAuthorized(conn, { maxAgeMs: 0 }))) return;
      const resolved = await handler.resolveSecret({
        satelliteId: satellite.id,
        payload: read.payload,
      });
      this.send(conn, {
        type: "capability_secret_response",
        requestId: msg.requestId,
        ...(resolved.payload === undefined ? {} : { payload: resolved.payload }),
        ...(resolved.error === undefined ? {} : { error: resolved.error }),
      });
    } catch (error) {
      this.logger.error(
        `Capability secret resolver for kind "${msg.kind}" threw ` +
          `(satellite ${satellite.name}):`,
        error,
      );
      this.send(conn, {
        type: "capability_secret_response",
        requestId: msg.requestId,
        error: extractErrorMessage(error),
      });
    }
  }

  /** Route a fire-and-forget `capability_status` to its handler (no ack). */
  private async handleCapabilityStatus(
    satellite: SatelliteWithStatus,
    msg: CapabilityStatusMessage,
  ): Promise<void> {
    const handler = this.capabilityRouter?.getHandler(msg.kind);
    if (!handler?.handleCapabilityStatus) return;
    const read = await readCapabilityPayload({
      handler,
      version: msg.version,
      payload: msg.payload,
    });
    if (!read.ok) {
      this.logger.warn(
        `Satellite ${satellite.name} sent a capability status core cannot accept: ${read.reason}`,
      );
      return;
    }
    try {
      await handler.handleCapabilityStatus({
        satelliteId: satellite.id,
        payload: read.payload,
      });
    } catch (error) {
      this.logger.error(
        `Capability status handler for kind "${msg.kind}" threw ` +
          `(satellite ${satellite.name}):`,
        error,
      );
    }
  }

  /**
   * Rebuild + push `capability_config` for `kind` to the given satellite (or to
   * all connected satellites when `satelliteId` is omitted). Called by the
   * broadcast handler for the `satellite.capabilityConfigChanged` domain event
   * so whichever pod holds the socket does the push.
   */
  async pushCapabilityConfig(input: {
    kind: string;
    satelliteId?: string;
  }): Promise<void> {
    const handler = this.capabilityRouter?.getHandler(input.kind);
    if (!handler?.buildCapabilityConfig) return;

    const targets =
      input.satelliteId === undefined
        ? [...this.connections]
        : this.connectionsOf(input.satelliteId);
    for (const conn of targets) {
      await this.pushCapabilityConfigForHandler(conn, handler);
    }
  }

  /** Build one handler's config for one connection and push it if non-null. */
  private async pushCapabilityConfigForHandler(
    conn: SatelliteConnection,
    handler: SatelliteCapabilityHandler,
  ): Promise<void> {
    if (!handler.buildCapabilityConfig) return;
    try {
      const payload = await handler.buildCapabilityConfig({
        satelliteId: conn.satellite.id,
      });
      if (payload === null || payload === undefined) return;
      this.send(conn, {
        type: "capability_config",
        kind:
          (conn.preVersioningAgent ? handler.preVersioningKind : undefined) ?? handler.id,
        version: handler.payload.version,
        payload,
      });
    } catch (error) {
      this.logger.error(
        `Failed to build capability_config for kind "${handler.id}" ` +
          `(satellite ${conn.satellite.name}):`,
        error,
      );
    }
  }

  /**
   * Resolve the current global sandbox policy for the `authenticated` payload.
   * Returns `undefined` when the sink isn't wired or its read throws, so the
   * field is omitted (version-skew safe) and the satellite stays FAIL-CLOSED
   * (denies egress) - a relay failure must never loosen a satellite's sandbox.
   */
  private async resolveSandboxPolicy(): Promise<SandboxPolicy | undefined> {
    if (!this.sandboxPolicySink) return undefined;
    try {
      return await this.sandboxPolicySink.getCurrentPolicy();
    } catch (error) {
      this.logger.error("Failed to resolve global sandbox policy:", error);
      return undefined;
    }
  }

  /**
   * Resolve the desired lockfile hash for assignment payloads. Returns
   * `undefined` when the sink isn't wired (so the field is omitted entirely
   * for version-skew safety), or `string | null` from the sink.
   */
  private async resolveDesiredLockfileHash(): Promise<
    string | null | undefined
  > {
    if (!this.scriptPackageSink) return undefined;
    try {
      return await this.scriptPackageSink.getDesiredLockfileHash();
    } catch (error) {
      this.logger.error("Failed to resolve desired lockfile hash:", error);
      return undefined;
    }
  }

  /** Registers an in-flight task so {@link shutdown} can wait for it. */
  private track<T>(task: Promise<T>): Promise<T> {
    this.inflight.add(task);
    const forget = () => void this.inflight.delete(task);
    task.then(forget, forget);
    return task;
  }

  /**
   * Graceful process shutdown. Sends every connected satellite a close frame
   * (1001 "going away", so it reconnects to another pod at once), waits briefly
   * for the sockets to close, then waits for the in-flight message handlers
   * and the "disconnected" liveness mirrors so they are written before the
   * database closes. Only this pod's own connections are touched. Idempotent.
   */
  async shutdown({
    signal,
    graceMs = 1500,
  }: {
    signal?: AbortSignal;
    graceMs?: number;
  } = {}): Promise<void> {
    for (const { ws } of this.connections) {
      try {
        ws.close(1001, "Server shutting down");
      } catch {
        // Already closing.
      }
    }
    const graceEnd = Date.now() + graceMs;
    while (
      this.connections.size > 0 &&
      Date.now() < graceEnd &&
      !signal?.aborted
    ) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    // A peer that never answers the close frame: record it as disconnected now.
    for (const conn of this.connections) this.release(conn);
    while (this.inflight.size > 0 && !signal?.aborted) {
      await Promise.allSettled(this.inflight);
    }
  }

  /**
   * Bring the assignments of every satellite connected to THIS pod up to date.
   * Call it after anything they are built from changed; a satellite whose
   * assignments came out the same gets nothing. Never rejects.
   */
  async pushConfigUpdateToAll(): Promise<void> {
    await Promise.all(
      [...this.connections].map((conn) => this.refreshAssignments(conn)),
    );
  }

  /**
   * Get the IDs of all currently connected satellites.
   */
  getConnectedSatelliteIds(): string[] {
    return [
      ...new Set([...this.connections].map(({ satellite }) => satellite.id)),
    ];
  }

  /**
   * Send to an authenticated socket, unless it was closed meanwhile. Nothing
   * goes out ahead of `authenticated`: until then it is held back.
   */
  private send(conn: SatelliteConnection, message: CoreToSatelliteMessage): void {
    if (conn.released) return;
    if (conn.sentAssignments === undefined) conn.heldMessages.push(message);
    else this.sendMessage(conn.ws, message);
  }

  private sendMessage(
    ws: WsConnection,
    message: CoreToSatelliteMessage,
  ): void {
    ws.send(JSON.stringify(message));
  }
}
