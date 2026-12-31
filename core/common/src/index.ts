export {
  PLUGIN_ERRORS_DOC_PATH,
  type PluginErrorCode,
  pluginErrorCodeOf,
} from "./plugin-errors";
export * from "./shared-state";
export {
  type AiExposedTool,
  type CallFactKey,
  type CallFacts,
  type CallNameLookup,
  CALL_FACT_KEYS,
  type AiNameSpec,
  type AiNotATool,
  type AiPreviewSpec,
  type AiProcedureExposure,
  type AiReadTool,
  type AiToolRef,
  type AiTransport,
  type AiWriteTool,
  type DeletesDeclaration,
  type DerivedOperationType,
  type EditorType,
  type EmittedSignalRef,
  type GitOpsLockDeclaration,
  type ProcedureDeprecation,
  type ProcedureDocs,
  type ProcedureDocsError,
  type ProcedureDocsExample,
  type ProcedureEmission,
  type ProcedureExposure,
  type ProcedureMetaInput,
  type ProcedureMetadata,
  type ProcedureMetadataBase,
  type ProcedureOperationType,
  type ProcedureUserType,
  type ResolvedProcedureMeta,
  defineAiToolRef,
  qualifyResourceType,
} from "./types";
export * from "./logger";
export * from "./migration";
export * from "./actor";
export {
  CORRELATION_ID_HEADER,
} from "./correlation";
export * from "./pagination";
export {
  type PartialUpdateSchema,
  mergePartialUpdate,
  partialUpdate,
  wholeValue,
} from "./partial-update";
export {
  MAX_RESOURCE_ID_CHARS,
  ResourceIdSchema,
} from "./ids";
export * from "./branded-ids";
export * from "./hooks";
export {
  type ExtractParams,
  type PluginRoutes,
  type RouteDefinition,
  type RouteSpec,
  createRoutes,
  fillRoutePath,
  mergeRoutes,
  resolveRoute,
} from "./routes";
export {
  IA_SETTINGS,
  type IaLevel1Node,
  type IaNodeId,
  IaNodes,
  type IaPlacement,
  type IaPlacementSpec,
  type IaRouteRef,
  type IaSection,
  type MountOf,
  type NavAnchorTarget,
  RESERVED_MOUNT_NOUNS,
  type ReservedMountNoun,
  iaNodeLanding,
  navAnchor,
} from "./ia";
export {
  type InstallPackageMetadata,
  PLUGIN_ID_REGEX,
  type PluginAuthor,
  type PluginBundleManifest,
  type PluginCheckstackBlock,
  type PluginIdentity,
  type PluginMetadata,
  type PluginPackageType,
  definePluginMetadata,
  enginesRangeSchema,
  installPackageMetadataSchema,
  pluginAuthorSchema,
  pluginBundleManifestSchema,
  pluginCheckstackBlockSchema,
  pluginIdSchema,
  pluginPackageTypeSchema,
  testPluginMetadata,
} from "./plugin-metadata";
export * from "./stable-hash";
export {
  type PluginSource,
  pluginSourceSchema,
  pluginSourceTypeSchema,
} from "./plugin-source";
export * from "./client-definition";
export {
  ACCESS_LEVELS,
  type AccessLevel,
  type AccessRule,
  type InstanceAccess,
  type InstanceAccessMode,
  type ResourceAccessRule,
  type ResourceDefinition,
  type ResourceLevelConfig,
  type ResourceLevels,
  type ResourceRules,
  type ResourceType,
  type TeamAccessAction,
  defineAccessRule,
  defineResource,
  flattenAccessRules,
  foreignResourceType,
  isAccessRuleSatisfied,
  isRuleGranted,
  teamActionForLevel,
} from "./access-utils";
export {
  type AuthorizableMeta,
  type AuthorizationSpec,
  type AuthzClause,
  buildAuthorizationSpec,
} from "./access-modes";
export {
  type InheritanceKind,
  type InheritedAccess,
  type InheritedParent,
  type ObjectAccessAction,
  type ObjectTuple,
  PRIVATE_RELATION,
  PUBLIC_SUBJECT_ID,
  PUBLIC_SUBJECT_TYPE,
  TEAM_ROLES,
  type TeamRole,
  evaluateAccess,
  hasPrivateMarker,
  hasTeamRole,
  inheritedRoleSatisfies,
  isPrivateObject,
  teamRoleSatisfies,
  teamRolesSatisfying,
} from "./team-access";
export {
  EMPTY_READ_SCOPE,
  type ReadScope,
  UNRESTRICTED_READ_SCOPE,
  filterIdsByReadScope,
  isEmptyReadScope,
  readScopeAllows,
} from "./read-scope";
export {
  CAPABILITY_LEVELS,
  type CapabilityDefinition,
  type CapabilityId,
  type CapabilityInput,
  type CapabilityIssue,
  type CapabilityIssueCode,
  type CapabilityLevel,
  type CapabilityRef,
  type CapabilityRegistry,
  type CapabilityScope,
  PRESET_ROLES,
  PRESET_ROLE_IDS,
  type PresetRole,
  type PresetRoleId,
  capabilityLevelRank,
  defineCapabilities,
  presetForLevel,
  resolveCapabilityClosure,
  rulesForCapabilities,
  validateCapabilityRegistry,
} from "./capabilities";
export {
  type BrandIconName,
  type IconName,
  type LucideIconName,
  type PluginIcon,
  type SvgIcon,
  type UrlIcon,
  lucideIconSchema,
  pluginIconSchema,
} from "./icons";
export * from "./transport-client";
export * from "./json-schema";
export * from "./schema-tree";
export {
  aiCallEffect,
  aiExposureCallEffect,
  whenInput,
  type AiCallEffect,
} from "./ai-effect";
export * from "./chart-types";
export {
  type RequireInstanceAccess,
  type TypedContractProcedureBuilder,
  proc,
} from "./procedure-builder";
// A plugin's contract is inferred from these. Exported here so the plugin's
// declarations can name them without a dependency on @orpc/contract of its own
// (TS2883 in a package installed from npm).
export type {
  ContractProcedureBuilderWithInputOutput,
  ErrorMap,
} from "@orpc/contract";
export {
  type NoRuleGate,
  type ProcedureGate,
  type ProcedureGateKind,
  type ProcedureWithMeta,
  type ResolvedProcedureGate,
  resolveProcedureGate,
} from "./procedure-gate";
export * from "./procedure-access";
export * from "./error-utils";
export {
  egressErrorText,
} from "./egress-error";
export {
  GENERIC_ERROR_TEXT,
  type UserFacingError,
  type UserFacingErrorKind,
  userFacingError,
  userFacingErrorText,
} from "./user-facing-error";
export * from "./sandbox-policy";
export {
  APP_DOC_SLUGS,
  type AppDocSlug,
  type AppDocSlugKey,
  docsPath,
  docsUrl,
} from "./docs-links";
export {
  AUTOMATION_SECRET_MARKER_PREFIX,
  SECRET_CLEAR_SENTINEL,
  isSecretClearSentinel,
  isStoredSecretMarker,
} from "./secret-field";
export {
  buildClonedName,
} from "./clone-naming";
export {
  type ExtractedMention,
  type MentionRef,
  buildMentionMarkdown,
  extractMentions,
  rewriteMentions,
} from "./mention-links";
export * from "./ai-exposure";
export {
  readPreviewPath,
  renderPreviewSummary,
} from "./ai-preview";
export {
  type DocumentableMeta,
  type ProcedureDocsSource,
  type ProcedureEffect,
  type ResolvedProcedureDocs,
  resolveProcedureDocs,
} from "./procedure-docs";
export * from "./status";
export {
  type ContributedSettingsSection,
  type ResolvedSettingsPage,
  SETTINGS_GROUP_META,
  SETTINGS_ROOT_PATH,
  type SettingsFieldDescriptor,
  type SettingsGroup,
  type SettingsGroupMeta,
  SettingsGroups,
  type SettingsKeywordContribution,
  type SettingsPageDescriptor,
  type SettingsPageRouteNames,
  type SettingsRouteNames,
  type SettingsSearchEntry,
  type SettingsSearchHit,
  type SettingsSearchMatch,
  type SettingsSectionDescriptor,
  type SettingsSubRoute,
  applySettingsKeywords,
  buildSettingsRegistry,
  buildSettingsSearchIndex,
  defineSettingsPage,
  defineSettingsSection,
  filterVisibleSettings,
  resolveSettingsPath,
  searchSettings,
  settingsFieldsFromSchema,
  settingsGroupSchema,
  settingsKeywordContributionSchema,
  settingsPageTrail,
} from "./settings";
export {
  type SettingsRouteMap,
  type SettingsRouteSet,
  settingsRouteMap,
  settingsRoutes,
  settingsSectionRoute,
  settingsSectionRouteMap,
} from "./settings-routes";
export {
  type Gate,
  type GatePrincipal,
  NO_TEAM_GRANTS,
  PUBLIC_GATE,
  SIGNED_IN_GATE,
  type TeamGrantLevel,
  type TeamGrantNeed,
  type TeamGrantTypes,
  assertValidGate,
  canAccessType,
  evaluateGate,
  gateNamesTeamManagers,
  gateTeamNeeds,
  teamGrantTypes,
} from "./gate";
export {
  type ClosedPageText,
  describeWhoCanOpen,
} from "./settings-gate-text";
export {
  REFRESH_INTERVALS,
  RefreshIntervalSchema,
  type ResolvedTimeRange,
  TIME_RANGE_PRESETS,
  TimeExpressionSchema,
  type TimeRange,
  type TimeRangePreset,
  TimeRangeSchema,
  describeTimeRange,
  isRelativeTimeRange,
  pickGrain,
  resolveTimeRange,
  zoomOutTimeRange,
} from "./time-range";
export * from "./usable-gate";
export * from "./trim-slashes";
export {
  trimChars,
  trimCharsEnd,
} from "./trim-chars";
export * from "./markdown-links";
export {
  type ParseStoredConfigOptions,
  parseStoredConfig,
} from "./stored-config";
export {
  type ParseError,
  type ParseResult,
  type ParseSuccess,
  Versioned,
  type VersionedOptions,
  type VersionedPluginRecord,
  type VersionedRecord,
} from "./config-versioning";
export {
  type ConfigMeta,
  type FieldDurationHint,
  type FieldEnumLabel,
  type FieldResourceHint,
  type FormSection,
  type PlainConfigMeta,
  type RegistryConfigHint,
  type SecretMeta,
  configBoolean,
  configNumber,
  configString,
  getConfigMeta,
  isDestinationSchema,
  isStepDestinationSchema,
  isSecretSchema,
  secret,
  validateSecretIds,
  withConfigMeta,
} from "./zod-config";
export {
  schemaAlternatives,
  secretSchemaPaths,
  secretsOptionalSchema,
  topLevelSecretFields,
} from "./secret-schema";
export {
  BUILTIN_FIELD_KINDS,
  type ConfigRegistryRef,
  type DurationFieldUi,
  type FieldHelp,
  type FieldKind,
  type FieldKindValue,
  type FieldUi,
  type FormDefinition,
  type OptionsResolverRef,
  type ResourceFieldUi,
  type TextFormat,
  defineConfigRegistry,
  defineFieldKind,
  defineForm,
  defineOptionsResolver,
  field,
  getRegistryConfigHint,
  registryConfig,
} from "./field";
export {
  DURATION_STORAGE_UNITS,
  DURATION_UNIT_MS,
  type DurationLiteral,
  type DurationObject,
  DurationObjectSchema,
  type DurationStorage,
  type DurationStorageUnit,
  type DurationStyle,
  formatDuration,
  msToStoredDuration,
  parseDurationLiteral,
  storedDurationToMs,
} from "./duration";
export {
  CHANGES_SAVED,
  doneText,
  editorTitle,
  issueText,
  loadErrorText,
  NO_TEAM_LABEL,
  owningTeamSummary,
  requiredMessage,
  type DoneVerb,
} from "./glossary";
export * from "./measured-value";
export * from "./count-label";
export * from "./unknown-name";
export * from "./no-longer-exists";
export * from "./chunk";
export * from "./define-settings";
export * from "./schema-utils";
export * from "./registry-definition";
export {
  type RegistryMetaDto,
  compareRegistryEntries,
  registryEntryName,
  registryMetaDtoSchema,
  toRegistryMetaDto,
} from "./registry-meta";
export * from "./core-plugin";
export { declaringPluginId } from "./plugin-arguments";
export {
  type DeclaringPlugin,
  MAX_QUALIFIED_ID_CHARS,
  type QualifiedId,
  assertQualifiedBy,
  declaredId,
  isQualifiedBy,
  parseQualifiedId,
  qualifiedIdSchema,
  qualifyId,
} from "./qualified-id";
export * from "./connection-test";
export * from "./text";
export {
  type StoredText,
  StoredTextSchema,
  resolveStoredText,
  toStoredText,
} from "./stored-text";
export {
  DEV_PERSONAS,
  type DevPersona,
  type DevPersonaIdentity,
  type DevPersonaSeed,
  buildDevPersonaSeed,
  devPersonaSchema,
} from "./dev-personas";
export {
  type ActualType,
  type AssertableField,
  type AssertableFieldDto,
  AssertableFieldDtoSchema,
  type AssertableFieldOf,
  type AssertableKeys,
  type AssertableKind,
  type AssertableKindFor,
  AssertableKindSchema,
  type AssertableMap,
  type AssertableRule,
  type AssertionGroup,
  AssertionGroupInputSchema,
  AssertionGroupSchema,
  type AssertionIssue,
  type AssertionItem,
  AssertionItemSchema,
  type AssertionRule,
  AssertionRuleInputSchema,
  AssertionRuleSchema,
  type AssertionSet,
  type AssertionSetEvaluation,
  type AssertionSetInput,
  AssertionSetInputSchema,
  AssertionSetSchema,
  type AssertionVerdict,
  type CollectorResultContract,
  type CollectorResultContractDto,
  CollectorResultContractDtoSchema,
  type DefaultAssertableKeys,
  type DefaultRule,
  type DescribeField,
  type EvaluateSetInput,
  type FieldDescription,
  type GroupMemberRule,
  GroupMemberRuleInputSchema,
  GroupMemberRuleSchema,
  type GroupMode,
  GroupModeSchema,
  type GroupOutcome,
  type JsonPathMatch,
  LENGTH_OPERATORS,
  type LinearRegex,
  LIST_OPERATORS,
  MAX_RULES_PER_GROUP,
  MAX_RULES_PER_SET,
  NUMERIC_OPERATORS,
  OPERATOR_LABELS,
  PATTERN_OPERATORS,
  type PatternBudget,
  PatternLimitError,
  type PatternRunner,
  RULE_ID_MAX,
  RULE_JSON_PATH_MAX,
  RULE_VALUE_MAX,
  RULE_OPERATORS,
  type ResultViewerKind,
  type RuleExpectedType,
  RuleExpectedTypeSchema,
  type RuleFailureClauseInput,
  type RuleMatchMode,
  RuleMatchModeSchema,
  type RuleOperator,
  RuleOperatorSchema,
  type RuleOutcome,
  type RuleReason,
  type RuleSentenceInput,
  type RuleSeverity,
  RuleSeveritySchema,
  type RuleState,
  type RuleValue,
  RuleValueSchema,
  type SkippedRule,
  TEXT_OPERATORS,
  VALUELESS_OPERATORS,
  compileUserPattern,
  createPatternRunner,
  childJsonPath,
  defineCollectorResult,
  defineResultViewerKind,
  describeRulePath,
  evaluateAssertionSet,
  evaluateRule,
  expectedPhrase,
  flattenAssertionSet,
  formatValue,
  isAssertionGroup,
  isIndefiniteJsonPath,
  isMeasuredField,
  isValuelessOperator,
  needsLegacyComparison,
  normalizeAssertionSet,
  operatorsForKind,
  queryJsonPath,
  readAssertionSet,
  readStoredRules,
  rulesForApi,
  keptStoredRules,
  StoredAssertionSetSchema,
  ruleFailureClause,
  ruleSentence,
  ruleSubject,
  suggestMeasuredBound,
  validateAssertionSet,
  withoutUnfinishedRules,
} from "./assertions";
export {
  RESULT_VERDICT_WORD,
  type ResultBodySection,
  ResultBodySectionSchema,
  type ResultEnvelope,
  ResultEnvelopeSchema,
  type ResultGroupOutcome,
  ResultGroupOutcomeSchema,
  type ResultHeadersSection,
  ResultHeadersSectionSchema,
  type ResultRuleOutcome,
  ResultRuleOutcomeSchema,
  type ResultSection,
  ResultSectionSchema,
  type ResultStage,
  ResultStageSchema,
  type ResultStageStep,
  ResultStageStepSchema,
  type ResultStreamSection,
  ResultStreamSectionSchema,
  ResultTimingPhaseSchema,
  type ResultTimings,
  ResultTimingsSchema,
  type ResultValueSection,
  ResultValueSectionSchema,
  type ResultVerdict,
  ResultVerdictSchema,
  TRANSPORT_STAGES,
  type TransportStageId,
  TransportStageIdSchema,
  simpleTestEnvelope,
  transportStageSteps,
} from "./result-envelope";
export {
  SYSTEM_FILTER_ALIAS_PARAM,
  SYSTEM_FILTER_PARAM,
  readSystemFilter,
  readSystemFilterName,
  systemFilterHref,
  withoutSystemFilter,
  writeSystemFilter,
} from "./system-filter";
export * from "./to-record";
export {
  type TestRule,
} from "./test-rule-ids";
export { browserTimeZone, listTimeZones } from "./time-zones";
