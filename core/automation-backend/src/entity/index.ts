/**
 * Public surface of the entity state machine (reactive automation engine
 * §4). The internal `ENTITY_CHANGED` hook (`./hook`) is deliberately NOT
 * re-exported — `defineEntity` is the only typed path that emits an
 * entity-change event (§6.1).
 */
export { entityExtensionPoint } from "./extension-point";
export type { EntityExtensionPoint } from "./extension-point";
export {
  defineEntityTrigger,
  deriveEntityTriggerEvents,
  entityTriggerPayload,
  DEFINED_ENTITY_TRIGGER,
} from "./entity-triggers";
export type {
  AnyEntityTriggerSpec,
  DefinedEntityTrigger,
  EntityTriggerPayloadResult,
  EntityTriggerSpec,
} from "./entity-triggers";
export { defineEntityType, parseEntityChange } from "./entity-type";
export { entityChangeRegistration } from "./entity-change-registration";
export type {
  EntityChangeOf,
  EntityStateOf,
  EntityType,
  ParsedEntityChange,
} from "./entity-type";
export {
  createChangeDeriverRegistry,
} from "./change-derivers";
export type {
  ChangeDeriverRegistry,
  EntityChangeDeriver,
  EntityChangePayloadBuilder,
  EntityChangePayloadMapper,
} from "./change-derivers";
export {
  createEntityChangedSubscriptions,
} from "./on-entity-changed";
export type {
  EntityChangedSubscriptions,
  OnEntityChanged,
  OnEntityChangedInput,
  EntityChangedHandler,
  EntityChangedDelivery,
  EntityChangedUnsubscribe,
} from "./on-entity-changed";
export type {
  DefineEntity,
  DefineEntityInput,
  DeclareNonReactiveState,
  DeclareNonReactiveStateInput,
  EntityHandle,
  EntityMutationOpts,
  EntityRead,
  MutateInput,
  RemoveInput,
} from "./define-entity";
export { withEntityWrite, withEntityRemove } from "./with-entity-write";

// Internal wiring surface (consumed by automation-backend's index.ts).
export { createEntityRegistry } from "./registry";
export type { EntityRegistry } from "./registry";
export { createEntityStore } from "./entity-store";
export type { EntityTx } from "./entity-store";
export { createChangeEmitter } from "./change-emitter";
export type { ChangeEmitter } from "./change-emitter";
