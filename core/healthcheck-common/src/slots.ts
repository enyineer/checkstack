import { pluginMetadata } from "./plugin-metadata";
import { createSlot, type SlotOrdering } from "@checkstack/frontend-api";
import type { HealthCheckRun } from "./schemas";

/**
 * Slot for read-only metadata on a health-check configuration's detail/history
 * view. Use for quiet, contextual facts about the configuration — e.g.
 * auth-frontend contributes a "who can change this" access indicator.
 * Extensions receive the configuration id.
 *
 * @example
 * // const ext = extensionScope({ plugin: pluginMetadata });
 * extensions: [
 *   ext.slot(HealthCheckConfigDetailsSlot, {
 *     id: "healthcheck-config-details",
 *     component: ({ configurationId }) => <MyMeta configurationId={configurationId} />,
 *   }),
 * ]
 */
export const HealthCheckConfigDetailsSlot = createSlot<{
  configurationId: string;
}>({ plugin: pluginMetadata, id: "config-details" });

/**
 * Slot on the run detail panel (single-run view) for other plugins to add
 * per-run actions or context - e.g. tracestream-frontend contributes a
 * "View trace" jump when a collector recorded a `traceId` for the run (use
 * `extractRunTraceIds` from this package to read them). Fillers MUST
 * self-hide (render null) when they have nothing to offer for the run; the
 * host mounts every filler for every run.
 *
 * The `run` context value is the panel's already-loaded run (referentially
 * stable - straight from the query cache).
 *
 * @example
 * extensions: [
 *   ext.slot(RunDetailExtrasSlot, {
 *     id: "run-detail-extras",
 *     component: ({ run }) => <MyRunAction run={run} />,
 *   }),
 * ]
 */
export const RunDetailExtrasSlot = createSlot<{
  /** The run shown in the detail panel (already loaded by the host). */
  run: HealthCheckRun;
}>({ plugin: pluginMetadata, id: "run-detail-extras" });

/** What a {@link ResultViewerSlot} filler receives: one collector's result. */
export interface ResultViewerSlotContext {
  /** Collector entry id (also the envelope section id of its result). */
  entryId: string;
  /** Collector display name. */
  label: string;
  /** The stored result fields (no `_` annotations). Parse before reading. */
  value: Record<string, unknown>;
  /** `inspect` reads; `pick` turns values into "add rule" buttons. */
  mode: "inspect" | "pick";
  /** Pick mode: called with the path (`$.<field>`) and value of a click. */
  onPick?: (pick: { sectionId: string; path: string; value: unknown; label?: string }) => void;
  /** Paths (`$.<field>`) a failing rule points at, for marking. */
  failingPaths: ReadonlyArray<string>;
}

/** Registration metadata of a {@link ResultViewerSlot} filler. */
export interface ResultViewerSlotMetadata extends SlotOrdering {
  /** The `ResultViewerKind` id this filler renders (e.g. "healthcheck.tlsCertificateChain"). */
  viewerKind: string;
  /**
   * OVERRIDE strength: the HIGHER `precedence` wins when several fillers render
   * the same kind (default 0). A plugin outranks a built-in viewer with a
   * higher one.
   */
  precedence?: number;
}

/**
 * Custom per-collector result viewers. A collector names a viewer kind on its
 * result contract; the runs viewer and Test now render that collector's
 * result with the HIGHEST-`precedence` filler for the kind, then fall back to the
 * generic `ResultViewer`, then Raw. Fillers must handle partial data (parse
 * `value` with the kind's schema) and render on an opaque surface.
 *
 * @example
 * extensions: [
 *   ext.slot(ResultViewerSlot, {
 *     id: "tls-certificate-chain",
 *     metadata: { viewerKind: tlsCertificateChainViewer.id, precedence: 0 },
 *     component: (props) => <TlsChainView {...props} />,
 *   }),
 * ]
 */
export const ResultViewerSlot = createSlot<
  ResultViewerSlotContext,
  ResultViewerSlotMetadata
>({ plugin: pluginMetadata, id: "result-viewer" });

/**
 * Pick the filler for a viewer kind: the highest `precedence` among the fillers
 * registered for it (the slot's deterministic order breaks ties: the first wins).
 * Undefined when none matches, so the caller falls back to the generic view.
 */
export function pickResultViewerFiller<
  T extends { metadata?: ResultViewerSlotMetadata },
>({
  fillers,
  viewerKind,
}: {
  fillers: ReadonlyArray<T>;
  viewerKind: string | undefined;
}): T | undefined {
  if (!viewerKind) return undefined;
  let best: T | undefined;
  for (const filler of fillers) {
    if (filler.metadata?.viewerKind !== viewerKind) continue;
    if (!best || (filler.metadata.precedence ?? 0) > (best.metadata?.precedence ?? 0)) {
      best = filler;
    }
  }
  return best;
}
