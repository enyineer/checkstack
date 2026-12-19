// The Backstage-specific glue contracts on the Checkstack side: the annotation
// names, the entity-ref / source-ref formats and parsers, the OAuth
// registration constants, the import provider config schema, and the link
// provenance + ignore-list types. Frozen in P1-freeze.

export { pluginMetadata } from "./plugin-metadata";
export {
  BACKSTAGE_ANNOTATIONS,
  BACKSTAGE_ANNOTATION_IMPORT,
  BACKSTAGE_ANNOTATION_SYSTEM_ID,
  isImportAnnotationEnabled,
  type BackstageAnnotationName,
} from "./annotations";
export {
  BACKSTAGE_ENTITY_REF_MAX_LENGTH,
  BACKSTAGE_SOURCE_REF_PREFIX,
  backstageEntityRefSchema,
  backstageSourceRef,
  checkstackSystemIdSchema,
  formatBackstageEntityRef,
  isBackstageRefSegment,
  parseBackstageEntityRef,
  parseBackstageSourceRef,
  type BackstageEntityRef,
} from "./entity-ref";
export {
  BACKSTAGE_OAUTH_AUTHORIZATION_PATH,
  BACKSTAGE_OAUTH_CLIENT_NAME,
  BACKSTAGE_OAUTH_CLIENT_TYPE,
  BACKSTAGE_OAUTH_DCR_REGISTRATION_PATH,
  BACKSTAGE_OAUTH_PKCE_METHOD,
  BACKSTAGE_OAUTH_REDIRECT_PATH,
  BACKSTAGE_OAUTH_REGISTRATION_METHOD,
  BACKSTAGE_OAUTH_SCOPES,
  BACKSTAGE_OAUTH_TOKEN_ENDPOINT_AUTH_METHOD,
  BACKSTAGE_OAUTH_TOKEN_PATH,
  BACKSTAGE_STATIC_CLIENT_CONFIG,
} from "./oauth";
export {
  BACKSTAGE_IMPORT_ALLOWLIST_MAX,
  BACKSTAGE_IMPORT_DEFAULT_SYNC_INTERVAL_SECONDS,
  BACKSTAGE_IMPORT_SECRET_FIELDS,
  backstageImportConfigSchema,
  backstageProviderName,
  isBackstageImportSecretField,
  type BackstageImportConfig,
  type BackstageImportSecretField,
} from "./import-config";
export {
  backstageCatalogEntitySchema,
  backstageCatalogUrlFromRef,
  backstageEntityCatalogUrl,
  backstageImportExtrasSchema,
  backstageImportPlanEntrySchema,
  backstageImportPlanSchema,
  backstageImportProviderForm,
  backstageSystemDisplayName,
  buildBackstageSystemManifest,
  catalogEntityRef,
  catalogEntitySourceRef,
  foldBackstageEntityName,
  isEntityImported,
  planBackstageImport,
  type BackstageCatalogEntity,
  type BackstageImportExtras,
  type BackstageImportPlan,
  type BackstageImportPlanEntry,
} from "./import-provider";
export {
  describeLinkSource,
  isAllowedLinkLocation,
  isAllowedLinkSourceUrl,
  linkLocationSchema,
  type LinkSource,
} from "./link-source";
export {
  BACKSTAGE_REJECTED_TAB_LABEL,
  BACKSTAGE_REJECT_LINK_LABEL,
} from "./glossary";
export {
  backstageTeamGroupSchema,
  backstageGroupEntitySchema,
  buildTeamGroups,
  checkstackTeamMembershipSchema,
  checkstackTeamSchema,
  groupMemberRefs,
  normalizeMemberRef,
  planTeamSync,
  teamMembershipSourceSchema,
  teamSyncApplyResultSchema,
  teamSyncPlanEntrySchema,
  teamSyncPlanSchema,
  unresolvedTeamMemberSchema,
  type BackstageGroupEntity,
  type BackstageTeamGroup,
  type CheckstackTeam,
  type CheckstackTeamMembership,
  type TeamSyncApplyResult,
  type TeamSyncOptions,
  type TeamSyncPlan,
  type TeamSyncPlanEntry,
  type UnresolvedTeamMember,
} from "./team-sync";
export {
  BACKSTAGE_CHANNEL_STRATEGY_ID,
  BACKSTAGE_DIRECTORY_KEY_OPTIONS,
  BACKSTAGE_IDENTITY_LINK_METHODS,
  BACKSTAGE_IDENTITY_MATCH_METHODS,
  BACKSTAGE_SAME_IDP_SUBJECT_KEYS,
  BACKSTAGE_VOUCHED_LABEL,
  ambiguousDirectoryKeySchema,
  backstageDirectoryEntrySchema,
  backstageIdentityLinkMethodSchema,
  backstageIdentityMatchMethodSchema,
  backstageUserEntitySchema,
  checkstackDirectoryEntrySchema,
  defaultBackstageKeyForMethod,
  directoryMatchPlanSchema,
  directoryMatchSchema,
  identityLinkLabel,
  identityMappingConfirmResultSchema,
  identityMappingCountsSchema,
  identityMappingPreviewSchema,
  isProvenIdentityLink,
  normalizeDirectoryKey,
  planDirectoryMatches,
  type AmbiguousDirectoryKey,
  type BackstageIdentityLinkMethod,
  type BackstageIdentityMatchMethod,
  type BackstageUserEntity,
  type DirectoryMatch,
  type DirectoryMatchPlan,
  type IdentityMappingConfirmResult,
  type IdentityMappingCounts,
  type IdentityMappingPreview,
} from "./identity";
export {
  BACKSTAGE_LINK_PROVENANCE,
  backstageLinkIgnoreEntrySchema,
  backstageLinkIgnoreListSchema,
  backstageLinkProvenanceSchema,
  isAnnotationLinkIgnored,
  type BackstageLinkIgnoreEntry,
  type BackstageLinkProvenance,
} from "./link";
export {
  entityLinkClaimSchema,
  linkReviewSchema,
  suggestedEntityLinkSchema,
  suggestionReasonLabel,
  type EntityLinkClaim,
  type LinkReview,
  type SuggestedEntityLink,
} from "./review";
export { backstageContract, BackstageApi } from "./rpc-contract";
export { backstageLinksSettingsPage, backstageSetupSettingsPage } from "./settings";
export { backstageRoutes, backstageSetupRoutes } from "./routes";
