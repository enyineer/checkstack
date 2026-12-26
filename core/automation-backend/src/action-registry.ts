import type { PluginMetadata } from "@checkstack/common";
import {
  createOwnedRegistry,
  enforceConfigBounds,
} from "@checkstack/backend-api";
import { toJsonSchema, validateSecretIds } from "@checkstack/common";
import type {
  DefinedAction,
  RegisteredAction,
} from "@checkstack/automation-backend-api";

/**
 * Registry for automation actions. Plugins register actions through
 * `automationActionExtensionPoint`. The dispatch engine resolves actions
 * by their fully qualified id when running provider-action steps.
 */
export interface ActionRegistry {
  /** Register an action built with `defineAction` (the erased, checked form). */
  register(definition: DefinedAction, pluginMetadata: PluginMetadata): void;

  getActions(): RegisteredAction[];
  getAction(qualifiedId: string): RegisteredAction | undefined;
  getActionsByCategory(): Map<string, RegisteredAction[]>;
  hasAction(qualifiedId: string): boolean;
}

export function createActionRegistry(): ActionRegistry {
  // Ids are `<pluginId>.<localId>` ("prefix"): the contributor passes its local
  // id. A duplicate throws naming both plugins; uninstall removes the entries.
  const actions = createOwnedRegistry<RegisteredAction>({
    name: "automation.action",
    idMode: "prefix",
  });

  return {
    register(definition: DefinedAction, pluginMetadata: PluginMetadata): void {
      const qualifiedId = `${pluginMetadata.pluginId}.${definition.id}`;
      enforceConfigBounds({
        label: `automation-action:${qualifiedId}`,
        schema: definition.config.schema,
      });
      // Action-config secrets ride the extraction channel (see
      // `action-config-secrets.ts`): every `secret()` leaf needs a stable,
      // unique id, so a misplaced secret field fails boot, not a run.
      validateSecretIds({
        label: `automation-action:${qualifiedId}`,
        schema: definition.config.schema,
      });
      const configJsonSchema = toJsonSchema(definition.config.schema);

      const registered: RegisteredAction = {
        ...definition,
        requiredAccessRules: definition.requiredAccessRules?.map(
          (rule) => rule.qualifiedId,
        ),
        qualifiedId,
        ownerPluginId: pluginMetadata.pluginId,
        configJsonSchema,
        // Qualify the produced artifact type id with the owning plugin,
        // exactly as the artifact-type registry qualifies its own ids, so
        // the two always agree (a hand-written full id would drift). The
        // local `consumes` ids stay as declared and are qualified against
        // this same plugin when resolved at run time.
        produces: definition.produces
          ? `${pluginMetadata.pluginId}.${definition.produces.id}`
          : undefined,
        alsoProduces: definition.alsoProduces?.map(
          (type) => `${pluginMetadata.pluginId}.${type.id}`,
        ),
        consumes: definition.consumes?.map((type) => type.id),
      };

      actions.register({ owner: pluginMetadata, definition: registered });
    },

    getActions(): RegisteredAction[] {
      return actions.list();
    },

    getAction(qualifiedId: string): RegisteredAction | undefined {
      return actions.get(qualifiedId);
    },

    getActionsByCategory(): Map<string, RegisteredAction[]> {
      const byCategory = new Map<string, RegisteredAction[]>();
      for (const action of actions.list()) {
        const category = action.category;
        const existing = byCategory.get(category) ?? [];
        existing.push(action);
        byCategory.set(category, existing);
      }
      return byCategory;
    },

    hasAction(qualifiedId: string): boolean {
      return actions.has(qualifiedId);
    },
  };
}
