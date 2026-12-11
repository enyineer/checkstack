export { pluginMetadata } from "./plugin-metadata";
export * from "./access";
export { secretsCapabilities } from "./capabilities";
export {
  MAX_ROTATE_EVERY_DAYS,
  ROTATION_DUE_FRACTION,
  rotateEveryDaysSchema,
  secretRotationStatusSchema,
  computeSecretRotation,
  type SecretRotationStatus,
} from "./rotation";
export {
  secretReferenceSchema,
  secretUsageSchema,
  countSecretReferences,
  type SecretReference,
  type SecretUsage,
} from "./usage";
export { secretsSettingsPage } from "./settings";
export { secretsRoutes } from "./routes";
export {
  SECRET_NAME_REGEX,
  SECRET_TEMPLATE_REGEX,
  secretNameSchema,
  secretTemplateSchema,
  collectSecretNames,
  isSecretReference,
  configSecretMarker,
  isConfigSecretMarker,
  readConfigSecretMarkerId,
  type SecretName,
} from "./secret-field";
export {
  ENV_NAME_REGEX,
  envNameSchema,
  secretEnvMappingSchema,
  secretEnvValueSchema,
  normalizeSecretEnvValue,
  toSecretTemplate,
  type SecretEnvMapping,
} from "./env-mapping";
export {
  secretMetadataSchema,
  secretListItemSchema,
  type SecretMetadata,
  type SecretListItem,
} from "./metadata";
export {
  secretsBackendRegistry,
  secretsBackendInfoSchema,
  secretsBackendConfigValuesSchema,
  backendConfigDtoSchema,
  setBackendConfigInputSchema,
  testBackendInputSchema,
  testBackendResultSchema,
  type SecretsBackendInfo,
  type SecretsBackendConfigValues,
  type BackendConfigDto,
  type SetBackendConfigInput,
  type TestBackendInput,
  type TestBackendResult,
} from "./backend-config";
export {
  maskSecrets,
  maskSecretsDeep,
  DEFAULT_MASK_TOKEN,
  MIN_MASKABLE_LENGTH,
} from "./masking";
export {
  maskScriptRunOutput,
  type ScriptRunOutput,
} from "./mask-run-result";
export {
  buildTestSecretEnv,
  secretTestPlaceholder,
} from "./test-secret-env";
export {
  INTERNAL_SECRET_PREFIX,
  internalSecretName,
  isInternalSecretName,
} from "./internal-secrets";
export {
  secretsChangedHook,
  secretsChangedPayloadSchema,
  type SecretsChangedPayload,
} from "./hooks";
export {
  secretsContract,
  SecretsApi,
  type SecretsContract,
} from "./rpc-contract";
export {
  SECRET_USE_ACCESS_RULE_ID,
  collectSecretReferenceNames,
  findAddedSecretReferences,
  holdsSecretUseRule,
  authorizeSecretReferences,
  formatSecretReferenceDenial,
  type SecretReferencePrincipal,
  type SecretReferenceAuthorization,
} from "./secret-reference-authz";
