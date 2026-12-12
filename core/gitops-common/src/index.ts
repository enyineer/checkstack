export { pluginMetadata } from "./plugin-metadata";
export {
  entityEnvelopeSchema,
  entityMetadataSchema,
  CHECKSTACK_API_VERSION,
  CHECKSTACK_API_VERSION_ALIASES,
  normalizeApiVersion,
  isKnownApiVersion,
  type EntityEnvelope,
} from "./entity-envelope";
export {
  entityRefSchema,
  entityRefTo,
  extractEntityRefs,
  extractEntityRefsWithPaths,
  type EntityRef,
  type LocatedEntityRef,
} from "./entity-ref";
export {
  type EntityKindDefinition,
  type EntityKindDefinitionBase,
  type EntityKindExtensionDefinition,
  type KindDeleteFn,
  type KindDeletion,
  type EntityKindRegistry,
  type KindSpecIssue,
  type ReconcileContext,
  type SpecSchemaDocumentation,
  type SpecSchemaDocumentationProvider,
} from "./entity-kind-registry";
export * from "./kind-docs";
export * from "./kind-description";
export { projectKindForAi, projectKindListForAi } from "./kind-ai-projection";
export * from "./manifest-validation";
export * from "./lenient-read";
export * from "./schema-endpoint";
export {
  GITOPS_OVERVIEW_SECTIONS,
  type GitOpsOverviewSection,
} from "./overview";
export * from "./access";
export { gitopsCapabilities } from "./capabilities";
export {
  gitopsRoutes,
  gitopsLegacyRedirect,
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
export {
  deriveSourceUrl,
  type DeriveSourceUrlInput,
} from "./source-url";
export * from "./status-kind";
export * from "./tour";

// Problems: "GitOps sync failing" kind + its follow target and alert type.
export * from "./problems";
export { toGitOpsSpec, type GitOpsSpec, type GitOpsSpecField, type GitOpsSpecShape, type GitOpsFormValue } from "./form-spec";
export * from "./provider-types";
