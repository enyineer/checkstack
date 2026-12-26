import { pluginMetadata } from "./plugin-metadata";
import {
  createSlot,
  type Extension,
  type ExtensionScope,
  type SlotOrdering,
} from "@checkstack/frontend-api";
import type { TourContribution } from "./tour";

/**
 * Metadata of a {@link TourChaptersSlot} extension: what one plugin adds to the
 * welcome tour. The extension has no component; the tour reads `metadata`.
 */
export interface TourChaptersMetadata extends SlotOrdering {
  contribution: TourContribution;
  /**
   * Optional done detection, keyed `<chapterId>/<stepId>`. Each value is a
   * React hook (called from a per-step component, so the hook count is stable)
   * returning true when the step is really done, false when not yet, and
   * `undefined` while unknown. Keep these on queries the page already makes.
   */
  stepDone?: Record<string, () => boolean | undefined>;
}

/**
 * Plugins contribute tour chapters here with {@link defineTourChapters} (the
 * extension is `<pluginId>.tour`). The tips frontend owns the panel, the Home
 * welcome card, the "new for you" prompt and the help menu; it never imports the
 * plugins that fill the slot.
 */
export const TourChaptersSlot = createSlot<undefined, TourChaptersMetadata>({ plugin: pluginMetadata, id: "tour.chapters" });

/**
 * A plugin's chapters of the welcome tour, as the extension to list in its
 * `extensions`.
 *
 * @example
 * ```ts
 * const useHasIncident = () => {
 *   const incidents = usePluginClient(IncidentApi).listIncidents.useGatedQuery({});
 *   return incidents.state === "ready" && incidents.data.total > 0;
 * };
 *
 * extensions: [
 *   defineTourChapters({
 *     scope: ext,
 *     contribution: incidentTourContribution,
 *     stepDone: { "incident.first-steps/open": useHasIncident },
 *   }),
 * ]
 * ```
 */
export function defineTourChapters({
  scope,
  contribution,
  stepDone,
}: {
  scope: ExtensionScope;
  contribution: TourContribution;
  stepDone?: TourChaptersMetadata["stepDone"];
}): Extension<typeof TourChaptersSlot> {
  return scope.metadata(TourChaptersSlot, {
    id: "tour",
    metadata: { contribution, stepDone },
  });
}
