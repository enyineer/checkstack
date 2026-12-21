import { testPluginMetadata } from "../core/common/src/plugin-metadata.ts";
/**
 * Guard (AI parity of automation configs): for EVERY automation action and
 * trigger a plugin registers, an enum config field is validated by the same
 * dry run the editor and `automation.propose` / `validateDefinition` use. A
 * value outside the enum is rejected with an issue whose path points at the
 * field (`actions.0.config.<key>` / `triggers.0.config.<key>`), so an agent
 * can fix it. The labelled enums (`field.enum(values, { labels })`) also carry
 * their labels in the JSON Schema the registry serves to the editor and agents.
 */
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { definePluginMetadata } from "../core/common/src/index.ts";
import { captureRegistrations } from "../core/scripts/src/doctor/capture-registrations.ts";
import { createActionRegistry } from "../core/automation-backend/src/action-registry.ts";
import { createTriggerRegistry } from "../core/automation-backend/src/trigger-registry.ts";
import { collectDefinitionIssues } from "../core/automation-backend/src/validate-definition.ts";
import type {
  DefinedAction,
  DefinedTrigger,
} from "../core/automation-backend-api/src/action-types.ts";
import {
  enumFieldsOf,
  isActionDefinition,
  isTriggerDefinition,
} from "./automation-config-enums.logic.ts";

const INVALID = "not-a-valid-enum-value";

/** Fields that must ship human labels for their enum values (owner#field). */
const LABELLED: Record<string, string[]> = {
  "incident.create": ["severity"],
  "incident.add_update": ["statusChange"],
  "incident.update_status": ["status"],
  "integration-jira.issue_created": ["labelMatch"],
  "integration-jira.issue_deleted": ["labelMatch"],
  "integration-jira.issue_lifecycle": ["labelMatch"],
  "integration-jira.issue_matched": ["labelMatch"],
  "integration-jira.issue_status_changed": ["labelMatch", "toStatusCategory"],
  "integration-jira.issue_unmatched": ["labelMatch"],
  "integration-jira.issue_updated": ["labelMatch", "changedField"],
  "integration-jira.search_issues": ["statusCategory"],
  "integration-webhook.send": ["authType", "contentType", "method"],
};

async function buildRegistries() {
  const captured = await captureRegistrations({ root: join(import.meta.dir, ".."), afterPluginsReady: true });
  const actionRegistry = createActionRegistry();
  const triggerRegistry = createTriggerRegistry();
  for (const { pluginId, definition } of captured.definitions) {
    const meta = definePluginMetadata(testPluginMetadata({ pluginId }));
    if (isActionDefinition(definition)) {
      actionRegistry.register(definition as unknown as DefinedAction, meta);
    } else if (isTriggerDefinition(definition)) {
      triggerRegistry.register(definition as unknown as DefinedTrigger, meta);
    }
  }
  return { actionRegistry, triggerRegistry };
}

describe("automation config enums are validated for agents", async () => {
  const { actionRegistry, triggerRegistry } = await buildRegistries();
  const actions = actionRegistry.getActions();
  const triggers = triggerRegistry.getTriggers();
  const anyTrigger = triggers[0]?.qualifiedId ?? "";

  test("the harness sees the registries", () => {
    expect(actions.length).toBeGreaterThan(20);
    expect(triggers.length).toBeGreaterThan(10);
  });

  test("an out-of-enum action config value is rejected at its path", async () => {
    const missing: string[] = [];
    for (const action of actions) {
      for (const key of enumFieldsOf({ jsonSchema: action.configJsonSchema })) {
        const issues = await collectDefinitionIssues(
          {
            name: "guard",
            triggers: [{ event: anyTrigger }],
            actions: [{ action: action.qualifiedId, config: { [key]: INVALID } }],
          },
          { actionRegistry, triggerRegistry },
        );
        const hit = issues.some((issue) => issue.path.join(".") === `actions.0.config.${key}`);
        if (!hit) missing.push(`${action.qualifiedId}#${key}`);
      }
    }
    expect(missing).toEqual([]);
  });

  test("an out-of-enum trigger config value is rejected at its path", async () => {
    const missing: string[] = [];
    for (const trigger of triggers) {
      for (const key of enumFieldsOf({ jsonSchema: trigger.configJsonSchema })) {
        const issues = await collectDefinitionIssues(
          {
            name: "guard",
            triggers: [{ event: trigger.qualifiedId, config: { [key]: INVALID } }],
            actions: [],
          },
          { actionRegistry, triggerRegistry },
        );
        const hit = issues.some((issue) => issue.path.join(".") === `triggers.0.config.${key}`);
        if (!hit) missing.push(`${trigger.qualifiedId}#${key}`);
      }
    }
    expect(missing).toEqual([]);
  });

  test("labelled enums serve their labels in the config JSON Schema", () => {
    const unlabelled: string[] = [];
    for (const [owner, keys] of Object.entries(LABELLED)) {
      const registered = actionRegistry.getAction(owner) ?? triggerRegistry.getTrigger(owner);
      expect(registered).toBeDefined();
      const properties = (registered?.configJsonSchema as { properties?: Record<string, Record<string, unknown>> })
        ?.properties;
      for (const key of keys) {
        const labels = properties?.[key]?.["x-enum-labels"] as Record<string, { label?: string }> | undefined;
        const values = (properties?.[key]?.enum ?? []) as string[];
        const complete = values.length > 0 && values.every((value) => (labels?.[value]?.label ?? "").length > 0);
        if (!complete) unlabelled.push(`${owner}#${key}`);
      }
    }
    expect(unlabelled).toEqual([]);
  });
});
