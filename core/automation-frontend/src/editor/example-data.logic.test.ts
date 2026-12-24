import { describe, expect, it } from "bun:test";
import type { ExampleScopeResult, TriggerInfo } from "@checkstack/automation-common";
import {
  buildRunOptions,
  choiceFromKey,
  choiceFromParam,
  choiceKey,
  debugInEditorHref,
  describeExampleSource,
  effectiveExampleScope,
  exampleScopeQueryInput,
  exampleSeedKey,
  scriptSampleContextText,
  withExampleRunParam,
  type ExampleDataChoice,
} from "./example-data.logic";

const runResult: ExampleScopeResult = {
  source: "run",
  runId: "run-old",
  runStatus: "failed",
  runAt: new Date("2026-11-01T10:00:00Z"),
  trigger: { event: "incident.created", payload: { severity: "high" } },
  artifacts: { open_jira: { issueKey: "OPS-1" } },
};

const triggers = [
  {
    qualifiedId: "incident.created",
    payloadSchema: {
      type: "object",
      properties: { severity: { type: "string", enum: ["low", "high"] } },
    },
  },
] as unknown as TriggerInfo[];

describe("choice keys and params", () => {
  it("round-trips every choice through its key", () => {
    const choices: ExampleDataChoice[] = [
      { kind: "latest" },
      { kind: "schema" },
      { kind: "run", runId: "abc" },
    ];
    for (const choice of choices) {
      expect(choiceFromKey({ key: choiceKey({ choice }) })).toEqual(choice);
    }
  });

  it("treats unknown keys as the latest run", () => {
    expect(choiceFromKey({ key: "run:" })).toEqual({ kind: "latest" });
    expect(choiceFromKey({ key: "nope" })).toEqual({ kind: "latest" });
  });

  it("reads ?exampleRun=schema as the schema example", () => {
    expect(choiceFromParam({ value: "schema" })).toEqual({ kind: "schema" });
  });

  it("writes the choice into the search params and keeps the others", () => {
    const params = new URLSearchParams("tab=visual&exampleRun=old");
    expect(
      withExampleRunParam({ params, choice: { kind: "run", runId: "r2" } }).toString(),
    ).toBe("tab=visual&exampleRun=r2");
    expect(
      withExampleRunParam({ params, choice: { kind: "latest" } }).toString(),
    ).toBe("tab=visual");
    expect(
      withExampleRunParam({ params, choice: { kind: "schema" } }).get("exampleRun"),
    ).toBe("schema");
    // The input is not mutated.
    expect(params.get("exampleRun")).toBe("old");
    for (const choice of [
      { kind: "latest" },
      { kind: "schema" },
      { kind: "run", runId: "r3" },
    ] satisfies ExampleDataChoice[]) {
      const written = withExampleRunParam({ params, choice }).get("exampleRun");
      expect(choiceFromParam({ value: written })).toEqual(choice);
    }
  });

  it("reads the exampleRun query param", () => {
    expect(choiceFromParam({ value: "run-1" })).toEqual({ kind: "run", runId: "run-1" });
    expect(choiceFromParam({ value: "  " })).toEqual({ kind: "latest" });
    expect(choiceFromParam({ value: null })).toEqual({ kind: "latest" });
  });
});

describe("debugInEditorHref", () => {
  it("links to the editor with the run preselected", () => {
    expect(debugInEditorHref({ automationId: "a1", runId: "r1" })).toBe(
      "/automations/a1?exampleRun=r1",
    );
  });
});

describe("exampleScopeQueryInput", () => {
  it("fetches nothing for an unsaved automation or the schema example", () => {
    expect(
      exampleScopeQueryInput({ automationId: undefined, choice: { kind: "latest" } }),
    ).toBeUndefined();
    expect(
      exampleScopeQueryInput({ automationId: "a1", choice: { kind: "schema" } }),
    ).toBeUndefined();
  });

  it("passes the picked run id", () => {
    expect(
      exampleScopeQueryInput({ automationId: "a1", choice: { kind: "run", runId: "r1" } }),
    ).toEqual({ automationId: "a1", runId: "r1" });
    expect(
      exampleScopeQueryInput({ automationId: "a1", choice: { kind: "latest" } }),
    ).toEqual({ automationId: "a1" });
  });
});

describe("buildRunOptions", () => {
  const runs = [
    { id: "run-new", startedAt: new Date("2026-12-01T10:00:00Z"), status: "success" },
  ];

  it("lists the recent runs", () => {
    const options = buildRunOptions({ runs, choice: { kind: "latest" }, result: undefined });
    expect(options.map((o) => o.key)).toEqual(["run:run-new"]);
    expect(options[0]?.label).toContain("success");
  });

  it("adds a picked run that is older than the listed ones", () => {
    const options = buildRunOptions({
      runs,
      choice: { kind: "run", runId: "run-old" },
      result: runResult,
    });
    expect(options.map((o) => o.key)).toEqual(["run:run-old", "run:run-new"]);
    expect(options[0]?.label).toContain("failed");
  });

  it("names a picked run that is not loaded yet by its id", () => {
    const options = buildRunOptions({
      runs: [],
      choice: { kind: "run", runId: "0123456789" },
      result: undefined,
    });
    expect(options[0]?.label).toBe("Run 01234567");
  });
});

describe("describeExampleSource", () => {
  it("says plainly when the picked run is gone", () => {
    const source = describeExampleSource({
      choice: { kind: "run", runId: "gone" },
      result: {
        source: "sample",
        missingRunId: "gone",
        trigger: { event: "incident.created", payload: {} },
        artifacts: {},
      },
      loading: false,
    });
    expect(source.tone).toBe("warning");
    expect(source.text).toContain("no longer stored");
    expect(source.text).toContain("made-up example");
    expect(source.text).not.toContain("schema");
  });

  it("describes a picked run with its time and status", () => {
    const source = describeExampleSource({
      choice: { kind: "run", runId: "run-old" },
      result: runResult,
      loading: false,
    });
    expect(source.tone).toBe("info");
    expect(source.text).toContain("the run at");
    expect(source.text).toContain("failed");
  });

  it("describes the schema choice and a never-run automation", () => {
    expect(
      describeExampleSource({ choice: { kind: "schema" }, result: undefined, loading: false }).text,
    ).toContain("not real data");
    expect(
      describeExampleSource({
        choice: { kind: "latest" },
        result: { source: "sample", trigger: { event: "e", payload: {} }, artifacts: {} },
        loading: false,
      }).text,
    ).toContain("has not run yet");
  });

  it("reports loading", () => {
    expect(
      describeExampleSource({ choice: { kind: "latest" }, result: undefined, loading: true }).text,
    ).toContain("Loading");
  });
});

describe("effectiveExampleScope", () => {
  it("keeps real run values", () => {
    expect(
      effectiveExampleScope({ result: runResult, events: ["incident.created"], triggers }),
    ).toBe(runResult);
  });

  it("builds the schema example for the schema choice and a missing run", () => {
    const fromNothing = effectiveExampleScope({
      result: undefined,
      events: ["incident.created"],
      triggers,
    });
    expect(fromNothing?.source).toBe("sample");
    expect(fromNothing?.trigger).toEqual({
      event: "incident.created",
      payload: { severity: "low" },
    });
    const fromMissing = effectiveExampleScope({
      result: {
        source: "sample",
        missingRunId: "gone",
        trigger: { event: "incident.created", payload: {} },
        artifacts: {},
      },
      events: ["incident.created"],
      triggers,
    });
    expect(fromMissing?.trigger.payload).toEqual({ severity: "low" });
  });

  it("returns nothing without a trigger", () => {
    expect(effectiveExampleScope({ result: undefined, events: [], triggers })).toBeUndefined();
  });
});

describe("exampleSeedKey and scriptSampleContextText", () => {
  it("changes the seed key when the example data changes", () => {
    const a = exampleSeedKey({ choice: { kind: "latest" }, scope: runResult });
    const b = exampleSeedKey({ choice: { kind: "run", runId: "run-old" }, scope: runResult });
    const c = exampleSeedKey({ choice: { kind: "schema" }, scope: undefined });
    expect(new Set([a, b, c]).size).toBe(3);
  });

  it("builds a script context with an empty var", () => {
    expect(JSON.parse(scriptSampleContextText({ scope: runResult }))).toEqual({
      trigger: { event: "incident.created", payload: { severity: "high" } },
      artifacts: { open_jira: { issueKey: "OPS-1" } },
      var: {},
    });
  });
});
