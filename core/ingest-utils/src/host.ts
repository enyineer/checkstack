/**
 * `@checkstack/ingest-utils/host`: what only the platform's own packages use.
 * It can change in any release, so a plugin must not import from it.
 */
export {
  chunkTelemetryBatchItems,
  estimateTelemetryItemBytes,
} from "./telemetry/batch-items";
export { storableKey, storableRecord, storableText } from "./text/storable";
export { writeBatch } from "./flush/write-batch";
