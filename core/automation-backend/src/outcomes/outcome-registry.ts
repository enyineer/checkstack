import type { PluginMetadata } from "@checkstack/common";
import {
  createOwnedRegistry,
  enforceConfigBounds,
} from "@checkstack/backend-api";
import { toJsonSchema } from "@checkstack/common";
import { TARGET_DIMENSIONS } from "@checkstack/automation-common";
import type { OutcomeSpec, RegisteredOutcome } from "@checkstack/automation-backend-api";

/** An outcome dropped at validation, and why. */
export interface DroppedOutcome {
  qualifiedId: string;
  ownerPluginId: string;
  reason: string;
}

/** A registered outcome plus its params as JSON Schema (for catalogues). */
export type CatalogOutcome = RegisteredOutcome & {
  paramsJsonSchema?: Record<string, unknown>;
};

/**
 * Registry of outcomes contributed through `automationOutcomeExtensionPoint`.
 *
 * Registration checks what it can on its own (slug id, unique qualified id,
 * declared dimensions, params bounds) and throws on a programming error, like
 * the trigger registry. Whether `entityKind` exists is only known once every
 * plugin has registered, so `validate` runs in `afterPluginsReady` and DROPS
 * outcomes over an unknown kind; the caller logs every drop loudly.
 */
export interface OutcomeRegistry {
  /**
   * Register an outcome in its erased form (what `defineOutcome` returns; the
   * plugin-facing extension point only accepts that).
   */
  register(spec: OutcomeSpec, pluginMetadata: PluginMetadata): void;
  /** Drop outcomes whose entity kind is not registered. Idempotent. */
  validate(input: { knownEntityKinds: ReadonlyArray<string> }): {
    dropped: DroppedOutcome[];
  };
  /** Every outcome that is registered and not dropped. */
  getOutcomes(): CatalogOutcome[];
  getOutcome(qualifiedId: string): CatalogOutcome | undefined;
}

const OUTCOME_ID_RE = /^[a-z][a-z0-9_]*$/;

export function createOutcomeRegistry(): OutcomeRegistry {
  // Ids are `<pluginId>.<localId>` ("prefix") and persisted by automations.
  // A duplicate throws naming both plugins; uninstall removes the entries.
  const outcomes = createOwnedRegistry<CatalogOutcome>({
    name: "automation.outcome",
    idMode: "prefix",
  });

  return {
    register(spec, pluginMetadata) {
      const qualifiedId = `${pluginMetadata.pluginId}.${spec.id}`;
      if (!OUTCOME_ID_RE.test(spec.id)) {
        throw new Error(
          `Outcome ${qualifiedId}: id must be a lower-case slug (letters, digits, underscores).`,
        );
      }
      if (spec.targetDimensions.length === 0) {
        throw new Error(
          `Outcome ${qualifiedId} declares no target dimensions; it needs at least one of ${TARGET_DIMENSIONS.join(", ")}.`,
        );
      }
      if (new Set(spec.targetDimensions).size !== spec.targetDimensions.length) {
        throw new Error(
          `Outcome ${qualifiedId} lists a target dimension more than once.`,
        );
      }
      if (
        spec.shape === "state" &&
        spec.conditionOnly === true &&
        spec.conditionLabel === undefined
      ) {
        throw new Error(
          `Outcome ${qualifiedId} is condition-only but has no conditionLabel; a state outcome needs a trigger, a condition, or both.`,
        );
      }
      if (spec.params) {
        enforceConfigBounds({
          label: `automation-outcome:${qualifiedId}`,
          schema: spec.params.schema,
        });
      }
      // Stored erased: `defineOutcome` already wrapped the typed callbacks so
      // they validate the state / params every caller passes in.
      const stored: CatalogOutcome = {
        ...spec,
        qualifiedId,
        ownerPluginId: pluginMetadata.pluginId,
        paramsJsonSchema: spec.params
          ? toJsonSchema(spec.params.schema)
          : undefined,
      };
      outcomes.register({ owner: pluginMetadata, definition: stored });
    },

    validate({ knownEntityKinds }) {
      const known = new Set(knownEntityKinds);
      const dropped: DroppedOutcome[] = [];
      for (const { id: qualifiedId, definition: outcome } of outcomes.entries()) {
        if (known.has(outcome.entityKind)) continue;
        outcomes.unregister({ id: qualifiedId });
        dropped.push({
          qualifiedId,
          ownerPluginId: outcome.ownerPluginId,
          reason: `entity kind "${outcome.entityKind}" is not registered (is the plugin that defines it installed?)`,
        });
      }
      return { dropped };
    },

    getOutcomes() {
      return outcomes.list();
    },

    getOutcome(qualifiedId) {
      return outcomes.get(qualifiedId);
    },
  };
}
