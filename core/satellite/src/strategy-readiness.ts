import { extractErrorMessage, resolveText } from "@checkstack/common";
import type { HealthCheckStrategy } from "@checkstack/healthcheck-backend-api";
import type { SatelliteStrategyReadinessMap } from "@checkstack/satellite-common";

/** The most characters of a reason the agent sends (the wire schema caps at 1000). */
const MAX_REASON_LENGTH = 1000;

function labelOf({
  strategy,
  qualifiedId,
}: {
  strategy: Partial<Pick<HealthCheckStrategy, "label">>;
  qualifiedId: string;
}): string {
  return (strategy.label ? resolveText(strategy.label) : qualifiedId).slice(0, 200);
}

/**
 * What this host can run, per strategy, for the satellite's `authenticate` and
 * `heartbeat` messages. Only strategies that declare a `readiness()` are
 * reported: a strategy with none needs nothing the host may lack, and listing
 * every strategy would grow the heartbeat for no information. A `readiness()`
 * that throws is reported not ready with the error as the reason, never
 * silently "ready". Independent of the capability flags: this never turns the
 * telemetry client on.
 */
export async function collectStrategyReadiness({
  strategies,
}: {
  strategies: ReadonlyArray<{
    qualifiedId: string;
    strategy: Partial<Pick<HealthCheckStrategy, "readiness" | "label">>;
  }>;
}): Promise<SatelliteStrategyReadinessMap> {
  const declaring = strategies.flatMap(({ qualifiedId, strategy }) =>
    strategy.readiness
      ? [{ qualifiedId, strategy, check: strategy.readiness.bind(strategy) }]
      : [],
  );
  const entries = await Promise.all(
    declaring.map(async ({ qualifiedId, strategy, check }) => {
      const label = labelOf({ strategy, qualifiedId });
      try {
        const verdict = await check();
        return [
          qualifiedId,
          verdict.ready
            ? ({ ready: true, label } as const)
            : ({
                ready: false,
                reason: verdict.reason.slice(0, MAX_REASON_LENGTH),
                code: verdict.code,
                needs: verdict.needs.slice(0, 100),
                label,
              } as const),
        ] as const;
      } catch (error) {
        return [
          qualifiedId,
          {
            ready: false,
            reason: extractErrorMessage(error).slice(0, MAX_REASON_LENGTH),
            code: "failed",
            label,
          } as const,
        ] as const;
      }
    }),
  );
  return Object.fromEntries(entries);
}
