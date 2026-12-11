import type { StatusKind } from "@checkstack/common";
import type { BackendConfigDto, SecretsBackendInfo } from "@checkstack/secrets-common";

/** The registered info of the active backend, if it is registered. */
export const activeBackendInfo = (
  config: BackendConfigDto | undefined,
): SecretsBackendInfo | undefined =>
  config?.backends.find((backend) => backend.id === config.activeBackend);

/** The name people read for a backend id ("Local encrypted store", ...). */
export const backendLabel = ({
  config,
  backendId,
}: {
  config: BackendConfigDto | undefined;
  backendId: string;
}): string => config?.backends.find((backend) => backend.id === backendId)?.label ?? backendId;

/**
 * Classify the active-backend connection posture into the status model so the
 * header can multi-encode it (hue + dot + label + left accent stripe).
 *
 * - `nodata` while the config is still loading.
 * - `degraded` when the active backend's plugin is unavailable, or it needs a
 *   connection config that was never saved.
 * - `up` otherwise.
 */
export const classifyBackendPosture = (
  config: BackendConfigDto | undefined,
): StatusKind => {
  if (!config) return "nodata";
  const active = activeBackendInfo(config);
  if (!active || !active.configured) return "degraded";
  return "up";
};

/** The one-line storage strip shown under the page header. */
export interface StorageStatusLine {
  /** Status for the glyph. */
  status: "up" | "degraded" | "down" | "nodata";
  /** The backend's label, e.g. "Local encrypted store". */
  backendLabel: string;
  /** "connected", "not configured", "last check failed", "not checked yet". */
  state: string;
  /** "checked 2 minutes ago", or undefined when it was never checked. */
  checked?: string;
}

/**
 * Condense the backend config into the strip's words. `formatAgo` is injected
 * so the function stays pure and testable.
 */
export const storageStatusLine = ({
  config,
  formatAgo,
}: {
  config: BackendConfigDto | undefined;
  formatAgo: (date: Date) => string;
}): StorageStatusLine => {
  if (!config) {
    return { status: "nodata", backendLabel: "Loading", state: "loading" };
  }
  const label = backendLabel({ config, backendId: config.activeBackend });
  const checked = config.lastCheck
    ? `checked ${formatAgo(config.lastCheck.checkedAt)}`
    : undefined;
  if (classifyBackendPosture(config) === "degraded") {
    return {
      status: "degraded",
      backendLabel: label,
      state: "not configured",
      checked,
    };
  }
  if (config.lastCheck && !config.lastCheck.ok) {
    return { status: "down", backendLabel: label, state: "last check failed", checked };
  }
  if (config.lastCheck) {
    return { status: "up", backendLabel: label, state: "connected", checked };
  }
  // A backend with nothing to configure needs no connection; a remote one
  // was never tested.
  return activeBackendInfo(config)?.configSchema === undefined
    ? { status: "up", backendLabel: label, state: "ready" }
    : { status: "nodata", backendLabel: label, state: "not checked yet" };
};

/** Human label for the writable vs. read-through posture pill. */
export const presentWritability = (
  config: BackendConfigDto | undefined,
): { label: string; status: StatusKind } => {
  if (!config) return { label: "loading", status: "nodata" };
  return config.writable === false
    ? { label: "read-through", status: "degraded" }
    : { label: "writable", status: "up" };
};
