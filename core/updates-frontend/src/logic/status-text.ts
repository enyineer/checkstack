import type { UpdateCheckResult } from "@checkstack/updates-common";

/** A UI-ready view of the last update check. */
export type UpdateStatusView =
  | { kind: "off" }
  | { kind: "never" }
  | { kind: "up-to-date"; latestVersion: string | null }
  | { kind: "available"; version: string; url: string | null }
  | { kind: "unknown" }
  | { kind: "no-release" }
  | { kind: "error"; reason: string | null };

/**
 * Turn the status into what the page shows: off, not checked yet, up to date,
 * an available version, unknown (the running version is unparsable) or a
 * failed check (only while no check ever succeeded). Pure.
 */
export function describeUpdateStatus({
  lastCheck,
  lastError,
  enabled,
}: {
  lastCheck: UpdateCheckResult | null;
  lastError: UpdateCheckResult | null;
  enabled: boolean;
}): UpdateStatusView {
  if (!enabled) return { kind: "off" };
  if (lastCheck === null) {
    if (lastError === null) return { kind: "never" };
    if (lastError.reason === "unparsable-version") return { kind: "unknown" };
    if (lastError.reason === "no-release-found") return { kind: "no-release" };
    return { kind: "error", reason: lastError.reason };
  }
  if (lastCheck.updateAvailable && lastCheck.latestVersion !== null) {
    return {
      kind: "available",
      version: lastCheck.latestVersion,
      url: lastCheck.url,
    };
  }
  return { kind: "up-to-date", latestVersion: lastCheck.latestVersion };
}

/** The one-line result text of a status view. */
export function updateStatusText(view: UpdateStatusView): string {
  switch (view.kind) {
    case "off": {
      return "Turned off";
    }
    case "never": {
      return "No update check has run yet. Select Check now to look for a newer release.";
    }
    case "up-to-date": {
      return "Up to date";
    }
    case "available": {
      return `${view.version} is available`;
    }
    case "unknown": {
      return "Unknown: the running version could not be read";
    }
    case "no-release": {
      return "Unknown: no release was found on this release line";
    }
    case "error": {
      return "The last check failed";
    }
  }
}
