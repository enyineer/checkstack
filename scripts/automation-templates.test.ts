import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { toAutomationTemplate } from "../core/automation-common/src/templates.ts";
import {
  captureRegistrations,
  listBackendPackages,
} from "../core/scripts/src/doctor/capture-registrations.ts";
import { validateTemplateContributions } from "../core/automation-backend/src/template-harness.ts";
import { createDefaultFilterRegistry } from "../core/template-engine/src/index.ts";
import { evaluateCondition } from "../core/automation-backend/src/dispatch/condition.ts";
import { renderValue } from "../core/automation-backend/src/dispatch/render.ts";
import { extendMaintenanceToDependentSystem } from "../core/maintenance-backend/src/automation-templates.ts";
import { recordLastIncidentOnSystems } from "../core/catalog-backend/src/automation-templates.ts";
import { isRecord, sortCalls } from "./automation-registrations.logic.ts";

/**
 * Every automation template any plugin of this repository contributes must
 * pass the SAME validation the backend runs at boot, against the triggers and
 * actions of EVERY plugin (so a template referencing another plugin's ids is
 * covered too). A template withheld at boot never reaches an operator, so this
 * test turns "silently missing from the gallery" into a CI failure.
 *
 * Plugins are loaded against a recording environment (see
 * `capture-registrations.ts`); `automation-registrations.logic.ts` sorts the
 * recorded registration calls into triggers, actions and templates.
 */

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
