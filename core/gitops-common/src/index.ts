export { pluginMetadata } from "./plugin-metadata";
export {
  entityEnvelopeSchema,
  entityMetadataSchema,
  type EntityEnvelope,
} from "./entity-envelope";
export {
  CHECKSTACK_NAMESPACE,
  CHECKSTACK_API_VERSION,
  DEPRECATED_CHECKSTACK_API_VERSIONS,
  normalizeApiVersion,
  apiVersionPatternOf,
  namespaceOf,
  isReservedNamespace,
  qualifiedKindName,
  entityKeyOf,
  parseQualifiedKindName,
} from "./namespace";
export * from "./deprecated-spelling";
export {
  entityRefSchema,
  entityRefTo,
  extractEntityRefs,
  extractEntityRefsWithPaths,
  type EntityRef,
  type LocatedEntityRef,
} from "./entity-ref";
export * from "./kind-docs";
export * from "./kind-description";
export { projectKindForAi, projectKindListForAi } from "./kind-ai-projection";
export * from "./manifest-validation";
export * from "./lenient-read";
export {
  GITOPS_SCHEMA_BASE_PATH,
  GITOPS_SCHEMA_INDEX_PATH,
  gitopsKindSchemaPath,
  gitopsSchemaModeline,
} from "./schema-endpoint";
export {
  GITOPS_OVERVIEW_SECTIONS,
  type GitOpsOverviewSection,
} from "./overview";
export * from "./access";
export { gitopsCapabilities } from "./capabilities";
export {
  gitopsRoutes,
  gitopsLegacyRedirects,
} from "./routes";
export { gitopsSettingsPage, gitopsKindRegistrySection } from "./settings";
export {
  provenanceSchema,
  provenanceStatusSchema,
  provenanceEventSchema,
  provenanceEventOutcomeSchema,
  deletionPolicySchema,
  DELETION_POLICIES,
  type Provenance,
  type ProvenanceEvent,
  type ProvenanceEventOutcome,
  type ProvenanceStatus,
} from "./provenance-types";
export { gitopsContract, GitOpsApi } from "./rpc-contract";
export * from "./status-kind";
export * from "./tour";

// Problems: "GitOps sync failing" kind + its follow target and alert type.
export * from "./problems";
export { toGitOpsSpec, type GitOpsSpec, type GitOpsSpecField, type GitOpsSpecShape, type GitOpsFormValue } from "./form-spec";
export {
  type ProviderConfigParse,
  type ProviderFormWording,
  type ProviderTokenChange,
  type ProviderTypeInfo,
  type StoredProviderConfig,
  gitProviderConfigForm,
  gitopsProviderTypeRegistry,
  parseProviderConfig,
  providerTypeInfoSchema,
  storedProviderConfigSchema,
} from "./provider-types";
export { providerDisplayName } from "./provider-name";
export { GIT_MANAGED_LABEL, GIT_MANAGED_REASON } from "./managed-text";
export * from "./problem-messages";
