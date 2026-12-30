import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import {
  ForeignSignalsSlot,
  pluginRegistry,
  type ForeignSignalsMetadata,
} from "@checkstack/frontend-api";
import { getExtensionOwner } from "@checkstack/frontend-api/host";
import {
  useSignalReconnected,
  useSubscribeAllSignals,
} from "@checkstack/signal-frontend";
import {
  createInvalidationCoalescer,
  globalTimerScheduler,
  type InvalidationCoalescer,
} from "./invalidation-coalescer";
import {
  invalidateTarget,
  invalidationBucketKey,
  pluginIdsInCache,
  resolveEnvelopeResourceId,
  type InvalidationTarget,
} from "./signal-invalidation";
import {
  createPauseBuffer,
  scopePauseStore,
  type PauseBuffer,
} from "../shell/scope/pause-store";
import { scopeReconnectStore } from "../shell/scope/reconnect-store";

/**
 * Trailing debounce window for coalescing invalidations.
 *
 * During active health checking, many `healthcheck` signals arrive in a short
 * burst; without coalescing each one invalidates `[["healthcheck"]]` and every
 * catalog subscriber refetches `getBulkSystemHealthStatus` over and over. 300ms
 * collapses such a burst into a single trailing refetch while staying well below
 * human-perceptible latency, so an isolated lone signal still refreshes the UI
 * within a third of a second.
 */
const INVALIDATION_WINDOW_MS = 300;

/**
 * The longest an invalidation waits. A large instance completes a health check
 * run more often than every 300ms, all day: without this limit the window would
 * never close and an open page would keep its old state.
 */
const INVALIDATION_MAX_WAIT_MS = 2000;

/**
 * The catch-up after a reconnect starts after a random delay up to this long: a
 * rolling deploy reconnects every browser at once.
 */
const RECONNECT_SPREAD_MS = 3000;

/**
 * Subscribes to every incoming signal and invalidates the matching plugin's
 * react-query cache (`[[pluginId]]`).
 *
 * Two invalidation passes per signal:
 *   1. Always invalidate the OWNING plugin's queries (auto, no registration).
 *   2. Invalidate any other plugin that opted in through a `ForeignSignalsSlot`
 *      extension.
 *
 * Scope of pass 1 comes from the message itself: the backend computes the
 * signal's `resourceKey` (from the `scope` the signal declared) and sends it in
 * the envelope, so the frontend keeps no registry of signals.
 *   - A message WITH a `resourceKey` => RESOURCE-SCOPED: only queries whose key
 *     contains that id, plus list queries (input names no resource) and queries
 *     that opted in with `meta: { signalScope: "plugin" }`, are invalidated. So
 *     a viewer on stream A's detail page is untouched when stream B ingests.
 *   - A message without one => PLUGIN-WIDE: the whole `[[pluginId]]` cache. The
 *     signal chose this deliberately with `scope: "plugin"`; forgetting to
 *     choose is a type error in `createSignal`.
 *
 * Foreign (pass 2) invalidation is always blanket - a foreign subscriber opts
 * into a plugin's reactivity wholesale and its own queries are not keyed on the
 * originating plugin's resource ids.
 *
 * Both passes are routed through a per-bucket trailing-debounce coalescer keyed
 * on `pluginId` + `resourceId`, so a burst of signals for the SAME resource
 * triggers a single `invalidateQueries` (a stream that never pauses, one every
 * two seconds), while distinct resources stay
 * independent (stream A's burst never collapses stream B's, nor degrades into a
 * blanket invalidation). Invalidation is idempotent, so this is
 * correctness-preserving - it only removes redundant refetches. A refetch that
 * still runs is never canceled (see {@link invalidateTarget}).
 *
 * When the live connection comes back after an interruption, the queries of
 * every plugin are invalidated the same way, after a random delay. Until a
 * page's data is loaded again the freshness marker says "Stale".
 *
 * Renders nothing. Mount once near the QueryClientProvider so its useQueryClient
 * call resolves to the same client used by the rest of the app.
 */
export function SignalAutoInvalidator(): React.ReactNode {
  const queryClient = useQueryClient();
  const foreignSubscriberPluginIds = useForeignSignalMap();

  // The coalescer's `flush` closes over the latest queryClient via a ref, so a
  // single coalescer instance lives for the component's lifetime without ever
  // capturing a stale client.
  const queryClientRef = useRef(queryClient);
  queryClientRef.current = queryClient;

  const coalescerRef = useRef<InvalidationCoalescer<InvalidationTarget> | null>(
    null,
  );
  if (coalescerRef.current === null) {
    coalescerRef.current = createInvalidationCoalescer({
      windowMs: INVALIDATION_WINDOW_MS,
      maxWaitMs: INVALIDATION_MAX_WAIT_MS,
      scheduler: globalTimerScheduler,
      keyOf: invalidationBucketKey,
      flush: ({ job }) =>
        void invalidateTarget({ queryClient: queryClientRef.current, target: job }),
    });
  }

  // While the global scope is paused ("Paused at 14:22"), invalidations are
  // held (deduplicated per bucket) and released on resume, so a paused page
  // does not change under the user.
  const bufferRef = useRef<PauseBuffer<InvalidationTarget> | null>(null);
  if (bufferRef.current === null) {
    bufferRef.current = createPauseBuffer<InvalidationTarget>({
      isPaused: scopePauseStore.isPaused,
      keyOf: invalidationBucketKey,
      run: (job) => coalescerRef.current?.schedule({ job }),
    });
  }

  const catchUpRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );

  useEffect(() => {
    const unsubscribe = scopePauseStore.subscribe((paused) => {
      if (!paused) bufferRef.current?.flush();
    });
    return () => {
      unsubscribe();
      clearTimeout(catchUpRef.current);
      coalescerRef.current?.dispose();
      coalescerRef.current = null;
    };
  }, []);

  useSubscribeAllSignals(({ signalId, pluginId, resourceKey }) => {
    const buffer = bufferRef.current;
    if (!buffer) return;
    const coalescer = { schedule: ({ job }: { job: InvalidationTarget }) => buffer.submit(job) };

    // Owning plugin: resource-scoped when the backend sent a resourceKey,
    // plugin-wide otherwise.
    const resourceId = resolveEnvelopeResourceId({ resourceKey });
    coalescer.schedule({ job: { pluginId, resourceId } });

    // Foreign subscribers: always blanket (resourceId undefined).
    const subscriberPluginIds = foreignSubscriberPluginIds.get(signalId);
    if (subscriberPluginIds) {
      for (const subscriberPluginId of subscriberPluginIds) {
        coalescer.schedule({ job: { pluginId: subscriberPluginId } });
      }
    }
  });

  // Signals sent while the connection was down are not repeated, so every
  // plugin with data on the page may have changed.
  useSignalReconnected(() => {
    scopeReconnectStore.markReconnected(new Date());
    clearTimeout(catchUpRef.current);
    catchUpRef.current = setTimeout(() => {
      for (const pluginId of pluginIdsInCache({ queryClient })) {
        bufferRef.current?.submit({ pluginId });
      }
    }, Math.random() * RECONNECT_SPREAD_MS);
  });

  return null;
}

/**
 * Builds a `signalId → Set<pluginId>` map from the `ForeignSignalsSlot`
 * contributions of all currently registered plugins. Rebuilds when plugins
 * are dynamically loaded or unloaded.
 */
function useForeignSignalMap(): Map<string, Set<string>> {
  const [map, setMap] = useState<Map<string, Set<string>>>(() =>
    buildForeignSignalMap(),
  );

  useEffect(() => {
    return pluginRegistry.subscribe(() => {
      setMap(buildForeignSignalMap());
    });
  }, []);

  return map;
}

function buildForeignSignalMap(): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  for (const extension of pluginRegistry.getExtensions(ForeignSignalsSlot.id)) {
    const subscriber = getExtensionOwner({ extension });
    const { signals } = extension.metadata as ForeignSignalsMetadata;
    if (subscriber === undefined) continue;
    for (const signal of signals) {
      let subscribers = map.get(signal.id);
      if (!subscribers) {
        subscribers = new Set();
        map.set(signal.id, subscribers);
      }
      subscribers.add(subscriber);
    }
  }
  return map;
}
