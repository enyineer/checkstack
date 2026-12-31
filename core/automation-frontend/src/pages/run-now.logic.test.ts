import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { entityRef, entityRefArray, type Trigger } from "@checkstack/automation-common";
import {
  initialRunNowPayload,
  parseRunNowPayload,
  runNowFields,
  samplePayloadFromSchema,
  setAt,
  triggerOptions,
} from "./run-now.logic";

const schema = {
  type: "object",
  properties: {
    issueKey: { type: "string" },
    lifecycle: { type: "string", enum: ["opened", "updated", "closed"] },
    count: { type: "integer" },
    labels: { type: "array", items: { type: "string" } },
    previous: { anyOf: [{ type: "object", properties: { status: { type: "string" } }, required: ["status"] }, { type: "null" }] },
    optional: { type: "string" },
  },
  required: ["issueKey", "lifecycle", "count", "labels", "previous"],
};

/** The shape every outcome trigger serves. */
const outcomeSchema = z.toJSONSchema(
  z
    .object({
      outcome: z.object({ id: z.string(), params: z.unknown() }),
      target: z.object({ matchedBy: z.array(z.string()) }),
      anchor: z
        .object({
          systemIds: entityRefArray("catalog.system"),
          environmentId: entityRef("catalog.environment").optional(),
        })
        .optional(),
    })
    .loose(),
);

const trigger = (over: Partial<Trigger> = {}): Trigger => ({ id: "jira", event: "x.y", ...over });

describe("the example event", () => {
  it("fills required fields with a value of their type", () => {
    expect(samplePayloadFromSchema(schema)).toEqual({
      issueKey: "",
      lifecycle: "opened",
      count: 0,
      labels: [],
      previous: { status: "" },
    });
  });

  it("is empty for a schema that is no object", () => {
    expect(samplePayloadFromSchema({ type: "string" })).toEqual({});
    expect(samplePayloadFromSchema(undefined)).toEqual({});
  });

  it("has every field that names a system, even an optional or nested one", () => {
    expect(samplePayloadFromSchema(outcomeSchema)).toMatchObject({
      anchor: { systemIds: [], environmentId: "" },
    });
    expect(
      samplePayloadFromSchema(
        z.toJSONSchema(z.object({ systemId: entityRef("catalog.system").optional() })),
      ),
    ).toEqual({ systemId: "" });
  });
});

describe("what the form starts from", () => {
  it("is the event of the trigger's latest run", () => {
    expect(
      initialRunNowPayload({
        trigger: trigger(),
        recentRuns: [
          { triggerId: "other", triggerPayload: { a: 1 } },
          { triggerId: "jira", triggerPayload: { issueKey: "OPS-1" } },
          { triggerId: "jira", triggerPayload: { issueKey: "OPS-0" } },
        ],
        payloadSchema: schema,
        isOutcome: false,
      }),
    ).toEqual({ payload: { issueKey: "OPS-1" }, source: "last-run" });
  });

  it("fills in the parts of an outcome and the one system it names", () => {
    const { payload, source } = initialRunNowPayload({
      trigger: trigger({ target: { systems: ["s1"] }, config: { severity: "critical" } }),
      recentRuns: [],
      payloadSchema: outcomeSchema,
      isOutcome: true,
    });
    expect(source).toBe("schema");
    expect(payload).toMatchObject({
      outcome: { id: "x.y", params: { severity: "critical" } },
      target: { matchedBy: ["systems"] },
      anchor: { systemIds: ["s1"] },
    });
  });
});

describe("the form", () => {
  it("asks for the system first and never for the parts of an outcome", () => {
    const [system, ...others] = runNowFields(outcomeSchema);
    expect(system).toMatchObject({
      kind: "system",
      many: true,
      path: ["anchor", "systemIds"],
      label: "Which system is this about?",
    });
    expect(others).toEqual([]);
  });

  it("asks for each plain value in words", () => {
    expect(runNowFields(schema).map(({ kind, label, required }) => [kind, label, required])).toEqual([
      ["text", "Issue key", true],
      ["choice", "Lifecycle", true],
      ["number", "Count", true],
      ["text", "Optional", false],
    ]);
  });

  it("changes one value and keeps the rest", () => {
    const payload = { a: 1, anchor: { systemIds: [], environmentId: "e" } };
    expect(setAt({ payload, path: ["anchor", "systemIds"], value: ["s"] })).toEqual({
      a: 1,
      anchor: { systemIds: ["s"], environmentId: "e" },
    });
    expect(setAt({ payload, path: ["a"], value: undefined })).toEqual({ anchor: payload.anchor });
    expect(payload.anchor.systemIds).toEqual([]);
  });
});

describe("the list of triggers", () => {
  it("tells two of a kind apart by what they are about, never by an id", () => {
    const labels = triggerOptions({
      triggers: [
        trigger({ id: "trigger_1", target: { systems: ["s1"] } }),
        trigger({ id: "trigger_2", target: { systems: ["s2"] } }),
        trigger({ id: "trigger_3" }),
        trigger({ id: "trigger_4" }),
      ],
      nameOf: () => "Incident opened",
      detailOf: (t) => (t.target ? { s1: "checkout-api", s2: "billing" }[t.target.systems![0]!] : undefined),
    }).map((option) => option.label);
    expect(labels).toEqual([
      "Incident opened, checkout-api",
      "Incident opened, billing",
      "Incident opened (1 of 2)",
      "Incident opened (2 of 2)",
    ]);
    for (const label of labels) expect(label).not.toMatch(/id:|trigger_/);
  });
});

describe("an event written by hand", () => {
  it("may be an object or empty", () => {
    expect(parseRunNowPayload('{"a":1}')).toEqual({ ok: true, payload: { a: 1 } });
    expect(parseRunNowPayload("  ")).toEqual({ ok: true, payload: {} });
  });
  it("may not be anything else", () => {
    expect(parseRunNowPayload("{").ok).toBe(false);
    expect(parseRunNowPayload("[1]")).toEqual({
      ok: false,
      error: "This must be a JSON object, in curly brackets.",
    });
  });
});

describe("triggers without an id", () => {
  it("go by the id they run under, so the chosen one is started", () => {
    const triggers: Trigger[] = [{ event: "incident.created" }, { event: "healthcheck.system_degraded" }];
    const options = triggerOptions({ triggers, nameOf: (event) => event, detailOf: () => undefined });
    expect(options.map((option) => option.value)).toEqual([
      "incident_created",
      "healthcheck_system_degraded",
    ]);
  });
});
