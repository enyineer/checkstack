/**
 * Pod-local listener lifecycle manager.
 *
 * A "listener" source type holds a long-lived inbound socket (syslog, a TCP
 * collector) that physically lives on ONE pod. This manager runs one listener
 * per ENABLED listener-mode instance ON THIS POD, keyed in a pod-local Map of
 * `sourceId -> stop handle`.
 *
 * STATE & SCALE (see `.claude/rules/state-and-scale.md`): the handle Map is
 * genuinely pod-local INFRASTRUCTURE - a socket this pod holds - NOT a queryable
 * source of truth. The durable truth is the `telemetry_sources` row; each pod
 * independently starts a listener for every enabled instance. Pods that share a
 * host cannot all bind one port: a pod that finds the port taken while another
 * one runs the listener records nothing, and takes over when that one is gone.
 *
 * The pod(s) that listen stamp the row on start and every
 * {@link LISTENER_CHECK_INTERVAL_MS} (`markListening`), which also ends an earlier
 * failure. That stamp is how the others know somebody listens.
 *
 * Cross-pod convergence rides the `telemetrySourceReconcileHook` (broadcast):
 * every pod reconciles the affected source on create/update/delete. The same
 * interval compares the rows with what runs here, which repairs a missed event
 * and tries a failed start again. All work on one source runs one at a time, so
 * no start can lose track of the listener of another.
 *
 * PARALLEL INSTANCES (see `.claude/rules/pr-preview.md`): a listener binds a
 * host port, which - unlike redis/queue state - cannot be namespaced. A
 * secondary (namespaced) instance shares the host with the default dev instance,
 * so it would RACE it for the same listener ports. The manager therefore starts
 * NO listeners at all on a non-default instance (the semantics the deleted
 * logstream syslog listener carried per-listener, re-homed here so it covers
 * EVERY listener source type uniformly).
 */

import { z } from "zod";
import type { InstanceRuntime } from "@checkstack/backend-api";
import { extractErrorMessage, type Logger } from "@checkstack/common";
import type { EventBus, HookUnsubscribe } from "@checkstack/backend-api";
import type { SourceBinding } from "@checkstack/telemetry-common";
import { createBoundSink } from "./bound-sink";
import { resolveRunnableConfig } from "./service";
import { truncateError } from "./runner";
import { telemetrySourceReconcileHook } from "./events";
import type { SourceSecretStore } from "./secrets";
import type { RegisteredTelemetrySourceType, TelemetrySinkRegistry, TelemetrySourceRegistry } from "./extension-points";

/** The row shape a listener needs to start. */
export interface ListenerRow {
  id: string;
  sourceTypeId: string;
  enabled: boolean;
  /** 0 when the last start of any pod worked. */
  consecutiveFailures: number;
  /** When a pod last reported a running (or failed) listener. */
  lastRunAt: Date | null;
  config: Record<string, unknown>;
  bindings: SourceBinding[];
}

/**
 * Seam over the shared row: enumerate startable rows, load one, and record that
 * a listener runs or could not start. DB-backed in setup, faked in tests.
 */
export interface ListenerStore {
  /** Every ENABLED instance (the manager filters to those with a listener seam). */
  listStartable(): Promise<ListenerRow[]>;
  get(sourceId: string): Promise<ListenerRow | null>;
  markFailure(input: {
    sourceId: string;
    at: Date;
    error: string;
  }): Promise<void>;
  /** This pod runs the listener: stamps the row and ends earlier failures. */
  markListening(input: { sourceId: string; at: Date }): Promise<void>;
}

/** How often a pod reports its listeners and compares them with the rows. */
export const LISTENER_CHECK_INTERVAL_MS = 60_000;

/** A stamp younger than this means the listener runs on some pod. */
const LISTENING_FRESH_MS = 2.5 * LISTENER_CHECK_INTERVAL_MS;

/** How long the pod that got the port may take to stamp the row. */
const PORT_TAKEN_GRACE_MS = 2000;

const PortTakenSchema = z.object({ code: z.literal("EADDRINUSE") });

function isPortTaken(error: unknown): boolean {
  return (
    PortTakenSchema.safeParse(error).success ||
    extractErrorMessage(error).includes("EADDRINUSE")
  );
}

/** What a listener was started with, to notice a change that no event brought. */
function startInput({ sourceTypeId, config, bindings }: ListenerRow): string {
  return JSON.stringify([sourceTypeId, config, bindings]);
}

export interface ListenerManager {
  /** Start enabled listeners on this pod and subscribe to the convergence hook. */
  start(): Promise<void>;
  /** Stop every listener on this pod and unsubscribe. */
  stop(): Promise<void>;
  /** Reconcile ONE source (stop, then start if it should run). Exposed for tests. */
  reconcileSource(input: { sourceId: string }): Promise<void>;
  /**
   * Stop every listener this pod runs for one source type (its plugin was
   * uninstalled). The rows stay; a reinstall starts them again on reconcile.
   */
  stopForType(input: { sourceTypeId: string }): Promise<void>;
  /** One pass of the periodic check. Exposed for tests. */
  check(): Promise<void>;
}

export function createListenerManager({
  store,
  sourceRegistry,
  sinkRegistry,
  secretStore,
  instanceRuntime,
  eventBus,
  logger,
  now = () => new Date(),
  checkIntervalMs = LISTENER_CHECK_INTERVAL_MS,
  portTakenGraceMs = PORT_TAKEN_GRACE_MS,
}: {
  store: ListenerStore;
  sourceRegistry: TelemetrySourceRegistry;
  sinkRegistry: TelemetrySinkRegistry;
  secretStore: SourceSecretStore;
  /** Tells the manager whether it runs as the default instance; a namespaced
   * secondary instance starts NO listeners (host-port isolation). */
  instanceRuntime: InstanceRuntime;
  eventBus?: EventBus;
  logger: Logger;
  now?: () => Date;
  checkIntervalMs?: number;
  portTakenGraceMs?: number;
}): ListenerManager {
  /** Pod-local: the listeners THIS pod holds, by source id. */
  const running = new Map<
    string,
    {
      stop: () => void | Promise<void>;
      sourceTypeId: string;
      /** See {@link startInput}. */
      startedWith: string;
    }
  >();
  /** Pod-local: the last queued work per source, so it runs one at a time. */
  const queues = new Map<string, Promise<void>>();
  let unsubscribe: HookUnsubscribe | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;
  let stopping = false;

  function enqueue(sourceId: string, work: () => Promise<void>): Promise<void> {
    const result = (queues.get(sourceId) ?? Promise.resolve()).then(work);
    // The next one runs whether or not this one failed; the caller sees the error.
    const settled = result.then(
      () => {},
      () => {},
    );
    queues.set(sourceId, settled);
    void settled.then(() => {
      if (queues.get(sourceId) === settled) queues.delete(sourceId);
    });
    return result;
  }


  async function stopHandle(sourceId: string): Promise<void> {
    const held = running.get(sourceId);
    if (!held) return;
    running.delete(sourceId);
    try {
      await held.stop();
    } catch (error) {
      logger.warn(
        `telemetry: listener stop failed for ${sourceId}: ${String(error)}`,
      );
    }
  }

  /** Has a pod reported a running listener since `since`? */
  async function runsElsewhere({
    sourceId,
    since,
  }: {
    sourceId: string;
    since: number;
  }): Promise<boolean> {
    if (portTakenGraceMs > 0) await Bun.sleep(portTakenGraceMs);
    const row = await store.get(sourceId);
    return (
      row !== null &&
      row.consecutiveFailures === 0 &&
      row.lastRunAt !== null &&
      row.lastRunAt.getTime() >= since
    );
  }

  async function startListener({
    row,
    type,
    changed,
  }: {
    row: ListenerRow;
    type: RegisteredTelemetrySourceType;
    /** The source was just saved: a stamp from before says nothing about it. */
    changed: boolean;
  }): Promise<void> {
    const startedAt = now().getTime();
    let stop: () => void | Promise<void>;
    try {
      const config = await resolveRunnableConfig({
        type,
        config: row.config,
        sourceId: row.id,
        secretStore,
      });
      const { sink } = createBoundSink({
        bindings: row.bindings,
        sinkRegistry,
        sourceRef: { sourceId: row.id, sourceTypeId: row.sourceTypeId },
      });
      stop = await type.listener!.start({ config, sink, logger });
    } catch (error) {
      if (
        isPortTaken(error) &&
        (await runsElsewhere({
          sourceId: row.id,
          // Clocks of two pods differ a little.
          since: startedAt - (changed ? 5000 : LISTENING_FRESH_MS),
        }))
      ) {
        logger.debug(
          `telemetry: listener ${row.id} already runs in another process on this host`,
        );
        return;
      }
      // A start failure (a taken port, bad config) is recorded, never fatal.
      await store.markFailure({
        sourceId: row.id,
        at: now(),
        error: truncateError(`listener start failed: ${extractErrorMessage(error)}`),
      });
      logger.warn(
        `telemetry: listener start failed for ${row.id}: ${String(error)}`,
      );
      return;
    }
    running.set(row.id, {
      stop,
      sourceTypeId: row.sourceTypeId,
      startedWith: startInput(row),
    });
    await markListening(row.id);
  }

  async function markListening(sourceId: string): Promise<void> {
    try {
      await store.markListening({ sourceId, at: now() });
    } catch (error) {
      // The next check stamps it.
      logger.warn(
        `telemetry: could not record that listener ${sourceId} runs: ${String(error)}`,
      );
    }
  }

  /**
   * Make this pod match the row. `restart` also replaces a listener that looks
   * current (a secret can change without a trace in the row).
   */
  async function converge({
    sourceId,
    restart,
  }: {
    sourceId: string;
    restart: boolean;
  }): Promise<void> {
    if (restart) await stopHandle(sourceId);
    const row = await store.get(sourceId);
    const type = row?.enabled ? sourceRegistry.get(row.sourceTypeId) : undefined;
    if (!row || !type?.listener || stopping) {
      await stopHandle(sourceId);
      return;
    }
    const held = running.get(sourceId);
    if (held?.startedWith === startInput(row)) {
      await markListening(sourceId);
      return;
    }
    await stopHandle(sourceId);
    await startListener({ row, type, changed: restart || held !== undefined });
  }

  const reconcileSource: ListenerManager["reconcileSource"] = ({ sourceId }) =>
    enqueue(sourceId, () => converge({ sourceId, restart: true }));

  async function check(): Promise<void> {
    const rows = await store.listStartable();
    const wanted = rows.filter(
      (row) => row.enabled && sourceRegistry.get(row.sourceTypeId)?.listener,
    );
    const sourceIds = new Set([...wanted.map(({ id }) => id), ...running.keys()]);
    await Promise.all(
      [...sourceIds].map((sourceId) =>
        enqueue(sourceId, () => converge({ sourceId, restart: false })),
      ),
    );
  }

  function checkAndLog(): void {
    check().catch((error: unknown) => {
      logger.warn(
        `telemetry: checking the listeners failed: ${extractErrorMessage(error)}`,
      );
    });
  }

  return {
    reconcileSource,
    check,
    async stopForType({ sourceTypeId }) {
      const affected = [...running].filter(
        ([, held]) => held.sourceTypeId === sourceTypeId,
      );
      await Promise.all(
        affected.map(([sourceId]) => enqueue(sourceId, () => stopHandle(sourceId))),
      );
    },
    async start() {
      // A namespaced secondary instance (PR preview) shares the host with the
      // default instance; host-bound listener ports cannot be namespaced, so it
      // starts none - and does NOT subscribe to the convergence hook, so a later
      // source CRUD cannot start one on this instance either.
      if (!instanceRuntime.isDefault) {
        logger.info(
          "telemetry: listeners not started on a secondary instance (port isolation)",
        );
        return;
      }
      // Subscribed before the rows are read, so a save in between is not missed.
      if (eventBus) {
        try {
          unsubscribe = await eventBus.subscribe({
            hook: telemetrySourceReconcileHook,
            listener: async ({ sourceId }) => {
              await reconcileSource({ sourceId });
            },
            options: { mode: "broadcast" },
          });
        } catch (error) {
          logger.warn(
            `telemetry: listener manager failed to subscribe to source-changed hook: ${String(error)}`,
          );
        }
      }
      timer = setInterval(checkAndLog, checkIntervalMs);
      timer.unref();
      await check();
    },
    async stop() {
      stopping = true;
      clearInterval(timer);
      try {
        await unsubscribe?.();
      } catch (error) {
        logger.debug(
          `telemetry: listener manager unsubscribe failed: ${String(error)}`,
        );
      }
      // A start still in the queue sees `stopping` and does nothing.
      await Promise.all(
        [...new Set([...running.keys(), ...queues.keys()])].map((sourceId) =>
          enqueue(sourceId, () => stopHandle(sourceId)),
        ),
      );
    },
  };
}
