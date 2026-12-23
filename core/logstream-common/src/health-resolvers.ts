import { pluginMetadata } from "./plugin-metadata";
import { defineOptionsResolver } from "@checkstack/common";

/**
 * Shared identifiers for the log-stream health-check integration. Kept here (a
 * leaf common package) so the BACKEND that registers the strategy / annotates
 * the config schemas and the FRONTEND that supplies the dropdown resolvers
 * reference one string each, never two that can silently drift apart.
 */

/**
 * The (unqualified) id of the `logstream` health-check strategy, as registered
 * with the backend `healthCheckRegistry` and surfaced in the check editor. The
 * frontend keys its dropdown-resolver contribution on this.
 */
export const LOGSTREAM_STRATEGY_ID = "logstream";

/**
 * The (unqualified) id of the `pattern-occurrence` collector, which counts one
 * pattern's lines over a window. Shared so the alert-from-a-pattern dialog
 * builds the same check the AI guidance describes.
 */
export const PATTERN_OCCURRENCE_COLLECTOR_ID = "pattern-occurrence";

/**
 * Pattern picker for the `pattern-occurrence` collector's `patternId` field.
 * The options are the Drain patterns of the stream chosen in the strategy form.
 */
export const LOGSTREAM_PATTERN_OPTIONS_RESOLVER = defineOptionsResolver({
  plugin: pluginMetadata,
  id: "patterns",
});

/**
 * Variable-index picker for the `pattern-metric` collector's `variableIndex`
 * field. The options are the `<*>` wildcard positions of the pattern chosen in
 * the SAME collector form (the resolver reads `patternId` from the collector's
 * own `formValues`), labeled with recent samples + whether they look numeric.
 */
export const LOGSTREAM_VARIABLE_OPTIONS_RESOLVER = defineOptionsResolver({
  plugin: pluginMetadata,
  id: "pattern-variables",
});
