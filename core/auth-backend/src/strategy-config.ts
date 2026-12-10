import { Versioned } from "@checkstack/common";
import type { AuthStrategy } from "@checkstack/backend-api";

/**
 * The stored config shape of an authentication strategy (schema, version,
 * migrations) as a `Versioned`, for the config service. The strategy keeps
 * declaring `configSchema` / `configVersion` / `migrations` flat.
 */
export function authStrategyConfig({
  strategy,
}: {
  strategy: Pick<
    AuthStrategy<unknown>,
    "configSchema" | "configVersion" | "migrations"
  >;
}): Versioned<unknown> {
  return new Versioned({
    version: strategy.configVersion,
    schema: strategy.configSchema,
    migrations: strategy.migrations as
      | ConstructorParameters<typeof Versioned>[0]["migrations"]
      | undefined,
  });
}
