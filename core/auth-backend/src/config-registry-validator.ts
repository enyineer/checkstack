import {
  versionedConfigOf,
  type ConfigRegistryValidator,
} from "@checkstack/backend-api";
import { authStrategyRegistry } from "@checkstack/auth-common";
import type { z } from "zod";

/** The part of a strategy the validator reads. */
interface ConfiguredStrategy {
  id: string;
  config: { readonly schema: z.ZodType };
}

/**
 * The AI dry run's validator of sign-in strategy configs: the config of
 * `auth.updateStrategy` is checked against the strategy's own config schema.
 */
export function createAuthConfigValidator({
  getStrategies,
}: {
  getStrategies: () => readonly ConfiguredStrategy[];
}): ConfigRegistryValidator {
  const find = (typeId: string) =>
    getStrategies().find((entry) => entry.id === typeId);
  return {
    registry: authStrategyRegistry,
    schemaOf: ({ typeId }) => {
      const schema: z.ZodType | undefined = find(typeId)?.config.schema;
      return schema;
    },
    configOf: ({ typeId }) =>
      versionedConfigOf({ config: find(typeId)?.config }),
    typeIds: () => getStrategies().map((strategy) => strategy.id),
  };
}
