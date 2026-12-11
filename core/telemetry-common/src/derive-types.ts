import { foreignResourceType } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Ids of the telemetry platform's OWN built-in DERIVE source types.
 *
 * The platform registers these types in its backend; their config schemas carry
 * field hints, so the generic source dialog renders them (the input stream is a
 * caller-scoped `field.resource` picker). Keeping the ids here in `*-common`
 * gives every consumer one source of truth.
 *
 * The LOCAL ids are what the backend `defineTelemetrySourceType({ id })` declares;
 * the QUALIFIED ids are `${pluginId}.${localId}` - what the source registry stores
 * and what the source descriptors carry.
 */

export const LOG_TO_METRIC_LOCAL_ID = "log-to-metric";
export const LOG_TO_TRACE_LOCAL_ID = "log-to-trace";

export const LOG_TO_METRIC_SOURCE_TYPE_ID = `${pluginMetadata.pluginId}.${LOG_TO_METRIC_LOCAL_ID}`;
export const LOG_TO_TRACE_SOURCE_TYPE_ID = `${pluginMetadata.pluginId}.${LOG_TO_TRACE_LOCAL_ID}`;

/**
 * The resource type of a derive source's INPUT log stream. Telemetry is a
 * platform plugin and imports no stream plugin, so it names the log stream
 * type by its qualified id (`logstream.stream`, keyed by the logstream
 * plugin's `defineResource(..., "stream")`). `form-references.test.ts` fails
 * if no plugin registers it.
 */
export const DERIVE_INPUT_LOG_STREAM_TYPE = foreignResourceType({
  qualified: "logstream.stream",
});
