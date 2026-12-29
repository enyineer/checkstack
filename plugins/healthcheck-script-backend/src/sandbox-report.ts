import {
  surfaceRunDowngrades,
  type EffectiveSandbox,
} from "@checkstack/backend-api/sandbox";

/** Receives what the sandbox enforced for one script run. */
export type SandboxReportSink = (effective: EffectiveSandbox | undefined) => void;

/**
 * Logs what the sandbox could not enforce. Checks run every few seconds on a
 * host whose abilities rarely change, so the same report is logged once and
 * again only after it changed. The memory is this process's log state, nothing
 * a read depends on.
 */
export function createSandboxReportLogger({
  logger,
}: {
  logger: Parameters<typeof surfaceRunDowngrades>[0]["logger"];
}): SandboxReportSink {
  let logged: string | undefined;
  return (effective) => {
    if (effective === undefined) return;
    const report = JSON.stringify([effective.downgrades, effective.notes]);
    if (report === logged) return;
    logged = report;
    surfaceRunDowngrades({ logger, effective });
  };
}
