import { defineMessages } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Translatable labels of the "Search and navigation statistics" settings page. Keys are
 * `navigation.<name>`.
 */
export const navigationMessages = defineMessages({
  plugin: pluginMetadata,
  messages: {
    findability: "Search and navigation statistics",
    findabilityDescription:
      "Count which searches find nothing and which pages are hard to reach. Off by default. Who searched is not stored, and nothing leaves this server.",
    collection: "What is counted",
    collectionDescription:
      "Turn counting on or off, keep search words, choose how long counts are kept, and delete them.",
    report: "Report",
    reportDescription:
      "Pages people leave at once, pages that take long to reach, and searches that find nothing.",
    collectTelemetry: "Count how people find pages",
    keepSearchTerms: "Keep search words",
    retentionDays: "Keep counts for",
  },
});
