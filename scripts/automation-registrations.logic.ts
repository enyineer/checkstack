/**
 * Sorts what every plugin of this repository registers into the triggers,
 * actions, outcomes and target providers the automation validator needs. Shared
 * by the guards that validate automation definitions against the REAL
 * registries: the shipped templates (`automation-templates.test.ts`) and the
 * YAML examples of the docs (`docs-yaml.test.ts`).
 */
import type { AutomationTemplateInput } from "../core/automation-common/src/templates.ts";
import type { captureRegistrations } from "../core/scripts/src/doctor/capture-registrations.ts";
import type { TemplateHarnessContribution } from "../core/automation-backend/src/template-harness.ts";
import { createHealthCheckActions } from "../core/healthcheck-backend/src/automations.ts";

/**
 * Actions the recording harness cannot reach: their plugin registers them in
 * `afterPluginsReady` after code that needs real data (the health-check plugin
 * reconciles its jobs from the database first). They are added from their
 * factory instead; validation only reads the definitions, nothing executes.
 * A template using an action missing here and from the capture fails below as
 * "unavailable", so a gap never passes silently.
 */
const unreachableActions = (): TemplateHarnessContribution[] => [
  {
    pluginId: "healthcheck",
    actions: createHealthCheckActions({
      service: {} as never,
      queueManager: {} as never,
      catalogClient: {} as never,
      emitHook: async () => {},
      afterAssignmentToggle: async () => {},
    }),
  },
];

export type Captured = Awaited<ReturnType<typeof captureRegistrations>>;

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

function isTemplate(arg: Record<string, unknown>): boolean {
  return (
    isRecord(arg.definition) &&
    Array.isArray(arg.definition.triggers) &&
    typeof arg.label === "string" &&
    typeof arg.category === "string"
  );
}

function isTrigger(arg: Record<string, unknown>): boolean {
  return (
    typeof arg.label === "string" &&
    arg.payloadSchema !== undefined &&
    (arg.hook !== undefined || typeof arg.setup === "function")
  );
}

function isAction(arg: Record<string, unknown>): boolean {
  return (
    typeof arg.label === "string" &&
    typeof arg.execute === "function" &&
    isRecord(arg.config) &&
    // Health-check collectors share the `execute` + `config` shape.
    !("supportedPlugins" in arg) &&
    !("result" in arg) &&
    // AI tools carry an `effect`.
    !("effect" in arg)
  );
}

/** An outcome spec (`automationOutcomeExtensionPoint.register`). */
function isOutcome(arg: Record<string, unknown>): boolean {
  return (
    (arg.shape === "state" || arg.shape === "event") &&
    typeof arg.entityKind === "string" &&
    Array.isArray(arg.targetDimensions) &&
    typeof arg.anchor === "function"
  );
}

/** A target-dimension provider (`automationTargetProviderExtensionPoint`). */
function isTargetProvider(arg: Record<string, unknown>): boolean {
  return (
    typeof arg.id === "string" &&
    typeof arg.resolveSystems === "function" &&
    typeof arg.assertReadable === "function"
  );
}

export function sortCalls(captured: Captured) {
  const contributions = new Map<string, Required<TemplateHarnessContribution>>();
  const templates: Array<{ pluginId: string; template: AutomationTemplateInput }> = [];
  const seen = new Set<string>();
  const contributionOf = (pluginId: string) => {
    const existing = contributions.get(pluginId);
    if (existing) return existing;
    const created = {
      pluginId,
      triggers: [],
      entityTriggers: [],
      actions: [],
      outcomes: [],
      targetProviders: [],
    };
    contributions.set(pluginId, created);
    return created;
  };
  const once = (key: string) => {
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  };

  for (const { pluginId, actions = [] } of unreachableActions()) {
    for (const action of actions) {
      if (once(`action:${pluginId}.${action.id}`)) {
        (contributionOf(pluginId).actions as unknown[]).push(action);
      }
    }
  }

  for (const { pluginId, method, arg } of captured.calls) {
    if (!isRecord(arg)) continue;
    if (method === "defineEntity") {
      const declared = Array.isArray(arg.triggers) ? arg.triggers : [];
      for (const spec of declared) {
        if (isRecord(spec) && once(`trigger:${pluginId}.${String(spec.id)}`)) {
          (contributionOf(pluginId).entityTriggers as unknown[]).push(spec);
        }
      }
      continue;
    }
    if (isOutcome(arg)) {
      if (once(`outcome:${pluginId}.${String(arg.id)}`)) {
        (contributionOf(pluginId).outcomes as unknown[]).push(arg);
      }
      continue;
    }
    if (isTargetProvider(arg)) {
      if (once(`target:${String(arg.id)}`)) {
        (contributionOf(pluginId).targetProviders as unknown[]).push(arg);
      }
      continue;
    }
    if (isTemplate(arg)) {
      if (once(`template:${pluginId}.${String(arg.id)}`)) {
        templates.push({ pluginId, template: arg as AutomationTemplateInput });
      }
    } else if (isTrigger(arg)) {
      if (once(`trigger:${pluginId}.${String(arg.id)}`)) {
        (contributionOf(pluginId).triggers as unknown[]).push(arg);
      }
    } else if (isAction(arg) && once(`action:${pluginId}.${String(arg.id)}`)) {
      (contributionOf(pluginId).actions as unknown[]).push(arg);
    }
  }
  return { contributions: [...contributions.values()], templates };
}
