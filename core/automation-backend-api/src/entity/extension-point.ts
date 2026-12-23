import { pluginMetadata } from "@checkstack/automation-common";
import { createExtensionPoint } from "@checkstack/backend-api";

import type { DeclareNonReactiveState, DefineEntity } from "./define-entity";
import type { OnEntityChanged } from "./entity-changed-types";

/**
 * The `automation.entity` extension point — the single typed path to
 * reactive entity state (reactive automation engine §4.2). automation-
 * backend owns the entity store, scope projection, and wake-index, so it
 * registers this impl in Phase 1 (`register`); other plugins resolve it via
 * `env.getExtensionPoint(entityExtensionPoint)` and call `defineEntity` in
 * their own `register`/`init`. Cross-plugin calls are Proxy-buffered until
 * automation-backend registers the impl.
 *
 * - `defineEntity` — declare an entity kind + get its typed mutation handle.
 *   Its `triggers` / `toPayload` describe the automation triggers the entity's
 *   changes fire; the extension point registers them and derives Stage-1
 *   routing from them (see `entity-triggers.ts`).
 * - `declareNonReactiveState` — annotate intentionally non-reactive data
 *   (§5, §15.6) so enforcement can be strict on everything unmarked.
 * - `onEntityChanged` — subscribe to ANOTHER domain's entity changes without
 *   touching the internal `ENTITY_CHANGED` hook (§6.1 design decision).
 */
export interface EntityExtensionPoint {
  defineEntity: DefineEntity;
  declareNonReactiveState: DeclareNonReactiveState;
  onEntityChanged: OnEntityChanged;
}

/**
 * Define reactive entity kinds and subscribe to entity changes, the typed
 * path to the automation engine's reactive state.
 */
export const entityExtensionPoint = createExtensionPoint<EntityExtensionPoint>({
  plugin: pluginMetadata,
  id: "entity",
    contributions: { defineEntity: { ids: "given", idAt: "kind" }, declareNonReactiveState: "call", onEntityChanged: "call" },
  description: "Define reactive entity kinds and subscribe to entity changes, the typed path to the automation engine's reactive state.",
  since: "1.0.0",
});
