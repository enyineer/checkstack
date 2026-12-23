import { defineMessages } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Translatable labels of the findability settings page descriptor. Keys are
 * `navigation.<name>`.
 */
export const navigationMessages = defineMessages({
  plugin: pluginMetadata,
  messages: {
    findability: "Findability",
    findabilityDescription:
      "Opt-in, aggregate counters on how people find pages: searches, dead ends and time to reach a page. Stays on this instance.",
    collection: "Collection",
    collectionDescription:
      "Turn collection on or off, keep normalized search terms, set retention and delete the data.",
    report: "Report",
    reportDescription:
      "Top dead ends, slowest pages to reach, where searches led and searches that led nowhere.",
    collectTelemetry: "Count how people find pages",
    keepSearchTerms: "Keep search words",
    retentionDays: "Retention (days)",
  },
});
