/**
 * `@checkstack/common/host`: what only the platform's own packages use.
 * It can change in any release, so a plugin must not import from it.
 */
export { auditContractAiExposure } from "./ai-exposure-audit";
export {
  type ApiProtocolPrefix,
  DEFAULT_API_VERSION,
  apiRouterKey,
  buildVersionedApiPath,
  clientDefinitionVersion,
  formatApiVersionSegment,
  getDeclaredClientApiVersion,
  parseApiRouterKey,
  resolveApiVersion,
  splitVersionedApiPath,
  stripApiVersionFromPath,
  versionApiUrl,
} from "./api-version";
export { readableJsonPath } from "./assertions/sentence";
export { deriveResourceCapabilities } from "./capabilities";
export { isContentHashedFileName } from "./content-hashed-file";
export { auditContractInputBounds } from "./contract-bounds-audit";
export { acceptCorrelationId } from "./correlation";
export {
  DEFAULT_DEV_PERSONA,
  DEV_ADMIN_IDENTITY,
  DEV_PERSONA_COOKIE,
  DEV_PERSONA_DESCRIPTIONS,
  DEV_PERSONA_ENV,
  DEV_PERSONA_TEAM,
  DEV_PERSONA_USERS,
  devPersonaPrincipal,
  identityOfPersona,
  personaFromCookieHeader,
} from "./dev-personas";
export { DOCS_BASE_PATH } from "./docs-base";
export { DURATION_UNIT_LABELS, bestDurationUnit } from "./duration";
export { fieldKindOf } from "./field";
export { gateRules, gateTeamTypes } from "./gate";
export {
  type GateCapabilityGap,
  auditChangeLevelGate,
  auditGateCapabilities,
} from "./gate-audit";
export { midSentence, rangeMessage, resourceThing } from "./glossary";
export {
  IA_LEVEL1,
  IA_SETTINGS_SECTIONS,
  type IaSettingsSection,
  iaNodeLabel,
  iaNodeParent,
  isExemptPlacement,
  isIaNodeId,
  isNodePlacement,
  isReservedMountPath,
  isRoutePlacement,
  mountViolation,
} from "./ia";
export { sanitizeSvg } from "./icons";
export { resolveIconName } from "./legacy-icon-names";
export { MENTION_SCHEME, parseMentionHref } from "./mention-links";
export { parsePluginAssetPath, pluginAssetBase } from "./plugin-assets";
export { PluginRuleError, pluginError } from "./plugin-errors";
export {
  type CheckstackPackageType,
  HOST_SHARED_DEPENDENCIES,
  NON_LOADABLE_PACKAGE_TYPES,
  PLUGIN_API_VERSION,
  corePluginMetadata,
} from "./plugin-metadata";
export {
  BACKEND_PLUGIN_TYPES,
  FIRST_PARTY_SCOPE,
  FRONTEND_PLUGIN_TYPES,
  PLUGIN_PARTS,
  PLUGIN_PART_EXPORTS,
  PLUGIN_PART_SOURCES,
  type PluginPart,
  backendEntryFile,
  backendModuleSpecifier,
  exportTarget,
  findRemoteNameCollisions,
  frontendEntryFile,
  hasBackendPart,
  hasFrontendPart,
  hostEnginesRange,
  isFirstPartyPackage,
  mfRemoteName,
} from "./plugin-package";
export {
  type NpmPluginSource,
  githubPluginSourceSchema,
  npmPluginSourceSchema,
  tarballPluginSourceSchema,
} from "./plugin-source";
export { auditContractDocs } from "./procedure-docs";
export { readsGate } from "./reads-gate";
export { routeFullPath } from "./routes";
export {
  isSecretFieldPath,
  pairSecretItems,
  redactSchema,
  schemaHasSecret,
} from "./secret-schema";
export {
  auditSettingsCapabilities,
  auditSettingsChangeGates,
  isContributedSettingsSection,
  isSettingsPageDescriptor,
  subRouteSectionClash,
} from "./settings";
export { settingsPageGate } from "./settings-routes";
export { isUnchangedStoredValue } from "./stored-config";
export { fillTextParams } from "./stored-text";
export { testRuleIds } from "./test-rule-ids";
export { describeDeprecation } from "./types";
export {
  MISSING_ERROR_TEXT,
  OFFLINE_ERROR_TEXT,
  isDefinitiveError,
  isUnreachableError,
} from "./user-facing-error";
export { getSecretId } from "./zod-config";
export { withoutFullStop } from "./glossary";
