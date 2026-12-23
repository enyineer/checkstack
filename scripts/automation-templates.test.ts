import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  toAutomationTemplate,
  type AutomationTemplateInput,
} from "../core/automation-common/src/templates.ts";
import {
  captureRegistrations,
  listBackendPackages,
} from "../core/scripts/src/doctor/capture-registrations.ts";
import {
  validateTemplateContributions,
  type TemplateHarnessContribution,
} from "../core/automation-backend/src/template-harness.ts";
import { createHealthCheckActions } from "../core/healthcheck-backend/src/automations.ts";
import { createDefaultFilterRegistry } from "../core/template-engine/src/index.ts";
import { evaluateCondition } from "../core/automation-backend/src/dispatch/condition.ts";
import { renderValue } from "../core/automation-backend/src/dispatch/render.ts";
import { extendMaintenanceToDependentSystem } from "../core/maintenance-backend/src/automation-templates.ts";
import { recordLastIncidentOnSystems } from "../core/catalog-backend/src/automation-templates.ts";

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
    }),
  },
];

/**
 * Every automation template any plugin of this repository contributes must
 * pass the SAME validation the backend runs at boot, against the triggers and
 * actions of EVERY plugin (so a template referencing another plugin's ids is
 * covered too). A template withheld at boot never reaches an operator, so this
 * test turns "silently missing from the gallery" into a CI failure.
 *
 * Plugins are loaded against a recording environment (see
 * `capture-registrations.ts`); the recorded registration calls are sorted into
 * triggers, entity triggers, actions and templates by their shape.
 */

type Captured = Awaited<ReturnType<typeof captureRegistrations>>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

function isTemplate(arg: Record<string, unknown>): boolean {
  return (
    isRecord(arg.definition) &&
    Array.isArray(arg.definition.triggers) &&
    typeof arg.name === "string" &&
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
    typeof arg.dimension === "string" &&
    typeof arg.resolveSystems === "function" &&
    typeof arg.assertReadable === "function"
  );
}

/** Every id listed in any `target` (trigger or outcome condition), anywhere. */
function targetIdsIn(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap((item) => targetIdsIn(item));
  if (!isRecord(value)) return [];
  return Object.entries(value).flatMap(([key, child]) =>
    key === "target" && isRecord(child) ? selectionIds(child) : targetIdsIn(child),
  );
}

function selectionIds(selection: Record<string, unknown>): string[] {
  return Object.entries(selection).flatMap(([key, child]) => {
    if (key === "exclude" && isRecord(child)) return selectionIds(child);
    return Array.isArray(child) ? child.map(String) : [];
  });
}

function sortCalls(captured: Captured) {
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
      if (once(`target:${String(arg.dimension)}`)) {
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

describe("automation templates", () => {
  test("every contributed template validates against the live registries", async () => {
    const captured = await captureRegistrations({
      root: join(import.meta.dir, ".."),
      // Most plugins register their automation actions in afterPluginsReady.
      afterPluginsReady: true,
    });
    const { contributions, templates } = sortCalls(captured);

    // A plugin that keeps its templates in `src/automation-templates.ts` (the
    // convention) must show up here; otherwise its registration was not
    // reached (e.g. it sits behind code the recording harness cannot run) and
    // its templates would go unchecked. Register templates in `register()`.
    const root = join(import.meta.dir, "..");
    const contributors = new Set(templates.map((t) => t.pluginId));
    const missing = listBackendPackages({ root })
      .filter((dir) => existsSync(join(dir, "src", "automation-templates.ts")))
      .map((dir) => {
        const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as {
          name: string;
        };
        return pkg.name;
      })
      .filter((name) => ![...contributors].some((id) => name.endsWith(`/${id}-backend`)));
    expect(missing).toEqual([]);

    // Outcomes and target providers reach the harness too, so a template
    // using an outcome trigger / condition is validated, not "unavailable".
    expect(contributions.some((c) => c.outcomes.length > 0)).toBe(true);
    expect(contributions.flatMap((c) => c.targetProviders).length).toBeGreaterThan(0);

    const result = await validateTemplateContributions({ templates, contributions });
    const invalid = result.invalid.map(({ template, issues }) => ({
      id: template.id,
      issues: issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`),
    }));
    const unavailable = result.unavailable.map(({ template, missing }) => ({
      id: template.id,
      missing,
    }));
    expect({ invalid, unavailable }).toEqual({ invalid: [], unavailable: [] });

    const ids = result.valid.map((template) => template.id);
    expect(new Set(ids).size).toBe(ids.length);

    // A shipped target can only be a placeholder the operator replaces: a
    // real id would point at a system of the instance the template was
    // written on (and the editor would not ask the operator to pick one).
    const hardCodedTargetIds = result.valid.flatMap((template) =>
      targetIdsIn(template.definition)
        .filter((id) => !/^REPLACE_[A-Z0-9_]+$/.test(id))
        .map((id) => `${template.id}: ${id}`),
    );
    expect(hardCodedTargetIds).toEqual([]);
  }, 60_000);
});

/**
 * The filters and templates of the templates whose behaviour hinges on an
 * expression, evaluated by the engine's own evaluator (boot validation checks
 * ids and config schemas, not what an expression means). When each template
 * fires, end to end, is covered by `automation-template-scenarios.test.ts`.
 */
describe("template expressions", () => {
  const filters = createDefaultFilterRegistry();

  test("dependent maintenance: closes the dependent window only when the upstream ended early", () => {
    const guard = toAutomationTemplate({
      template: extendMaintenanceToDependentSystem,
      ownerPluginId: "test",
    }).definition.actions.find(
      (action) => action.id === "if_dependent_still_open",
    );
    const when = guard && "choose" in guard ? guard.choose[0]?.when : undefined;
    expect(typeof when).toBe("string");
    const withEnd = (endAt: string) =>
      evaluateCondition(
        when as string,
        { artifacts: { cover_dependent: { window: { endAt } } } },
        filters,
      );
    // Upstream ended early: the dependent window is still scheduled to run.
    expect(withEnd(new Date(Date.now() + 60 * 60_000).toISOString())).toBe(true);
    // Upstream ended on schedule: the dependent window ended with it.
    expect(withEnd(new Date(Date.now() - 60_000).toISOString())).toBe(false);
    // Nothing relies on swallowing a failure any more.
    expect(JSON.stringify(extendMaintenanceToDependentSystem.definition)).not.toContain(
      "continue_on_error",
    );
  });

  test("last incident: the metadata renders from the incident payload", () => {
    const [loop] = toAutomationTemplate({
      template: recordLastIncidentOnSystems,
      ownerPluginId: "test",
    })
      .definition.actions;
    const step =
      loop && "repeat" in loop ? loop.repeat.sequence[0] : undefined;
    const config = step && "config" in step ? step.config : undefined;
    const rendered = renderValue(
      config,
      {
        trigger: {
          payload: { incidentId: "inc-1", severity: "major", createdAt: "2026-01-01T00:00:00.000Z" },
        },
        repeat: { item: "sys-1" },
        now: "2026-01-02T00:00:00.000Z",
      },
      filters,
    );
    expect(rendered).toMatchObject({
      systemId: "sys-1",
      metadata: {
        last_incident_at: "2026-01-01T00:00:00.000Z",
        last_incident_id: "inc-1",
        last_incident_severity: "major",
      },
    });
  });
});
