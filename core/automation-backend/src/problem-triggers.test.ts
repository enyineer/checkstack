import { describe, expect, it } from "bun:test";
import { toJsonSchema } from "@checkstack/common";
import { extractEntityRefsFromJsonSchema } from "@checkstack/automation-common";
import {
  PROBLEM_TRIGGER_EVENTS,
  ProblemTriggerPayloadSchema,
  problemHooks,
  type ProblemTriggerPayload,
} from "@checkstack/problems-common";
import { createProblemTriggers, problemTriggerPayloadSchema } from "./problem-triggers";
import { aiTriageCriticalProblem } from "./problem-templates";
import { validateTemplateContributions } from "./template-harness";
import { automationPrimitiveIds } from "@checkstack/automation-backend-api";

const payload: ProblemTriggerPayload = {
  event: "opened",
  problemId: "p-1",
  kindId: "healthcheck.check-failing",
  kindLabel: "Health check failing",
  title: "Login page failing",
  summary: null,
  severity: "critical",
  state: "open",
  systemId: "sys-1",
  environmentId: null,
  key: { configurationId: "cfg-1" },
  href: "/problems/p-1",
  openedAt: "2026-06-01T09:00:00.000Z",
  closedAt: null,
  flapCount: 0,
  occurrence: 1,
  note: "Login page failing",
};

describe("problem lifecycle triggers", () => {
  it("rides one problems hook per lifecycle event", () => {
    const triggers = createProblemTriggers();
    expect(triggers.map((t) => t.id)).toEqual([
      "problem_opened",
      "problem_recovered",
      "problem_flapping",
      "problem_resolved",
      "problem_escalated",
    ]);
    expect(triggers.map((t) => t.hook?.id)).toEqual(
      PROBLEM_TRIGGER_EVENTS.map((event) => problemHooks[event].id),
    );
    for (const trigger of triggers) {
      expect(trigger.category).toBe("Problems");
      expect(trigger.contextKey?.({ payload })).toBe("p-1");
    }
  });

  it("lists every problem trigger with the outcomes in the editor's picker", () => {
    for (const trigger of createProblemTriggers()) {
      expect(trigger.pickerGroup).toBe("outcomes");
    }
  });

  it("accepts exactly what the problems outbox emits", () => {
    expect(problemTriggerPayloadSchema.parse(payload)).toEqual(payload);
    expect(ProblemTriggerPayloadSchema.parse(payload)).toEqual(payload);
    expect(problemTriggerPayloadSchema.safeParse({ ...payload, event: "deescalated" }).success).toBe(false);
  });

  it("makes the run about the problem's system, and about none for platform problems", () => {
    const jsonSchema = toJsonSchema(problemTriggerPayloadSchema);
    expect(
      extractEntityRefsFromJsonSchema({ jsonSchema, data: payload, kind: "catalog.system" }),
    ).toEqual(["sys-1"]);
    expect(
      extractEntityRefsFromJsonSchema({
        jsonSchema,
        data: { ...payload, systemId: null },
        kind: "catalog.system",
      }),
    ).toEqual([]);
  });

  it("names the qualified trigger ids for other plugins' templates", () => {
    expect(automationPrimitiveIds.problemOpened).toBe("automation.problem_opened");
    expect(automationPrimitiveIds.problemResolved).toBe("automation.problem_resolved");
  });

  it("ships a template that validates against the built-in triggers and actions", async () => {
    const result = await validateTemplateContributions({
      templates: [{ pluginId: "automation", template: aiTriageCriticalProblem }],
      contributions: [],
    });
    expect(result.unavailable).toEqual([]);
    expect(result.valid.map((t) => t.name)).toEqual(["AI first look at a critical problem"]);
  });
});
