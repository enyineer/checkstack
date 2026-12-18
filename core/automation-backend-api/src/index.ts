export * from "./action-types";
export * from "./dry-run";
export { automationHooks } from "./hooks";
export * from "./extension-points";
export * from "./health-state";
export * from "./outcomes/outcome-types";
export * from "./outcomes/define-outcome";
export * from "./entity/define-entity";
export * from "./entity/entity-type";
export * from "./entity/entity-triggers";
export * from "./entity/with-entity-write";
export * from "./entity/change-types";
export * from "./entity/entity-changed-types";
export {
  entityExtensionPoint,
  type EntityExtensionPoint,
} from "./entity/extension-point";
export { makeEntityDrivenTriggerSetup } from "./entity-driven-trigger";
export { automationPrimitiveIds } from "./primitive-ids";
export * from "./numeric";
export * from "./numeric-state-trigger";
// Helpers every contributor needs, re-exported so a domain plugin depends on
// this one package (the shared wire types still live in automation-common).
export {
  entityRef,
  entityRefArray,
  extractEntityRefs,
  RUN_SUBJECT_KINDS,
  defineAutomationTemplate,
  qualifiedCapabilityId,
  type EntityRefKind,
  type EntityChanged,
  type AutomationTemplateInput,
} from "@checkstack/automation-common";
