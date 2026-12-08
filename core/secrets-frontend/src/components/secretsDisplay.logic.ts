import type { BackendConfigDto } from "@checkstack/secrets-common";

/** The colorblind-safe status triad used across the secrets UI. */
export type StatusTone = "ok" | "warn" | "down" | "unknown";

/**
 * Classify the active-backend connection posture into the status triad so the
 * header can multi-encode it (hue + dot + label + left accent stripe).
 *
 * - `unknown` while the config is still loading.
 * - `warn` when Vault is the active backend but is not yet configured
 *   (no address) or its plugin is unavailable.
 * - `ok` once a backend is active and, for Vault, has an address set.
 */
export const classifyBackendPosture = (
  config: BackendConfigDto | undefined,
): StatusTone => {
  if (!config) return "unknown";

  const isVault = config.activeBackend === "vault";
  if (isVault) {
    const available = config.availableBackends ?? [];
    const vaultAvailable = available.includes("vault");
    const hasAddress = (config.vault?.address ?? "").trim().length > 0;
    if (!vaultAvailable || !hasAddress) return "warn";
  }

  return "ok";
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
  if (classifyBackendPosture(config) === "warn") {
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
): { label: string; tone: StatusTone } => {
  if (!config) return { label: "loading", tone: "unknown" };
  return config.writable === false
    ? { label: "read-through", tone: "warn" }
    : { label: "writable", tone: "ok" };
};
