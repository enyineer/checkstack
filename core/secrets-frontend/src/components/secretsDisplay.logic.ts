import type { StatusKind } from "@checkstack/common";
import type { BackendConfigDto } from "@checkstack/secrets-common";

/**
 * Classify the active-backend connection posture into the status model so the
 * header can multi-encode it (hue + dot + label + left accent stripe).
 *
 * - `nodata` while the config is still loading.
 * - `degraded` when Vault is the active backend but is not yet configured
 *   (no address) or its plugin is unavailable.
 * - `up` once a backend is active and, for Vault, has an address set.
 */
export const classifyBackendPosture = (
  config: BackendConfigDto | undefined,
): StatusKind => {
  if (!config) return "nodata";

  const isVault = config.activeBackend === "vault";
  if (isVault) {
    const available = config.availableBackends ?? [];
    const vaultAvailable = available.includes("vault");
    const hasAddress = (config.vault?.address ?? "").trim().length > 0;
    if (!vaultAvailable || !hasAddress) return "degraded";
  }

  return "up";
};

/** The one-line storage strip shown under the page header. */
export interface StorageStatusLine {
  /** Status for the glyph. */
  status: "up" | "degraded" | "down" | "nodata";
  /** "HashiCorp Vault", "Local encrypted store", ... */
  backendLabel: string;
  /** "connected", "not configured", "last check failed", "not checked yet". */
  state: string;
  /** "checked 2 minutes ago", or undefined when it was never checked. */
  checked?: string;
}

const BACKEND_LABELS: Record<string, string> = {
  local: "Local encrypted store",
  vault: "HashiCorp Vault",
};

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
  const backendLabel =
    BACKEND_LABELS[config.activeBackend] ?? config.activeBackend;
  const checked = config.lastCheck
    ? `checked ${formatAgo(config.lastCheck.checkedAt)}`
    : undefined;
  if (classifyBackendPosture(config) === "degraded") {
    return {
      status: "degraded",
      backendLabel,
      state: "not configured",
      checked,
    };
  }
  if (config.lastCheck && !config.lastCheck.ok) {
    return { status: "down", backendLabel, state: "last check failed", checked };
  }
  if (config.lastCheck) {
    return { status: "up", backendLabel, state: "connected", checked };
  }
  // The local store needs no connection; a remote one was never tested.
  return config.activeBackend === "local"
    ? { status: "up", backendLabel, state: "ready" }
    : { status: "nodata", backendLabel, state: "not checked yet" };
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
