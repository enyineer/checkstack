import {
  versionedConfigOf,
  type ConfigRegistryValidator,
} from "@checkstack/backend-api";
import { notificationStrategyRegistry } from "@checkstack/notification-common";
import type { z } from "zod";

/** The part of a registry entry the validator reads. */
interface ConfiguredPart {
  qualifiedId: string;
  config?: { readonly schema: z.ZodType };
}

/**
 * The AI dry run's validator of delivery strategy configs: the config of
 * `notification.updateDeliveryStrategy` is checked against the strategy's own
 * config schema.
 */
export function createNotificationConfigValidator({
  strategyRegistry,
}: {
  strategyRegistry: {
    getStrategy(args: { qualifiedId: string }): ConfiguredPart | undefined;
    getStrategies(): ConfiguredPart[];
  };
}): ConfigRegistryValidator {
  return {
    registry: notificationStrategyRegistry,
    schemaOf: ({ typeId }) => {
      const schema: z.ZodType | undefined = strategyRegistry.getStrategy({ qualifiedId: typeId })?.config?.schema;
      return schema;
    },
    configOf: ({ typeId }) =>
      versionedConfigOf({ config: strategyRegistry.getStrategy({ qualifiedId: typeId })?.config }),
    typeIds: () =>
      strategyRegistry.getStrategies().map((strategy) => strategy.qualifiedId),
  };
}
