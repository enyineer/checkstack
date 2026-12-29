// Plugin metadata + qualified source-type id
export * from "./plugin-metadata";

// Config schema (source-type registration + editor)
export {
  K8S_EVENTS_LOOKBACK_DEFAULT,
  K8S_EVENTS_LOOKBACK_MAX,
  K8S_EVENTS_LOOKBACK_MIN,
  K8S_EVENTS_MAX_PER_PULL_DEFAULT,
  K8S_EVENTS_MAX_PER_PULL_MAX,
  K8S_EVENTS_MAX_PER_PULL_MIN,
  K8S_EVENTS_NAMESPACE_MAX_CHARS,
  K8S_EVENTS_SELECTOR_MAX_CHARS,
  type K8sEventsConfig,
  k8sEventsConfigSchema,
} from "./schema";

// Verified Kubernetes Event / EventList schemas

// Event -> normalized log record mapping

// Cursorless time-window math

// Shared LIST + pagination + map driver (used by core execute AND the executor)
export {
  type K8sEventsPullResult,
  K8S_EVENTS_TRUNCATED_MESSAGE,
  runK8sEventsPull,
} from "./pull";

// The satellite pull executor lives in core/satellite (it needs the
// backend-api SSRF guard, which this common leaf must not import); it
// consumes the pure driver exported above.
