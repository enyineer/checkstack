import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { Versioned } from "@checkstack/backend-api";
import {
  defineAction,
  defineNumericStateTrigger,
  defineTrigger,
  numericStatePayloadFields,
} from "@checkstack/automation-backend-api";
import { defineHook } from "@checkstack/common";
import {
  AutomationDefinitionSchema,
  type Automation,
} from "@checkstack/automation-common";
import { createActionRegistry } from "./action-registry";
import { createTriggerRegistry } from "./trigger-registry";
import { collectReferenceIssues, schemaDeclares } from "./reference-validation";
import { collectDefinitionIssues } from "./validate-definition";
import { createRecordingAutomationStore, createTestWrites } from "./automation-writes.test-fakes";

const plugin = { pluginId: "demo", title: "Demo" };

const checkPayload = z.object({
  systemId: z.string(),
  status: z.string(),
  latencyMs: z.number().optional(),
  labels: z.array(z.object({ key: z.string() })),
  result: z.record(z.string(), z.unknown()).optional(),
  ...numericStatePayloadFields,
});
const checkCompleted = defineHook({
  plugin: { pluginId: "demo" },
  id: "check.completed",
  version: 1,
  description: "A check completed.",
  payload: checkPayload,
});

function registries() {
  const triggerRegistry = createTriggerRegistry();
  triggerRegistry.register(
    defineTrigger({
      id: "failed",
      label: "Failed",
      category: "Test",
      payloadSchema: checkPayload,
      hook: checkCompleted,
    }),
    plugin,
  );
  triggerRegistry.register(
    defineTrigger({
      id: "closed",
      label: "Closed",
      category: "Test",
      payloadSchema: z.object({ closedBy: z.string() }),
      setup: async () => async () => {},
    }),
    plugin,
  );
  triggerRegistry.register(
    defineTrigger({
      id: "webhook",
      label: "Webhook",
      category: "Test",
      payloadSchema: z.record(z.string(), z.unknown()),
      setup: async () => async () => {},
    }),
    plugin,
  );
  triggerRegistry.register(
    defineNumericStateTrigger({
      id: "numeric",
      label: "Numeric",
      category: "Test",
      hook: checkCompleted,
      payloadSchema: checkPayload,
      readField: ({ payload }) => payload.latencyMs ?? null,
      describeInvalidField: ({ field }) =>
        field === "latencyMs" ? undefined : `No field "${field}".`,
    }),
    plugin,
  );
  const actionRegistry = createActionRegistry();
  actionRegistry.register(
    defineAction({
      id: "send",
      label: "Send",
      category: "Test",
      config: new Versioned({
        version: 1,
        schema: z.object({
          text: z.string().max(1000).describe("Text"),
          script: z
            .string()
            .max(1000)
            .optional()
            .meta({ "x-editor-types": ["typescript"] })
            .describe("Script"),
        }),
      }),
      execute: async () => ({ success: true }),
    }),
    plugin,
  );
  return { triggerRegistry, actionRegistry };
}

function definition(overrides: Record<string, unknown>) {
  return AutomationDefinitionSchema.parse({
    name: "Test",
    triggers: [{ event: "demo.failed" }],
    actions: [],
    ...overrides,
  });
}

const send = (text: string) => ({ action: "demo.send", config: { text } });

function check(overrides: Record<string, unknown>) {
  return collectReferenceIssues({ definition: definition(overrides), ...registries() });
}

describe("collectReferenceIssues: names that never resolve", () => {
  for (const [text, expected] of [
    ["{{ var.summary }}", "Use variables.summary"],
    ["{{ vars.x }}", "Use variables.x"],
    ["{{ payload.status }}", "Use trigger.payload.status"],
    ["{{ trigger.status }}", "Use trigger.payload.status"],
    ["{{ trigger.title }}", "\"trigger.title\" does not exist"],
    ["{{ trigger.actor.email }}", "type, id, name"],
    ["{{ variables.nope }}", "No step sets the variable \"nope\""],
    ["{{ subject.name }}", "systems, system, environment"],
    ["{{ health.system.p95LatencyMs }}", "p95_latency_ms"],
    ["{{ health.check.status }}", "health.system"],
    ["{{ repeat.item }}", "only inside a repeat step"],
    ["{{ summary | upper }}", "\"summary\" does not exist"],
    ["{{ trigger.payload.status == 'x' ? foo : 'y' }}", "\"foo\" does not exist"],
    ["{{ trigger. }}", "cannot be read"],
  ] as const) {
    it(text, () => {
      const { errors, warnings } = check({ actions: [send(text)] });
      expect(warnings).toEqual([]);
      expect(errors).toHaveLength(1);
      expect(errors[0]?.message).toContain(expected);
      expect(errors[0]?.path).toEqual(["actions", 0, "config", "text"]);
    });
  }

  it("covers filters, partition keys, conditions, loops, waits and delays", () => {
    const { errors } = check({
      triggers: [
        {
          event: "demo.failed",
          filter: "payload.status == 'x'",
          window: { count: 2, minutes: 5, partitionBy: "payload.severity" },
        },
      ],
      conditions: [{ and: ["var.a", { not: "vars.b" }] }],
      actions: [
        { choose: [{ when: "vars.c", sequence: [send("x")] }], else: [send("{{ vars.d }}")] },
        { repeat: { for_each: "vars.e", sequence: [send("{{ repeat.key }}")] } },
        { wait_until: { condition: { numeric_state: { value: "vars.f", above: 1 } } } },
        { delay: { template: "{{ vars.g }}" } },
        { variables: { ok: "{{ vars.h }}" } },
      ],
    });
    expect(errors.map((issue) => issue.path.join("."))).toEqual([
      "triggers.0.filter",
      "triggers.0.window.partitionBy",
      "conditions.0.and.0",
      "conditions.0.and.1.not",
      "actions.0.choose.0.when",
      "actions.0.else.0.config.text",
      "actions.1.repeat.for_each",
      "actions.1.repeat.sequence.0.config.text",
      "actions.2.wait_until.condition.numeric_state.value",
      "actions.3.delay.template",
      "actions.4.variables.ok",
    ]);
  });
});

describe("collectReferenceIssues: payload fields", () => {
  it("warns about a field no trigger declares, and lists the declared ones", () => {
    const { errors, warnings } = check({ actions: [send("{{ trigger.payload.severity }}")] });
    expect(errors).toEqual([]);
    expect(warnings[0]?.message).toContain('"trigger.payload.severity"');
    expect(warnings[0]?.message).toContain("systemId, status");
  });

  it("accepts a field any of several triggers declares, or a waited-for event brings", () => {
    const text = "{{ trigger.payload.closedBy }}";
    expect(check({ actions: [send(text)] }).warnings).toHaveLength(1);
    expect(
      check({
        triggers: [{ event: "demo.failed" }, { event: "demo.closed" }],
        actions: [send(text)],
      }).warnings,
    ).toEqual([]);
    expect(
      check({ actions: [{ wait_for_trigger: { event: "demo.closed" } }, send(text)] }).warnings,
    ).toEqual([]);
  });

  it("checks a wait filter against the awaited event only", () => {
    const wait = (filter: string) =>
      check({ actions: [{ wait_for_trigger: { event: "demo.closed", filter } }] }).warnings;
    expect(wait("trigger.payload.closedBy == 'a'")).toEqual([]);
    expect(wait("trigger.payload.systemId == 'a'")).toHaveLength(1);
  });

  it("says nothing about an open payload or an unknown trigger", () => {
    for (const event of ["demo.webhook", "gone.plugin"]) {
      expect(
        check({
          triggers: [{ event }],
          actions: [send("{{ trigger.payload.anything.at.all }}")],
        }),
      ).toEqual({ errors: [], warnings: [] });
    }
  });
});

describe("collectReferenceIssues: what is fine", () => {
  it("accepts every documented root", () => {
    expect(
      check({
        actions: [
          { variables: { note: "{{ trigger.payload.status | upper }}" } },
          send(
            "{{ trigger.id }} {{ trigger.event }} {{ trigger.actor.name }} {{ variables.note }} " +
              "{{ subject.systems[0] }} {{ health.system.status }} {{ health.systems[trigger.payload.systemId].status }} " +
              "{{ now }} {{ trigger.payload.labels[0].key }} {{ trigger.payload.labels.length }} " +
              "{{ trigger.payload.result.http.statusCode }} {{ 'text' | default(trigger.payload.systemId) }}",
          ),
          { repeat: { count: 2, sequence: [send("{{ repeat.index }} {{ repeat.item }}")] } },
        ],
      }),
    ).toEqual({ errors: [], warnings: [] });
  });

  it("does not look into code fields: they are never rendered", () => {
    expect(
      check({
        actions: [
          { action: "demo.send", config: { text: "x", script: "`{{ anything.goes }}`" } },
        ],
      }),
    ).toEqual({ errors: [], warnings: [] });
  });
});

describe("schemaDeclares", () => {
  it("answers through unions and records", () => {
    const schema = z.toJSONSchema(
      z.object({
        either: z.union([z.object({ a: z.string() }), z.object({ b: z.string() })]),
        map: z.record(z.string(), z.object({ n: z.number() })),
      }),
    );
    const ask = (path: string) => schemaDeclares({ schema, segments: path.split(".") });
    expect(ask("either.b")).toBe("yes");
    expect(ask("either.c")).toBe("no");
    expect(ask("map.any.n")).toBe("yes");
    expect(ask("map.any.x")).toBe("no");
  });
});

describe("saving", () => {
  const broken = definition({ actions: [send("{{ var.summary }}")] });

  it("refuses a numeric trigger on a field that is never there", async () => {
    const numeric = (field: string) =>
      collectDefinitionIssues(
        definition({ triggers: [{ event: "demo.numeric", config: { field, above: 1 } }] }),
        registries(),
      );
    expect(await numeric("latencyMs")).toEqual([]);
    expect(await numeric("p95LatencyMs")).toEqual([
      { path: ["triggers", 0, "config", "field"], message: 'No field "p95LatencyMs".' },
    ]);
  });

  it("refuses a create that reads a name that does not exist", async () => {
    const store = createRecordingAutomationStore();
    const writes = createTestWrites({ automationStore: store, registries: registries() });
    await expect(
      writes.create({
        input: { name: "x", status: "enabled", definition: broken, runAs: null },
      }),
    ).rejects.toThrow(/Use variables\.summary/);
    expect(store.calls).toEqual([]);
  });

  it("returns warnings from a create that only looks wrong", async () => {
    const writes = createTestWrites({
      automationStore: createRecordingAutomationStore(),
      registries: registries(),
    });
    const { warnings } = await writes.create({
      input: {
        name: "x",
        status: "enabled",
        definition: definition({ actions: [send("{{ trigger.payload.severity }}")] }),
        runAs: null,
      },
    });
    expect(warnings).toHaveLength(1);
  });

  it("keeps an automation stored before the check editable, but not a new mistake", async () => {
    const store = createRecordingAutomationStore();
    const stored: Automation = {
      id: "old",
      name: "Old",
      status: "enabled",
      definition: broken,
      runAs: null,
      createdAt: new Date(0),
      updatedAt: new Date(0),
    };
    store.rows.set(stored.id, stored);
    const writes = createTestWrites({ automationStore: store, registries: registries() });
    // Another step is added in front: the old problem moves, it is not new.
    const moved = definition({ actions: [send("hi"), ...broken.actions] });
    expect((await writes.update({ input: { id: "old", definition: moved } }))?.automation.id).toBe(
      "old",
    );
    await expect(
      writes.update({
        input: {
          id: "old",
          definition: definition({ actions: [...broken.actions, send("{{ vars.other }}")] }),
        },
      }),
    ).rejects.toThrow(/variables\.other/);
  });
});
