import { extractErrorMessage } from "@checkstack/common";
import type {
  HealthCheckStrategy,
  StrategyReadiness,
} from "@checkstack/healthcheck-backend-api";

/**
 * Ask a strategy whether THIS node can run it. A strategy without a readiness
 * check is always ready. One whose check throws is reported not ready with the
 * error as the reason: a broken check must never read as "all good".
 */
export async function readStrategyReadiness({
  strategy,
}: {
  strategy: Pick<HealthCheckStrategy, "readiness">;
}): Promise<StrategyReadiness> {
  try {
    return (await strategy.readiness?.()) ?? { ready: true };
  } catch (error) {
    return { ready: false, reason: extractErrorMessage(error) };
  }
}
