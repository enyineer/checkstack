/**
 * `@checkstack/telemetry-common/host`: what only the platform's own packages use.
 * It can change in any release, so a plugin must not import from it.
 */
export {
  type SatellitePullExecutor,
  type SatellitePullExecutorContext,
  filterWireRecordsToSignals,
  normalizedLogRecordToWire,
  normalizedMetricPointToWire,
} from "./satellite/pull-capability";
