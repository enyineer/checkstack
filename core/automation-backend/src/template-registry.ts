import type { PluginMetadata } from "@checkstack/common";
import { createOwnedRegistry } from "@checkstack/backend-api";
import {
  AutomationTemplateSchema,
  type AutomationTemplate,
  type AutomationTemplateInput,
} from "@checkstack/automation-common";

/**
 * In-memory registry of curated example-automation templates contributed by
 * core + plugins through `automationTemplateExtensionPoint`.
 *
 * Two views:
 *   - `list()` returns every registered template (raw, pre-validation) — used
 *     by tests and the startup validator.
 *   - `listValidated()` returns only the templates that pass validation against
 *     the live registries at that moment. Several plugins register their actions
 *     only after automation has started, so a result kept from the start would
 *     miss their templates. The RPC handler serves this view, so an operator
 *     never sees a template that references an uninstalled or drifted capability.
 *
 * Like the action/trigger registries this is derived, deterministic code
 * rebuilt identically on every pod — no shared-state concern.
 */
export interface AutomationTemplateRegistry {
  register(template: AutomationTemplateInput, pluginMetadata: PluginMetadata): void;
  list(): AutomationTemplate[];
  setValidator(validate: TemplateValidator): void;
  listValidated(): Promise<AutomationTemplate[]>;
}

/** The valid ones of `templates`, against the live registries. */
export type TemplateValidator = (args: {
  templates: AutomationTemplate[];
}) => Promise<AutomationTemplate[]>;

export function createAutomationTemplateRegistry(): AutomationTemplateRegistry {
  // Ids are `<pluginId>.<localId>` ("verify" over the id qualified here). A duplicate throws naming both
  // plugins; uninstall removes the plugin's templates.
  let validate: TemplateValidator | undefined;
  const templates = createOwnedRegistry<AutomationTemplate>({
    name: "automation.template",
    // The normalized template already carries the id this registry qualified
    // from the contributor's local id, so "verify" re-checks it, never spoofable.
    idMode: "verify",
  });

  return {
    register(template, pluginMetadata) {
      const qualifiedId = `${pluginMetadata.pluginId}.${template.id}`;
      // Parse through the schema to normalize the input (apply `enabled` /
      // `continue_on_error` / `conditions` / `mode` defaults) into a fully
      // shaped AutomationTemplate, and to reject a structurally bad template
      // at registration time rather than at serve time.
      const normalized = AutomationTemplateSchema.parse({
        ...template,
        id: qualifiedId,
        ownerPluginId: pluginMetadata.pluginId,
      });
      templates.register({ owner: pluginMetadata, definition: normalized });
    },

    list() {
      return templates.list();
    },

    setValidator(next) {
      validate = next;
    },

    listValidated() {
      return validate?.({ templates: templates.list() }) ?? Promise.resolve([]);
    },
  };
}
