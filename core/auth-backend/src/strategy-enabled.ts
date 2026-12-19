import type { ConfigService } from "@checkstack/backend-api";
import type { AuthStrategy } from "@checkstack/auth-backend-api";
import { strategyMetaConfig } from "./meta-config";

/**
 * Whether a strategy is enabled: the admin's stored choice (its meta config),
 * else what the strategy DECLARES for a fresh install (`defaultEnabled`, false
 * when absent). Never decided by the strategy's id.
 */
export async function getStrategyEnabled({
  strategy,
  configService,
}: {
  strategy: Pick<AuthStrategy<unknown>, "id" | "defaultEnabled">;
  configService: Pick<ConfigService, "get">;
}): Promise<boolean> {
  const metaConfig = await configService.get({
    id: `${strategy.id}.meta`,
    config: strategyMetaConfig,
  });
  return metaConfig?.enabled ?? strategy.defaultEnabled === true;
}

/** Set the enabled state of a strategy in its meta config. */
export async function setStrategyEnabled({
  strategyId,
  enabled,
  configService,
}: {
  strategyId: string;
  enabled: boolean;
  configService: Pick<ConfigService, "set">;
}): Promise<void> {
  await configService.set({
    id: `${strategyId}.meta`,
    config: strategyMetaConfig,
    data: { enabled },
  });
}
