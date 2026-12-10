import { createSlot, TOUR_CHAPTERS_SLOT_ID } from "@checkstack/frontend-api";
import type { TourContribution } from "./tour";

/**
 * Metadata of a {@link TourChaptersSlot} extension: what one plugin adds to the
 * welcome tour. The extension has no component; the tour reads `metadata`.
 */
export interface TourChaptersMetadata {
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
 * Plugins contribute tour chapters here by declaring `tour: { contribution,
 * stepDone? }` on `createFrontendPlugin` (the extension, `<pluginId>.tour`, is
 * built for them). The tips frontend owns the panel, the Home welcome card, the
 * "new for you" prompt and the help menu; it never imports the plugins that
 * fill the slot.
 */
export const TourChaptersSlot = createSlot<undefined, TourChaptersMetadata>(
  TOUR_CHAPTERS_SLOT_ID,
);
