/**
 * Repo guard: every permission an automation step or trigger asks for can be
 * granted. A rule no plugin registers is unknown to the role editor, so only an
 * administrator could ever run the step.
 */
import { describe, expect, test } from "bun:test";
import path from "node:path";
import { captureRegistrations } from "../core/scripts/src/doctor/capture-registrations.ts";

interface Rule {
  qualifiedId: string;
}

const rulesOf = (value: unknown): Rule[] =>
  Array.isArray(value)
    ? value.filter(
        (rule): rule is Rule =>
          typeof rule === "object" && rule !== null && typeof rule.qualifiedId === "string",
      )
    : [];

describe("permissions of automation steps and triggers", () => {
  test("are registered by a plugin", async () => {
    const { accessRules, calls, definitions } = await captureRegistrations({
      root: path.join(import.meta.dir, ".."),
    });
    const registered = new Set(accessRules);
    for (const { method, arg } of calls) {
      if (method !== "registerRouter" || typeof arg !== "object" || arg === null) continue;
      const { contract } = arg as { contract?: Record<string, unknown> };
      for (const procedure of Object.values(contract ?? {})) {
        const meta = (procedure as { "~orpc"?: { meta?: { access?: unknown } } })["~orpc"]?.meta;
        for (const rule of rulesOf(meta?.access)) registered.add(rule.qualifiedId);
      }
    }
    const asked = definitions.flatMap(({ pluginId, id, definition }) =>
      rulesOf((definition as { requiredAccessRules?: unknown }).requiredAccessRules).map(
        (rule) => ({ step: `${pluginId}.${id}`, rule: rule.qualifiedId }),
      ),
    );
    expect(asked.length).toBeGreaterThan(8);
    expect(asked.filter(({ rule }) => !registered.has(rule))).toEqual([]);
  }, 60_000);
});
