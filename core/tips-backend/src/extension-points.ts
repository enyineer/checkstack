import { createExtensionPoint } from "@checkstack/backend-api";
import type { TourContribution } from "@checkstack/tips-common";

/**
 * Plugins contribute their welcome-tour chapters here so the assistant can list
 * and explain them (`tour.listMyChapters`). The chapters are the SAME objects
 * the plugin's frontend contributes to the `TourChaptersSlot`: one definition
 * for UI and AI, owned by the feature's plugin (see `.claude/rules/ai-parity.md`).
 */
export interface TourChapterExtensionPoint {
  register(contribution: TourContribution): void;
}

/**
 * Contribute welcome-tour chapters so the assistant can list and explain
 * them.
 */
export const tourChapterExtensionPoint =
  createExtensionPoint<TourChapterExtensionPoint>("tips.tourChapters");
