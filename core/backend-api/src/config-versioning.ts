/**
 * `Versioned` and the stored-config helpers live in `@checkstack/common` so a
 * `*-common` package can declare a versioned config (`defineSettings`, a
 * registry definition's `config`) without depending on the backend. Backend
 * code keeps importing them from `@checkstack/backend-api`.
 */
export {
  Versioned,
  MigrationChain,
  migrationChain,
  assertMigrationChainFromV1,
  parseStoredConfig,
  parseConfigUpdate,
  formatIssuePath,
} from "@checkstack/common";
export type {
  Migration,
  MigrationStep,
  VersionedRecord,
  VersionedPluginRecord,
  AssertMigrationChainOptions,
  ParseSuccess,
  ParseError,
  ParseResult,
  VersionedOptions,
  ParseStoredConfigOptions,
} from "@checkstack/common";
