import type { PluginMetadata } from "@checkstack/common";
import { enforceConfigBounds, toJsonSchema } from "@checkstack/backend-api";
import { subjectProvisionOfJsonSchema } from "@checkstack/automation-common";
import type { DefinedTrigger, RegisteredTrigger } from "./action-types";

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
  const triggers = new Map<string, RegisteredTrigger>();

  return {
    register(definition: DefinedTrigger, pluginMetadata: PluginMetadata): void {
      const qualifiedId = `${pluginMetadata.pluginId}.${definition.id}`;
      if (triggers.has(qualifiedId)) {
        throw new Error(
          `Trigger ${qualifiedId} already registered — likely a duplicate registration in ${pluginMetadata.pluginId}.`,
        );
      }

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
      const payloadJsonSchema = toJsonSchema(definition.payloadSchema);
      const configJsonSchema = definition.config
        ? toJsonSchema(definition.config.schema)
        : undefined;

      const registered: RegisteredTrigger = {
        id: definition.id,
        label: definition.label,
        description: definition.description,
        category: definition.category ?? "Uncategorized",
        pickerGroup: definition.pickerGroup,
        icon: definition.icon,
        payloadSchema: definition.payloadSchema,
        config: definition.config,
        contextKey: definition.contextKey,
        contextKeyLabel: definition.contextKeyLabel,
        providesSubject: definition.providesSubject,
        connectionProviderId: definition.connectionProviderId,
        hook: definition.hook,
        setup: definition.setup,
        evaluateConfig: definition.evaluateConfig,
        projectPayload: definition.projectPayload,
        outcome: definition.outcome,
        qualifiedId,
        ownerPluginId: pluginMetadata.pluginId,
        payloadJsonSchema,
        configJsonSchema,
        subjectProvision:
          definition.providesSubject ??
          subjectProvisionOfJsonSchema(payloadJsonSchema),
      };

      triggers.set(qualifiedId, registered);
    },

    getTriggers(): RegisteredTrigger[] {
      return [...triggers.values()];
    },

    getTrigger(qualifiedId: string): RegisteredTrigger | undefined {
      return triggers.get(qualifiedId);
    },

    getTriggersByCategory(): Map<string, RegisteredTrigger[]> {
      const byCategory = new Map<string, RegisteredTrigger[]>();
      for (const trigger of triggers.values()) {
        const category = trigger.category ?? "Uncategorized";
        const existing = byCategory.get(category) ?? [];
        existing.push(trigger);
        byCategory.set(category, existing);
      }
      return byCategory;
    },

    hasTrigger(qualifiedId: string): boolean {
      return triggers.has(qualifiedId);
    },
  };
}
