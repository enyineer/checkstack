import type { ConfigRegistryValidator } from "@checkstack/backend-api";
import { authStrategyRegistry } from "@checkstack/auth-common";
import type { z } from "zod";

/**
 * The AI dry run's validator of sign-in strategy configs: the config of
 * `auth.updateStrategy` is checked against the strategy's own config schema.
 */
export function createAuthConfigValidator({
  getStrategies,
}: {
  getStrategies: () => readonly { id: string; configSchema: z.ZodType }[];
}): ConfigRegistryValidator {
  return {
    registry: authStrategyRegistry,
    schemaOf: ({ typeId }) => {
      const schema: z.ZodType | undefined = getStrategies().find(
        (entry) => entry.id === typeId,
      )?.configSchema;
      return schema;
    },
    typeIds: () => getStrategies().map((strategy) => strategy.id),
  };
}
