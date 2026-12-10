/**
 * The config-schema markers (`secret`, `configString`, ...) live in
 * `@checkstack/common` so a `*-common` package can declare a settings schema
 * with secret fields. Backend code keeps importing them from
 * `@checkstack/backend-api`.
 */
export {
  configRegistry,
  getConfigMeta,
  isSecretSchema,
  getSecretId,
  isDestinationSchema,
  configString,
  configNumber,
  configBoolean,
  secret,
  validateSecretIds,
  withConfigMeta,
} from "@checkstack/common";
export type {
  ConfigMeta,
  PlainConfigMeta,
  SecretMeta,
} from "@checkstack/common";
