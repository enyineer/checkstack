import { pluginMetadata } from "@checkstack/tips-common";
import { createExtensionPoint } from "@checkstack/backend-api";
import type { TourContribution } from "@checkstack/tips-common";

/**
 * Plugins contribute their welcome-tour chapters here so the assistant can list
 * and explain them (`tour.listMyChapters`). The chapters are the SAME objects
 * the plugin's frontend contributes to the `TourChaptersSlot`: one definition
 * for UI and AI, owned by the feature's plugin. Build the contribution with
 * `defineTourContribution` from `@checkstack/tips-common` (the only
 * constructor); the host removes it when the plugin is uninstalled.
 */
export interface TourChapterExtensionPoint {
  register(contribution: TourContribution): void;
}

/**
 * Contribute welcome-tour chapters so the assistant can list and explain
 * them.
 */
export const tourChapterExtensionPoint =
createExtensionPoint<TourChapterExtensionPoint>({
    plugin: pluginMetadata,
    id: "tourChapters",
    contributions: { register: "call" },
    description: "Contribute welcome-tour chapters so the assistant can list and explain them.",
    since: "1.0.0",
  });
