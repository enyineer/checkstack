import { unknownDefinitionLabel } from "@checkstack/frontend-api";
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
}): string =>
  config?.backends.find((backend) => backend.id === backendId)?.label ??
  // A removed backend plugin: never its raw id.
  unknownDefinitionLabel({ noun: "store" });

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
  /** "working", "not set up", "not working", "not tested yet", "ready". */
  state: string;
  /** "tested 2 minutes ago", or undefined when it was never tested. */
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
  // A store with nothing to connect to (the local one) cannot be tested, so an
  // old test says nothing about it.
  const testable = activeBackendInfo(config)?.configSchema !== undefined;
  const checked = testable && config.lastCheck
    ? `tested ${formatAgo(config.lastCheck.checkedAt)}`
    : undefined;
  if (classifyBackendPosture(config) === "degraded") {
    return {
      status: "degraded",
      backendLabel: label,
      state: "not set up",
      checked,
    };
  }
  if (!testable) return { status: "up", backendLabel: label, state: "ready" };
  if (config.lastCheck && !config.lastCheck.ok) {
    return { status: "down", backendLabel: label, state: "not working", checked };
  }
  if (config.lastCheck) {
    return { status: "up", backendLabel: label, state: "working", checked };
  }
  return { status: "nodata", backendLabel: label, state: "not tested yet" };
};
