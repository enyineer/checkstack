// The Backstage-specific glue contracts on the Checkstack side: the annotation
// names, the entity-ref / source-ref formats and parsers, the OAuth
// registration constants, the import provider config schema, and the link
// provenance + ignore-list types. Frozen in P1-freeze.

export { pluginMetadata } from "./plugin-metadata";
export {
  BACKSTAGE_ANNOTATION_IMPORT,
  BACKSTAGE_ANNOTATION_SYSTEM_ID,
} from "./annotations";
export {
  BACKSTAGE_ENTITY_REF_MAX_LENGTH,
  backstageEntityRefSchema,
  backstageSourceRef,
  checkstackSystemIdSchema,
  formatBackstageEntityRef,
  parseBackstageEntityRef,
  type BackstageEntityRef,
} from "./entity-ref";
export {
  BACKSTAGE_IMPORT_ALLOWLIST_MAX,
  BACKSTAGE_IMPORT_DEFAULT_SYNC_INTERVAL_SECONDS,
  backstageImportConfigSchema,
  backstageProviderName,
  type BackstageImportConfig,
} from "./import-config";
export {
  backstageCatalogEntitySchema,
  backstageCatalogUrlFromRef,
  backstageEntityCatalogUrl,
  BACKSTAGE_IMPORT_PROVIDER_LOCAL_ID,
  BACKSTAGE_IMPORT_PROVIDER_TYPE_ID,
  backstageImportExtrasSchema,
  backstageImportPlanEntrySchema,
  backstageImportPlanSchema,
  backstageImportProviderForm,
  buildBackstageSystemManifest,
  catalogEntityRef,
  foldBackstageEntityName,
  isEntityImported,
  planBackstageImport,
  type BackstageCatalogEntity,
  type BackstageImportExtras,
  type BackstageImportPlan,
  type BackstageImportPlanEntry,
  type ManagedBackstageSystem,
} from "./import-provider";
export {
  backstageGroupTeamsKind,
  backstageTeamKind,
  normalizeGroupRef,
} from "./team-fields";
export {
  describeLinkSource,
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
  ownerTeamOf,
  planTeamSync,
  teamMembershipSourceSchema,
  teamSyncApplyResultSchema,
  teamSyncPlanEntrySchema,
  teamSyncPlanSchema,
  teamSyncPreviewSchema,
  unresolvedTeamMemberSchema,
  type BackstageGroupEntity,
  type BackstageTeamGroup,
  type CheckstackTeam,
  type CheckstackTeamMembership,
  type TeamSyncApplyResult,
  type TeamSyncOptions,
  type TeamSyncPlan,
  type TeamSyncPlanEntry,
  type TeamSyncPreview,
  type UnresolvedTeamMember,
} from "./team-sync";
export {
  BACKSTAGE_CHANNEL_STRATEGY_ID,
  BACKSTAGE_DIRECTORY_KEY_OPTIONS,
  BACKSTAGE_IDENTITY_MATCH_METHODS,
  BACKSTAGE_SAME_IDP_SUBJECT_KEYS,
  ambiguousDirectoryKeySchema,
  backstageDirectoryEntrySchema,
  backstageIdentityMatchMethodSchema,
  backstageUserEntitySchema,
  checkstackDirectoryEntrySchema,
  defaultBackstageKeyForMethod,
  directoryMatchPlanSchema,
  directoryMatchSchema,
  identityMappingConfirmResultSchema,
  identityMappingCountsSchema,
  identityMappingPreviewSchema,
  planDirectoryMatches,
  type AmbiguousDirectoryKey,
  type BackstageIdentityMatchMethod,
  type BackstageUserEntity,
  type CheckstackAccount,
  type DirectoryMatch,
  type DirectoryMatchPlan,
  type IdentityMappingConfirmResult,
  type IdentityMappingCounts,
  type IdentityMappingPreview,
} from "./identity";
export {
  BACKSTAGE_LINK_PROVENANCE,
  backstageLinkIgnoreEntrySchema,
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
export { backstageSettingsPage } from "./settings";
export { backstageLegacyRedirects, backstageRoutes } from "./routes";
