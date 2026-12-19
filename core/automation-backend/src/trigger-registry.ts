import type { PluginMetadata } from "@checkstack/common";
import {
  createOwnedRegistry,
  enforceConfigBounds,
  toJsonSchema,
  Versioned,
} from "@checkstack/backend-api";
import { subjectProvisionOfJsonSchema } from "@checkstack/automation-common";
import type {
  DefinedTrigger,
  RegisteredTrigger,
} from "@checkstack/automation-backend-api";

/**
 * Registry for automation triggers. Plugins register triggers here through
 * `automationTriggerExtensionPoint`; the dispatch engine reads from this
 * registry in `afterPluginsReady` to wire up hook subscriptions and custom
 * setups.
 */
export interface TriggerRegistry {
  /** Register a trigger built with `defineTrigger` (the erased, checked form). */
  register(definition: DefinedTrigger, pluginMetadata: PluginMetadata): void;

  /** Get every registered trigger. */
  getTriggers(): RegisteredTrigger[];
  /** Look up a trigger by its fully qualified id. */
  getTrigger(qualifiedId: string): RegisteredTrigger | undefined;
  /** Group triggers by their category for UI listings. */
  getTriggersByCategory(): Map<string, RegisteredTrigger[]>;
  hasTrigger(qualifiedId: string): boolean;
}

export function createTriggerRegistry(): TriggerRegistry {
  // Ids are `<pluginId>.<localId>` ("prefix"): the contributor passes its local
  // id. A duplicate throws naming both plugins; uninstall removes the entries.
  const triggers = createOwnedRegistry<RegisteredTrigger>({
    name: "automation.trigger",
    idMode: "prefix",
  });

  // Former qualified id -> current qualified id. A trigger that is not (or no
  // longer) registered under the current id is never resolved through an alias.
  const aliasTargets = new Map<string, string>();
  const resolve = (id: string): string =>
    triggers.has(id) ? id : (aliasTargets.get(id) ?? id);

  return {
    register(definition: DefinedTrigger, pluginMetadata: PluginMetadata): void {
      const qualifiedId = `${pluginMetadata.pluginId}.${definition.id}`;
      // Defence in depth: a trigger must be reachable somehow.
      if (!definition.hook && !definition.setup) {
        throw new Error(
          `Trigger ${qualifiedId} has neither a hook nor a setup callback; it cannot fire.`,
        );
      }

      if (definition.config) {
        enforceConfigBounds({
          label: `automation-trigger:${qualifiedId}`,
          schema: definition.config.schema,
        });
      }
      const payloadVersioned =
        definition.payloadSchema instanceof Versioned
          ? definition.payloadSchema
          : new Versioned({ version: 1, schema: definition.payloadSchema });
      const payloadJsonSchema = toJsonSchema(payloadVersioned.schema);
      const configJsonSchema = definition.config
        ? toJsonSchema(definition.config.schema)
        : undefined;

      // Spread the definition so every registry-metadata field (docsUrl, order,
      // deprecated, stability, since, keywords, capabilities, aliases) reaches
      // the registered entry without being re-listed here.
      const registered: RegisteredTrigger = {
        ...definition,
        category: definition.category ?? "Uncategorized",
        payloadSchema: payloadVersioned.schema,
        payloadVersioned,
        payloadVersion: payloadVersioned.version,
        qualifiedId,
        ownerPluginId: pluginMetadata.pluginId,
        payloadJsonSchema,
        configJsonSchema,
        subjectProvision:
          definition.providesSubject ??
          subjectProvisionOfJsonSchema(payloadJsonSchema),
      };

      triggers.register({ owner: pluginMetadata, definition: registered });
      // Former qualified ids keep resolving (see `TriggerDefinition.aliases`).
      for (const alias of definition.aliases ?? []) {
        aliasTargets.set(alias, qualifiedId);
      }
    },

    getTriggers(): RegisteredTrigger[] {
      return triggers.list();
    },

    getTrigger(qualifiedId: string): RegisteredTrigger | undefined {
      return triggers.get(resolve(qualifiedId));
    },

    getTriggersByCategory(): Map<string, RegisteredTrigger[]> {
      const byCategory = new Map<string, RegisteredTrigger[]>();
      for (const trigger of triggers.list()) {
        const category = trigger.category ?? "Uncategorized";
        const existing = byCategory.get(category) ?? [];
        existing.push(trigger);
        byCategory.set(category, existing);
      }
      return byCategory;
    },

    hasTrigger(qualifiedId: string): boolean {
      return triggers.has(resolve(qualifiedId));
    },
  };
}
