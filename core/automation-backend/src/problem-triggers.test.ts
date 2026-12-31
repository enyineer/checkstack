import { describe, expect, it } from "bun:test";
import { defineResource, testPluginMetadata, toJsonSchema, Versioned } from "@checkstack/common";
import { z } from "zod";
import { extractEntityRefsFromJsonSchema } from "@checkstack/automation-common";
import {
  defineProblemKind,
  eraseProblemKind,
  PROBLEM_TRIGGER_EVENTS,
  ProblemTriggerPayloadSchema,
  problemHooks,
  type ProblemTriggerPayload,
} from "@checkstack/problems-common";
import { createProblemTriggers, problemTriggerPayloadSchema } from "./problem-triggers";
import { aiTriageCriticalProblem } from "./problem-templates";
import { validateTemplateContributions } from "./template-harness";
import { automationPrimitiveIds } from "@checkstack/automation-backend-api";
import { fakeRunAsAccess } from "@checkstack/automation-backend-api/testing";
import { fixtureAnomalyKind, fixtureSatelliteKind } from "@checkstack/problems-common/testing";
import { eventReadProblems } from "./dispatch/run-as";
import { createTriggerRegistry } from "./trigger-registry";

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
    const triggers = createProblemTriggers({ gates: { gateOf: () => undefined } });
    expect(triggers.map((t) => t.id)).toEqual([
      "problem_opened",
      "problem_recovered",
      "problem_flapping",
      "problem_resolved",
      "problem_escalated",
      "problem_unmuted",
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
    for (const trigger of createProblemTriggers({ gates: { gateOf: () => undefined } })) {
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

describe("who receives a problem event", () => {
  // A kind about an object of its own on a system, like a missed SLO.
  const objective = defineResource({
    plugin: { pluginId: "goals" },
    id: "goal",
    label: "Goal",
    labelPlural: "Goals",
    levels: {
      read: { description: "Read goals" },
      manage: { description: "Manage goals" },
    },
  });
  const objectiveKind = defineProblemKind({
    plugin: { pluginId: "goals" },
    id: "missed",
    label: "Goal missed",
    description: "A goal was missed.",
    icon: "Target",
    key: new Versioned({ version: 1, schema: z.object({ goalId: z.string() }) }),
    evidence: new Versioned({ version: 1, schema: z.object({}) }),
    gate: { by: "resource", resourceType: objective.type, rule: objective.rules.read },
    gateId: (key) => key.goalId,
    recovery: { defaultMs: 0 },
  });
  const kinds = [
    eraseProblemKind(fixtureSatelliteKind),
    eraseProblemKind(fixtureAnomalyKind),
    eraseProblemKind(objectiveKind),
  ];
  const registry = createTriggerRegistry();
  const triggers = createProblemTriggers({
    gates: {
      gateOf: ({ kindId, key }) => {
        const kind = kinds.find(({ id }) => id === kindId);
        return kind && { gate: kind.gate, gateId: kind.describeKey(key).gateId };
      },
    },
  });
  for (const trigger of triggers) {
    registry.register(trigger, testPluginMetadata({ pluginId: "automation" }));
  }
  const receives = async (
    event: Partial<ProblemTriggerPayload>,
    account: Parameters<typeof fakeRunAsAccess>[0],
  ) => {
    const verdicts = await Promise.all(
      triggers.map((trigger) =>
        eventReadProblems({
          deps: {},
          trigger: registry.getTrigger(`automation.${trigger.id}`),
          payload: { ...payload, ...event },
          entity: undefined,
          runAsAccess: fakeRunAsAccess(account),
        }),
      ),
    );
    const allowed = new Set(verdicts.map((problems) => problems.length === 0));
    // Every lifecycle event gives the same answer.
    expect(allowed.size).toBe(1);
    return allowed.has(true);
  };

  const satellite = {
    systemId: null,
    kindId: fixtureSatelliteKind.id,
    key: { satelliteId: "sat-1" },
  };
  it("asks for the kind's rule when the problem has no system", async () => {
    expect(await receives(satellite, { accessRules: [] })).toBe(false);
    expect(await receives(satellite, { accessRules: ["catalog.system.read"] })).toBe(false);
    expect(
      await receives(satellite, { accessRules: ["fakesatellite.satellite.read"] }),
    ).toBe(true);
  });

  it("does not take a role for a kind that only a rule opens", async () => {
    expect(
      await receives(satellite, {
        accessRules: [],
        roles: { "fakesatellite.satellite:sat-1": "manage" },
      }),
    ).toBe(false);
  });

  const missed = { kindId: objectiveKind.id, key: { goalId: "goal-1" } };
  it("asks for the object the problem is about, not only its system", async () => {
    const onSystem = ["catalog.system.read"];
    expect(await receives(missed, { accessRules: onSystem })).toBe(false);
    const all = [...onSystem, "goals.goal.read"];
    expect(await receives(missed, { accessRules: all })).toBe(true);
    const privateObjects = ["goals.goal:goal-1"];
    expect(await receives(missed, { accessRules: all, privateObjects })).toBe(false);
    expect(
      await receives(missed, {
        accessRules: onSystem,
        privateObjects,
        roles: { "goals.goal:goal-1": "read" },
      }),
    ).toBe(true);
    expect(await receives(missed, { accessRules: ["goals.goal.read"] })).toBe(false);
  });

  it("asks for every part of a combined gate", async () => {
    const anomaly = {
      systemId: null,
      kindId: fixtureAnomalyKind.id,
      key: { systemId: "sys-1", environmentId: null, series: "latency" },
    };
    const system = "fakecatalog.system.read";
    const feed = "fakeanomaly.anomaly_feed.read";
    expect(await receives(anomaly, { accessRules: [system] })).toBe(false);
    expect(await receives(anomaly, { accessRules: [feed] })).toBe(false);
    expect(await receives(anomaly, { accessRules: [system, feed] })).toBe(true);
  });

  it("leaves a problem of an unknown kind to administrators", async () => {
    const unknown = { kindId: "gone.kind", systemId: null };
    expect(await receives(unknown, { accessRules: ["catalog.system.read"] })).toBe(false);
    expect(await receives(unknown, { accessRules: ["*"] })).toBe(true);
  });
});
