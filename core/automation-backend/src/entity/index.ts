/**
 * Public surface of the entity state machine (reactive automation engine
 * §4). The internal `ENTITY_CHANGED` hook (`./hook`) is deliberately NOT
 * re-exported — `defineEntity` is the only typed path that emits an
 * entity-change event (§6.1).
 */
export { entityExtensionPoint } from "@checkstack/automation-backend-api";
export type { EntityExtensionPoint } from "@checkstack/automation-backend-api";
export { defineEntityTrigger, deriveEntityTriggerEvents, entityTriggerPayload, DEFINED_ENTITY_TRIGGER } from "@checkstack/automation-backend-api";
export type { AnyEntityTriggerSpec, DefinedEntityTrigger, EntityTriggerPayloadResult, EntityTriggerSpec } from "@checkstack/automation-backend-api";
export { defineEntityType, parseEntityChange } from "@checkstack/automation-backend-api";
export { entityChangeRegistration } from "./entity-change-registration";
export type { EntityChangeOf, EntityType, ParsedEntityChange } from "@checkstack/automation-backend-api";
export { createChangeDeriverRegistry } from "./change-derivers";
export type { EntityChangeDeriver, EntityChangePayloadBuilder, EntityChangePayloadMapper } from "@checkstack/automation-backend-api";
export type { ChangeDeriverRegistry } from "./change-derivers";
export { createEntityChangedSubscriptions } from "./on-entity-changed";
export type { OnEntityChanged, OnEntityChangedInput, EntityChangedHandler, EntityChangedDelivery, EntityChangedUnsubscribe } from "@checkstack/automation-backend-api";
export type { EntityChangedSubscriptions } from "./on-entity-changed";
export type { DefineEntity, DefineEntityInput, DeclareNonReactiveState, DeclareNonReactiveStateInput, EntityHandle, EntityMutationOpts, EntityRead, MutateInput, RemoveInput } from "@checkstack/automation-backend-api";
export { withEntityWrite, withEntityRemove } from "@checkstack/automation-backend-api";

// Internal wiring surface (consumed by automation-backend's index.ts).
export { createEntityRegistry } from "./registry";
export type { EntityRegistry } from "./registry";
export { createEntityStore } from "./entity-store";
export type { EntityTx } from "./entity-store";
export { createChangeEmitter } from "./change-emitter";
export type { ChangeEmitter } from "./change-emitter";
