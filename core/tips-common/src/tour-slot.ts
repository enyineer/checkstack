import {
  createSlot,
  createSlotExtension,
  type Extension,
} from "@checkstack/frontend-api";
import type { TourContribution } from "./tour";

/**
 * Metadata of a {@link TourChaptersSlot} extension: what one plugin adds to the
 * welcome tour. The extension's component is a no-op; the tour reads `metadata`.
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
 * Plugins contribute tour chapters here. The tips frontend owns the panel, the
 * Home welcome card, the "new for you" prompt and the help menu; it never
 * imports the plugins that fill the slot.
 */
export const TourChaptersSlot = createSlot<undefined, TourChaptersMetadata>(
  "tips.tour.chapters",
);

/**
 * The extension a plugin adds to {@link TourChaptersSlot}. Pass your
 * `defineTourContribution` result (and optionally done-detection hooks).
 */
export function tourChaptersExtension({
  id,
  contribution,
  stepDone,
}: {
  id: string;
  contribution: TourContribution;
  stepDone?: TourChaptersMetadata["stepDone"];
}): Extension<typeof TourChaptersSlot> {
  return createSlotExtension(TourChaptersSlot, {
    id,
    metadata: { contribution, stepDone },
    component: () => null,
  });
}
