/**
 * Guards over EVERY trigger, action, outcome and result type a plugin registers
 * with the automation editor:
 *
 * - a field that holds a system id declares it (`entityRef("catalog.system")`),
 *   so the run knows which system it is about;
 * - every setting has a name a person understands: the form and the "Add"
 *   dialog show the title, else the key as words ("Connection ID");
 * - no description speaks of ids, edges, strategies or payloads.
 */
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { z } from "zod";
import { definePluginMetadata } from "../core/common/src/index.ts";
import { testPluginMetadata } from "../core/common/src/plugin-metadata.ts";
import { toJsonSchema } from "../core/common/src/schema-utils.ts";
import { captureRegistrations } from "../core/scripts/src/doctor/capture-registrations.ts";
import { createActionRegistry } from "../core/automation-backend/src/action-registry.ts";
import { createTriggerRegistry } from "../core/automation-backend/src/trigger-registry.ts";
import type { DefinedTrigger } from "../core/automation-backend-api/src/action-types.ts";
import { registerBuiltinTriggers } from "../core/automation-backend/src/builtin-triggers.ts";
import { createProblemTriggers } from "../core/automation-backend/src/problem-triggers.ts";
import { problemArtifactSchema } from "../core/automation-backend/src/problems.ts";
import { logAction, notifyUserAction } from "../core/automation-backend/src/builtin-actions.ts";
import { toTriggerDefinition } from "../core/automation-backend-api/src/entity/entity-triggers.ts";
import { fieldLabel } from "../core/ui/src/components/DynamicForm/utils.ts";
import { isRecord, sortCalls } from "./automation-registrations.logic.ts";
import { isTriggerDefinition } from "./automation-config-enums.logic.ts";

const ROOT = join(import.meta.dir, "..");
const SYSTEM_REF = "catalog.system";

/** Fields that name a system the run is deliberately NOT about. */
const NOT_THE_SUBJECT = new Set([
  // The digest ranks systems; it is about none of them.
  "slo.slo.weekly.digest: topPerformers.systemId",
  "slo.slo.weekly.digest: worstPerformers.systemId",
  // Every system a change passed on to. The run is about the system it came from.
  "dependency.impact_propagated: affectedSystems.systemId",
]);

/** Words that belong to the code, not to a person who builds an automation. */
const CODE_WORDS = /\bids?\b|\bedges?\b|\bstrateg(y|ies)\b|\bpayloads?\b|\bartifacts?\b|\bentit(y|ies)\b|\{\{/i;

type Schema = Record<string, unknown>;

/** Every property of a JSON schema by its dotted path. */
function propertiesOf(node: unknown, path = ""): Array<{ path: string; key: string; schema: Schema }> {
  if (!isRecord(node)) return [];
  const own = isRecord(node.properties)
    ? Object.entries(node.properties).flatMap(([key, child]) => {
        const at = path ? `${path}.${key}` : key;
        return [{ path: at, key, schema: isRecord(child) ? child : {} }, ...propertiesOf(child, at)];
      })
    : [];
  const nested = [node.items, ...["anyOf", "oneOf", "allOf"].flatMap((key) => (Array.isArray(node[key]) ? node[key] : []))];
  return [...own, ...nested.flatMap((child) => propertiesOf(child, path))];
}

const declaresSystem = (schema: Schema) => JSON.stringify(schema).includes(`"x-entity":"${SYSTEM_REF}"`);

function undeclaredSystemFields(schema: unknown): string[] {
  return propertiesOf(schema)
    .filter(({ key, schema: field }) => /systemIds?$/i.test(key) && !declaresSystem(field))
    .map(({ path }) => path);
}

const captured = await captureRegistrations({ root: ROOT, afterPluginsReady: true });
const actionRegistry = createActionRegistry();
const triggerRegistry = createTriggerRegistry();
for (const { pluginId, definition } of captured.definitions) {
  const meta = definePluginMetadata(testPluginMetadata({ pluginId }));
  if (isTriggerDefinition(definition)) triggerRegistry.register(definition as unknown as DefinedTrigger, meta);
}
const platform = definePluginMetadata(testPluginMetadata({ pluginId: "automation" }));
const registerTrigger = (trigger: DefinedTrigger) => {
  if (!triggerRegistry.hasTrigger(`automation.${trigger.id}`)) triggerRegistry.register(trigger, platform);
};
registerBuiltinTriggers({
  problemGates: { gateOf: () => {} },
  pluginMetadata: platform,
  registerTrigger: (trigger) => registerTrigger(trigger),
});
for (const trigger of createProblemTriggers({ gates: { gateOf: () => {} } })) registerTrigger(trigger);
const { contributions } = sortCalls(captured);
// Entity triggers (Incident created, ...) are declared on their entity.
for (const { pluginId, entityTriggers, actions: own } of contributions) {
  const meta = definePluginMetadata(testPluginMetadata({ pluginId }));
  for (const action of own) actionRegistry.register(action, meta);
  for (const spec of entityTriggers) triggerRegistry.register(toTriggerDefinition(spec), meta);
}
for (const action of [logAction, notifyUserAction]) {
  if (!actionRegistry.getAction(`automation.${action.id}`)) actionRegistry.register(action, platform);
}
const actions = actionRegistry.getActions();
const triggers = triggerRegistry.getTriggers();
const outcomes = contributions.flatMap(({ pluginId, outcomes: own }) =>
  own.map((outcome) => ({ id: `${pluginId}.${outcome.id}`, outcome })),
);
const artifactTypes = captured.calls.flatMap(({ pluginId, arg }) => {
  if (!isRecord(arg) || typeof arg.id !== "string" || typeof arg.label !== "string") return [];
  if ("execute" in arg || "config" in arg || "payloadSchema" in arg || "kind" in arg) return [];
  const versioned = isRecord(arg.schema) ? arg.schema.schema : undefined;
  const schema = arg.schema instanceof z.ZodType ? arg.schema : versioned;
  return schema instanceof z.ZodType ? [{ id: `${pluginId}.${arg.id}`, schema }] : [];
});
artifactTypes.push({ id: "automation.problem", schema: problemArtifactSchema });

describe("automation registrations speak to the person who builds", () => {
  test("the harness sees the registries", () => {
    expect(actions.length).toBeGreaterThan(20);
    expect(triggers.length).toBeGreaterThan(10);
    expect(outcomes.length).toBeGreaterThan(5);
    expect(artifactTypes.length).toBeGreaterThan(3);
  });

  test("every system id a trigger or result carries is declared as a system", () => {
    expect([
      ...triggers.flatMap((trigger) =>
        undeclaredSystemFields(trigger.payloadJsonSchema).map((path) => `${trigger.qualifiedId}: ${path}`),
      ),
      ...artifactTypes.flatMap(({ id, schema }) =>
        undeclaredSystemFields(toJsonSchema(schema)).map((path) => `${id}: ${path}`),
      ),
    ].filter((field) => !NOT_THE_SUBJECT.has(field))).toEqual([]);
  });

  test("every setting has a name without the words of the code", () => {
    const untitled = (owner: string, schema: unknown) =>
      isRecord(schema) && isRecord(schema.properties)
        ? Object.entries(schema.properties).flatMap(([key, field]) => {
            if (!isRecord(field) || field["x-hidden"] === true) return [];
            const label = fieldLabel({ key, propSchema: field as { title?: string } });
            return CODE_WORDS.test(label) ? [`${owner}: ${key} reads "${label}"`] : [];
          })
        : [];
    expect([
      ...actions.flatMap((action) => untitled(action.qualifiedId, action.configJsonSchema)),
      ...triggers.flatMap((trigger) => untitled(trigger.qualifiedId, trigger.configJsonSchema)),
      ...outcomes.flatMap(({ id, outcome }) =>
        outcome.params ? untitled(id, toJsonSchema(outcome.params.schema)) : [],
      ),
    ]).toEqual([]);
  });

  test("no description uses the words of the code", () => {
    const wrong = (id: string, description: unknown) =>
      typeof description === "string" && CODE_WORDS.test(description) ? [`${id}: ${description}`] : [];
    expect([
      ...actions.flatMap((action) => wrong(action.qualifiedId, action.description)),
      ...triggers.flatMap((trigger) => wrong(trigger.qualifiedId, trigger.description)),
      ...outcomes.flatMap(({ id, outcome }) => wrong(id, outcome.description)),
    ]).toEqual([]);
  });
});
