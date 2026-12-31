import { fromPreVersioningKind, toPreVersioningKind } from "./pre-versioning-core";
import { type SandboxPolicy } from "@checkstack/common";
import {
  HEARTBEAT_INTERVAL_MS,
  SATELLITE_PROTOCOL_VERSION,
} from "@checkstack/satellite-common";
import {
  HANDSHAKE_TIMEOUT_MS,
  RECONNECT_BASE_MS,
  RECONNECT_MAX_MS,
} from "@checkstack/satellite-common/host";
import type {
  SatelliteAssignment,
  CoreToSatelliteMessage,
  SatelliteToCoreMessage,
  ResultMessage,
  ScriptPackageSyncStateMessage,
  TelemetryBatchMessage,
  TelemetryAckMessage,
  TestRunMessage,
  TestResultMessage,
  SatelliteStrategyReadinessMap,
} from "@checkstack/satellite-common";

import { countLabel, extractErrorMessage } from "@checkstack/common";
import { PendingRequests } from "./pending-requests";
import { ResultBuffer } from "./result-buffer";
import { capabilityPayloadVersion } from "./capability-payload-version";
import type { ManifestReply } from "./satellite-script-packages";

/** A core that confirms heartbeats and misses this many of them is gone. */
const MAX_SILENT_HEARTBEATS = 3;

/** The resolved secret fields of a check's strategy and of each of its items. */
interface ConfigSecrets {
  strategy: Record<string, string>;
  collectors: Record<string, Record<string, string>>;
}

interface CapabilitySecretVerdict {
  payload?: unknown;
  error?: string;
}

interface SatelliteClientConfig {
  coreUrl: string;
  clientId: string;
  token: string;
  version: string;
  onAssignments: (assignments: SatelliteAssignment[]) => void;
  onDisconnect?: () => void;
  /**
   * Called with the desired script-package lockfile hash whenever the core
   * signals one - on connect (assignment-carried backstop) and on a
   * `refresh_script_packages` push. The satellite reconciles to it.
   */
  onScriptPackagesLockfileHash?: (lockfileHash: string | null) => void;
  /**
   * Called with the relayed GLOBAL sandbox policy - on connect (carried in the
   * `authenticated` message) and on a `sandbox_policy` push. The satellite
   * caches it and resolves every script run through it. Until the first call
   * the satellite FAILS CLOSED (denies egress).
   */
  onSandboxPolicy?: (policy: SandboxPolicy) => void;
  /**
   * Capabilities this satellite advertises (e.g. "telemetry", "scrape"). Sent
   * in every `authenticate` and `heartbeat` so the core can gate features and
   * surface them in the UI. Omitted from the wire when empty/undefined.
   */
  capabilities?: string[];
  /**
   * What this host can run, per strategy (see `collectStrategyReadiness`). Sent
   * in every `authenticate` and `heartbeat`. Independent of `capabilities`: it
   * never switches the telemetry client on. Evaluated at send time, so a host
   * that gains or loses a browser converges on the next heartbeat. A throwing
   * resolver omits the field (the core keeps what it has).
   */
  strategyReadiness?: () => Promise<SatelliteStrategyReadinessMap>;
  /**
   * Called when the socket has authenticated (connection is usable). Used to
   * resume the telemetry sender's credit window. Distinct from `onAssignments`,
   * which carries health-check config only.
   */
  onConnected?: () => void;
  /** Called when the core acks a forwarded telemetry batch. */
  onTelemetryAck?: (ack: TelemetryAckMessage) => void;
  /** Called when the core pushes a capability's configuration. */
  onCapabilityConfig?: (input: {
    kind: string;
    /** The payload version the core stamped (1 when it sent none). */
    version: number;
    payload: unknown;
  }) => void;
  /**
   * Called when the core asks for an ad-hoc test run ("Test now"). Answer with
   * {@link SatelliteClient.sendTestResult} and the same `correlationId`.
   */
  onTestRun?: (message: TestRunMessage) => void;
  /** Default {@link HEARTBEAT_INTERVAL_MS}. */
  heartbeatIntervalMs?: number;
  /** Default {@link HANDSHAKE_TIMEOUT_MS}. */
  handshakeTimeoutMs?: number;
  logger?: {
    info: (msg: string) => void;
    warn: (msg: string) => void;
    error: (msg: string) => void;
    debug: (msg: string) => void;
  };
}

/**
 * WebSocket client for connecting a satellite to the core.
 * Handles authentication, heartbeats, result delivery, and reconnection.
 */
export class SatelliteClient {
  private ws: WebSocket | undefined;
  private heartbeatTimer: ReturnType<typeof setInterval> | undefined;
  private handshakeTimer: ReturnType<typeof setTimeout> | undefined;
  private reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  private reconnectAttempt = 0;
  private startTime = Date.now();
  private connected = false;
  /** Set by {@link disconnect}: this client is done and never reconnects. */
  private stopped = false;
  /** When the core last sent anything, on the monotonic clock. */
  private lastReceivedAt = 0;
  /** Whether this core confirms heartbeats and results. */
  private coreAcknowledges = false;
  /** The core announced no protocol version: it was released before 1.0. */
  private preVersioningCore = false;
  private readonly resultBuffer = new ResultBuffer();
  private readonly config: SatelliteClientConfig;
  // Script-package requests are keyed by what they ask for: lockfile hash and
  // integrity. The others carry a random request id.
  private readonly pendingManifests = new PendingRequests<ManifestReply>();
  private readonly pendingBlobs = new PendingRequests<string | null>();
  private readonly pendingRunSecrets = new PendingRequests<
    Record<string, string>
  >();
  private readonly pendingConfigSecrets = new PendingRequests<ConfigSecrets>();
  private readonly pendingCapabilitySecrets =
    new PendingRequests<CapabilitySecretVerdict>();

  constructor(config: SatelliteClientConfig) {
    this.config = config;
  }

  /**
   * Request the manifest for a lockfile hash from core (over the WS channel).
   * Resolves when the core replies, or rejects on timeout.
   */
  requestManifest(
    lockfileHash: string,
    timeoutMs = 30_000,
  ): Promise<ManifestReply> {
    return this.pendingManifests.request({
      key: lockfileHash,
      what: `the script package manifest ${lockfileHash}`,
      timeoutMs,
      send: () =>
        this.sendMessage({
          type: "request_script_package_manifest",
          lockfileHash,
        }),
    });
  }

  /** Request one blob (base64) from core. Resolves null if core lacks it. */
  requestBlob(integrity: string, timeoutMs = 60_000): Promise<string | null> {
    return this.pendingBlobs.request({
      key: integrity,
      what: `the script package file ${integrity}`,
      timeoutMs,
      send: () =>
        this.sendMessage({ type: "request_script_package_blob", integrity }),
    });
  }

  /**
   * Request just-in-time secret env for a collector run from core. Core
   * resolves the collector's declared `secretEnv` (from the satellite's own
   * assignment) and replies with the env map. Rejects on a resolution error
   * or timeout so the caller fails the run clearly rather than running
   * without the secret, and with a `ConnectionLostError` when the connection
   * goes away first. The returned env is held in memory only.
   */
  requestRunSecrets(
    input: { configId: string; collectorId: string; runId: string },
    timeoutMs = 30_000,
  ): Promise<Record<string, string>> {
    const requestId = crypto.randomUUID();
    return this.pendingRunSecrets.request({
      key: requestId,
      what: "the secrets of a check item",
      timeoutMs,
      send: () =>
        this.sendMessage({
          type: "request_run_secrets",
          requestId,
          configId: input.configId,
          collectorId: input.collectorId,
          runId: input.runId,
        }),
    });
  }

  /**
   * Request just-in-time CONFIG secrets for an assignment from core: the
   * resolved values of `x-secret` strategy/collector config fields that the
   * relayed assignment carries only as markers / references. Rejects like
   * {@link requestRunSecrets}, so the run never probes with a marker string as
   * a credential. Values are held in memory only.
   */
  requestConfigSecrets(
    input: { configId: string; runId: string },
    timeoutMs = 30_000,
  ): Promise<ConfigSecrets> {
    const requestId = crypto.randomUUID();
    return this.pendingConfigSecrets.request({
      key: requestId,
      what: "the secrets of the check",
      timeoutMs,
      send: () =>
        this.sendMessage({
          type: "request_config_secrets",
          requestId,
          configId: input.configId,
          runId: input.runId,
        }),
    });
  }

  /**
   * Request a capability's just-in-time secret from core (e.g. a scrape
   * target's bearer token). The `payload` names the resource whose secret is
   * needed (handler-validated - e.g. `{ targetId }` for "metric-scrape"); core
   * verifies the binding, resolves the secret, and replies with a
   * `capability_secret_response`. Resolves to `{ payload?, error? }` and NEVER
   * rejects: a resolution/binding failure, a timeout and a lost connection all
   * come back as `error`, so the caller always gets a verdict and decides
   * whether to skip. The secret is held in memory only for the poll interval.
   */
  async requestCapabilitySecret(
    input: { kind: string; payload: unknown },
    timeoutMs = 30_000,
  ): Promise<CapabilitySecretVerdict> {
    const requestId = crypto.randomUUID();
    try {
      return await this.pendingCapabilitySecrets.request({
        key: requestId,
        what: `the secret of ${input.kind}`,
        timeoutMs,
        send: () =>
          this.sendMessage({
            type: "capability_secret_request",
            requestId,
            kind: input.kind,
            version: capabilityPayloadVersion({ kind: input.kind }),
            payload: input.payload,
          }),
      });
    } catch (error) {
      return { error: extractErrorMessage(error) };
    }
  }

  /** Report this satellite's script-package reconcile state to core. */
  reportScriptPackageSyncState(
    state: Omit<ScriptPackageSyncStateMessage, "type">,
  ): void {
    this.sendMessage({ type: "script_package_sync_state", ...state });
  }

  /**
   * Start the connection loop. Connects and automatically reconnects on failure.
   */
  async connect(): Promise<void> {
    const wsUrl = this.buildWsUrl();
    this.config.logger?.info(`Connecting to core at ${wsUrl}...`);

    try {
      const ws = new WebSocket(wsUrl);
      this.ws = ws;
      // A socket given up on may still deliver events; they are not about the
      // connection in use anymore.
      const isCurrent = () => this.ws === ws;

      // Without this a core that accepts the connection but never answers
      // would leave the satellite connected and idle for good.
      this.handshakeTimer = setTimeout(() => {
        if (isCurrent()) this.abandon("the core did not answer the login");
      }, this.config.handshakeTimeoutMs ?? HANDSHAKE_TIMEOUT_MS);

      ws.addEventListener("open", () => {
        if (!isCurrent()) return;
        this.config.logger?.info("WebSocket connection established");
        void this.sendAuthenticate({ isCurrent });
      });

      ws.addEventListener("message", (event) => {
        if (!isCurrent()) return;
        this.lastReceivedAt = performance.now();
        this.handleMessage(String(event.data));
      });

      ws.addEventListener("close", (event) => {
        if (!isCurrent()) return;
        this.config.logger?.warn(
          `WebSocket closed: ${event.code} ${event.reason}`,
        );
        this.handleDisconnect();
      });

      ws.addEventListener("error", () => {
        if (!isCurrent()) return;
        this.config.logger?.error("WebSocket error");
      });
    } catch (error) {
      this.config.logger?.error(`Connection failed: ${String(error)}`);
      this.scheduleReconnect();
    }
  }

  /**
   * Deliver a health check result to the core: now when connected, else over
   * the next connection. It is kept until the core confirmed it.
   */
  sendResult(result: ResultMessage): void {
    const { dropped } = this.resultBuffer.push(result);
    if (dropped > 0) {
      this.config.logger?.warn(
        `Dropped ${countLabel({ count: dropped, singular: "undelivered result" })}, the oldest first: too many are waiting for the core`,
      );
    }
    this.deliverResults();
  }

  /**
   * Forward a telemetry batch to the core. Unlike `sendResult`, telemetry is
   * NOT buffered here - the TelemetryClient owns bounded per-kind buffering and
   * the credit window, and only pumps while connected. A send while
   * disconnected is a no-op (the batch stays in the TelemetryClient's buffer /
   * in-flight set and is resent on reconnect).
   */
  sendTelemetry(msg: TelemetryBatchMessage): void {
    this.sendMessage(msg);
  }

  /**
   * Answer a `test_run`. Never buffered: a test result is only useful to the
   * request still waiting for it, so a disconnected send is dropped.
   */
  sendTestResult(message: TestResultMessage): void {
    this.sendMessage(message);
  }

  /** Forward a fire-and-forget capability status update to the core. */
  sendCapabilityStatus(input: { kind: string; payload: unknown }): void {
    this.sendMessage({
      type: "capability_status",
      kind: input.kind,
      version: capabilityPayloadVersion({ kind: input.kind }),
      payload: input.payload,
    });
  }

  /** Gracefully disconnect, for good. */
  disconnect(): void {
    this.stopped = true;
    this.stopTimers();
    clearTimeout(this.reconnectTimer);
    this.connected = false;
    this.ws?.close(1000, "Client shutdown");
  }

  private handleMessage(raw: string): void {
    let msg: CoreToSatelliteMessage;
    try {
      msg = JSON.parse(raw) as CoreToSatelliteMessage;
    } catch {
      this.config.logger?.warn(`Invalid message from core: ${raw}`);
      return;
    }

    switch (msg.type) {
      case "authenticated": {
        this.config.logger?.info(
          `Authenticated as ${msg.satelliteId}, received ${countLabel({ count: msg.assignments.length, singular: "assignment" })}`,
        );
        this.preVersioningCore = msg.protocolVersion === undefined;
        this.coreAcknowledges = msg.acknowledges === true;
        this.connected = true;
        this.reconnectAttempt = 0;
        clearTimeout(this.handshakeTimer);
        this.startHeartbeat();
        this.deliverResults();
        this.config.onConnected?.();
        this.config.onAssignments(msg.assignments);
        // Durable backstop: reconcile to the assignment-carried hash on
        // every (re)connect, even if a refresh push was missed offline.
        if (msg.scriptPackagesLockfileHash !== undefined) {
          this.config.onScriptPackagesLockfileHash?.(
            msg.scriptPackagesLockfileHash,
          );
        }
        // Sandbox policy relay (durable backstop): cache the policy carried on
        // (re)connect so runs enforce the operator's cluster-wide policy. Until
        // this arrives the satellite stays fail-closed (deny egress).
        if (msg.sandboxPolicy !== undefined) {
          this.config.onSandboxPolicy?.(msg.sandboxPolicy);
        }
        break;
      }

      case "auth_failed": {
        this.config.logger?.error(`Authentication failed: ${msg.reason}`);
        // Don't reconnect on auth failure — credentials are wrong
        this.ws?.close(4001, "Auth failed");
        break;
      }

      case "config_updated": {
        this.config.logger?.info(
          `Config updated: ${countLabel({ count: msg.assignments.length, singular: "assignment" })}`,
        );
        this.config.onAssignments(msg.assignments);
        if (msg.scriptPackagesLockfileHash !== undefined) {
          this.config.onScriptPackagesLockfileHash?.(
            msg.scriptPackagesLockfileHash,
          );
        }
        break;
      }

      case "refresh_script_packages": {
        this.config.logger?.info(
          `Script packages refresh requested: ${msg.lockfileHash}`,
        );
        this.config.onScriptPackagesLockfileHash?.(msg.lockfileHash);
        break;
      }

      case "sandbox_policy": {
        // Push-on-change: replace the cached global sandbox policy so the next
        // run enforces it immediately.
        this.config.logger?.info("Received updated global sandbox policy");
        this.config.onSandboxPolicy?.(msg.policy);
        break;
      }

      case "script_package_manifest": {
        this.pendingManifests.resolve({
          key: msg.lockfileHash,
          value: { entries: msg.entries, bunLock: msg.bunLock },
        });
        break;
      }

      case "script_package_blob": {
        this.pendingBlobs.resolve({ key: msg.integrity, value: msg.data });
        break;
      }

      case "run_secrets": {
        if (msg.error !== undefined || msg.env === undefined) {
          this.pendingRunSecrets.reject({
            key: msg.requestId,
            error: new Error(
              msg.error ?? "Required secret not available on this satellite",
            ),
          });
        } else {
          this.pendingRunSecrets.resolve({
            key: msg.requestId,
            value: msg.env,
          });
        }
        break;
      }

      case "test_run": {
        this.config.onTestRun?.(msg);
        break;
      }

      case "config_secrets": {
        if (msg.error === undefined) {
          this.pendingConfigSecrets.resolve({
            key: msg.requestId,
            value: {
              strategy: msg.strategy ?? {},
              collectors: msg.collectors ?? {},
            },
          });
        } else {
          this.pendingConfigSecrets.reject({
            key: msg.requestId,
            error: new Error(msg.error),
          });
        }
        break;
      }

      case "capability_secret_response": {
        // A verdict either way: success (`payload`) or failure (`error`).
        this.pendingCapabilitySecrets.resolve({
          key: msg.requestId,
          value: { payload: msg.payload, error: msg.error },
        });
        break;
      }

      case "heartbeat_ack": {
        // Receiving it was the point, see `lastReceivedAt`.
        break;
      }

      case "result_ack": {
        this.resultBuffer.confirm(msg.resultId);
        this.deliverResults();
        break;
      }

      case "telemetry_ack": {
        this.config.onTelemetryAck?.(msg);
        break;
      }

      case "capability_config": {
        this.config.onCapabilityConfig?.({
          kind: fromPreVersioningKind({ kind: msg.kind }),
          version: msg.version ?? 1,
          payload: msg.payload,
        });
        break;
      }

      case "shutdown": {
        this.config.logger?.warn(`Shutdown requested: ${msg.reason}`);
        this.ws?.close(1000, "Shutdown requested");
        break;
      }
    }
  }

  /**
   * Give up on a connection that is open but dead, and start over. A close
   * event cannot be waited for: it needs an answer from the other side.
   */
  private abandon(reason: string): void {
    this.config.logger?.warn(`Closing the connection: ${reason}`);
    const ws = this.ws;
    this.ws = undefined;
    // Bun's own method: `close()` would wait for the peer's answer.
    if (ws && "terminate" in ws && typeof ws.terminate === "function") {
      ws.terminate();
    }
    this.handleDisconnect();
  }

  private handleDisconnect(): void {
    this.connected = false;
    this.stopTimers();
    // First: whatever runs next must already see the connection as gone.
    this.config.onDisconnect?.();
    this.resultBuffer.connectionLost();
    for (const pending of [
      this.pendingManifests,
      this.pendingBlobs,
      this.pendingRunSecrets,
      this.pendingConfigSecrets,
      this.pendingCapabilitySecrets,
    ]) {
      pending.connectionLost();
    }
    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    if (this.stopped) return;
    const delay = this.calculateBackoff();
    this.reconnectAttempt++;
    this.config.logger?.info(
      `Reconnecting in ${delay}ms (attempt ${this.reconnectAttempt})...`,
    );
    this.reconnectTimer = setTimeout(() => void this.connect(), delay);
  }

  /**
   * Exponential backoff with jitter.
   * Delay = min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * 2^attempt) ± jitter
   */
  private calculateBackoff(): number {
    const exponential = RECONNECT_BASE_MS * 2 ** this.reconnectAttempt;
    const capped = Math.min(exponential, RECONNECT_MAX_MS);
    // Add ±25% jitter
    const jitter = capped * 0.25 * (Math.random() * 2 - 1);
    return Math.round(capped + jitter);
  }

  /** The readiness report for a message, or nothing when it cannot be built. */
  private async readinessFields(): Promise<{
    strategyReadiness?: SatelliteStrategyReadinessMap;
  }> {
    if (!this.config.strategyReadiness) return {};
    try {
      return { strategyReadiness: await this.config.strategyReadiness() };
    } catch (error) {
      this.config.logger?.warn(
        `Could not read strategy readiness: ${extractErrorMessage(error)}`,
      );
      return {};
    }
  }

  private async sendAuthenticate({
    isCurrent,
  }: {
    isCurrent: () => boolean;
  }): Promise<void> {
    const readiness = await this.readinessFields();
    if (!isCurrent()) return;
    this.sendMessage({
      type: "authenticate",
      clientId: this.config.clientId,
      token: this.config.token,
      protocolVersion: SATELLITE_PROTOCOL_VERSION,
      ...(this.config.capabilities && this.config.capabilities.length > 0
        ? { capabilities: this.config.capabilities }
        : {}),
      ...readiness,
    });
  }

  private async sendHeartbeat(): Promise<void> {
    const readiness = await this.readinessFields();
    if (!this.connected || this.ws?.readyState !== WebSocket.OPEN) return;
    this.sendMessage({
      type: "heartbeat",
      version: this.config.version,
      uptimeSeconds: Math.round((Date.now() - this.startTime) / 1000),
      ...(this.config.capabilities && this.config.capabilities.length > 0
        ? { capabilities: this.config.capabilities }
        : {}),
      ...readiness,
    });
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    const intervalMs = this.config.heartbeatIntervalMs ?? HEARTBEAT_INTERVAL_MS;
    this.heartbeatTimer = setInterval(() => {
      if (!this.connected || this.ws?.readyState !== WebSocket.OPEN) return;
      const silentMs = performance.now() - this.lastReceivedAt;
      if (this.coreAcknowledges && silentMs > MAX_SILENT_HEARTBEATS * intervalMs) {
        this.abandon(
          `nothing received for ${Math.round(silentMs / 1000)} s`,
        );
        return;
      }
      void this.sendHeartbeat();
      // Sends again what the core did not confirm in time.
      this.deliverResults();
    }, intervalMs);
  }

  private stopTimers(): void {
    clearTimeout(this.handshakeTimer);
    this.stopHeartbeat();
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = undefined;
    }
  }

  /** Send every result that is due, as far as the core keeps up with them. */
  private deliverResults(): void {
    if (!this.connected || this.ws?.readyState !== WebSocket.OPEN) {
      this.config.logger?.debug(
        `Buffered results: ${this.resultBuffer.size}`,
      );
      return;
    }
    const { messages, abandoned } = this.resultBuffer.take({
      confirms: this.coreAcknowledges,
    });
    for (const message of messages) this.sendMessage(message);
    if (abandoned > 0) {
      this.config.logger?.warn(
        `Gave up ${countLabel({ count: abandoned, singular: "result" })} the core never confirmed`,
      );
    }
  }

  /** Whether there was an open socket to write the message to. */
  private sendMessage(msg: SatelliteToCoreMessage): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN) return false;
    const wire =
      this.preVersioningCore && "kind" in msg
        ? { ...msg, kind: toPreVersioningKind({ kind: msg.kind }) }
        : msg;
    this.ws.send(JSON.stringify(wire));
    return true;
  }

  private buildWsUrl(): string {
    const base = this.config.coreUrl
      .replace(/^http:/, "ws:")
      .replace(/^https:/, "wss:");
    return `${base.replace(/\/$/, "")}/api/ws/satellite`;
  }
}
