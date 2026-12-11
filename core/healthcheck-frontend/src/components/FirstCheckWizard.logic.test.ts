import { describe, expect, it } from "bun:test";
import {
  CollectorDtoSchema,
  type HealthCheckStrategyDto,
} from "@checkstack/healthcheck-common";
import {
  buildCreateAndAssignInput,
  createAndStartBlocker,
  buildQuickStartDraft,
  quickStartChoices,
  quickStartFieldsSchema,
  quickStartProblems,
} from "./FirstCheckWizard.logic";

const httpStrategy: HealthCheckStrategyDto = {
  id: "healthcheck-http",
  displayName: "HTTP",
  category: "networking",
  configSchema: {
    type: "object",
    properties: { timeout: { type: "number", default: 10_000 } },
    required: ["timeout"],
  },
  templates: [
    {
      id: "website",
      label: "Website or API",
      featured: 1,
      collectors: [{ collectorId: "healthcheck-http.request", config: { method: "GET" } }],
    },
    { id: "hidden", label: "Not featured", collectors: [] },
  ],
};

const tcpStrategy: HealthCheckStrategyDto = {
  id: "healthcheck-tcp",
  displayName: "TCP",
  category: "networking",
  configSchema: {
    type: "object",
    properties: {
      host: { type: "string", minLength: 1 },
      port: { type: "number", minimum: 1, maximum: 65_535 },
      timeout: { type: "number", default: 5000 },
    },
    required: ["host", "port", "timeout"],
  },
  templates: [{ id: "port", label: "Port", featured: 0, collectors: [] }],
};

const requestCollector = CollectorDtoSchema.parse({
  id: "healthcheck-http.request",
  displayName: "Request",
  configSchema: {
    type: "object",
    properties: {
      url: { type: "string", format: "uri" },
      method: { type: "string", default: "GET" },
    },
    required: ["url", "method"],
  },
  resultSchema: {},
  allowMultiple: true,
  result: {
    assertable: [],
    defaults: [
      {
        id: "status",
        field: "statusCode",
        operator: "equals",
        value: 200,
      },
    ],
  },
});

describe("quickStartChoices", () => {
  it("lists featured templates of every strategy in featured order", () => {
    const choices = quickStartChoices({ strategies: [httpStrategy, tcpStrategy] });
    expect(choices.map((choice) => choice.key)).toEqual([
      "healthcheck-tcp:port",
      "healthcheck-http:website",
    ]);
  });
});

describe("quickStartFieldsSchema", () => {
  it("asks only for required fields without a default", () => {
    const schema = quickStartFieldsSchema({ schema: tcpStrategy.configSchema });
    expect(Object.keys(schema?.properties ?? {})).toEqual(["host", "port"]);
    expect(schema?.required).toEqual(["host", "port"]);
  });

  it("skips fields the template already sets", () => {
    const schema = quickStartFieldsSchema({
      schema: tcpStrategy.configSchema,
      prefilled: { host: "db.internal" },
    });
    expect(Object.keys(schema?.properties ?? {})).toEqual(["port"]);
  });

  it("returns undefined when there is nothing to ask", () => {
    expect(quickStartFieldsSchema({ schema: httpStrategy.configSchema })).toBeUndefined();
    expect(quickStartFieldsSchema({ schema: undefined })).toBeUndefined();
  });
});

describe("buildQuickStartDraft", () => {
  it("merges the entered values over the template's config", () => {
    const [choice] = quickStartChoices({ strategies: [httpStrategy] });
    const draft = buildQuickStartDraft({
      choice,
      strategyValues: {},
      itemValues: { url: "https://api.example.com/health" },
      systemId: "sys-1",
    });
    expect(draft).toEqual({
      strategyId: "healthcheck-http",
      templateId: "website",
      config: {},
      collectors: [
        {
          collectorId: "healthcheck-http.request",
          config: { method: "GET", url: "https://api.example.com/health" },
        },
      ],
      systemId: "sys-1",
    });
  });

  it("omits the system when none is picked", () => {
    const [choice] = quickStartChoices({ strategies: [tcpStrategy] });
    const draft = buildQuickStartDraft({
      choice,
      strategyValues: { host: "db", port: 5432 },
      itemValues: {},
    });
    expect("systemId" in draft).toBe(false);
    expect(draft.config).toEqual({ host: "db", port: 5432 });
    expect(draft.collectors).toEqual([]);
  });
});

describe("quickStartProblems", () => {
  const [httpChoice] = quickStartChoices({ strategies: [httpStrategy] });

  it("reports a missing required field of the starter check item", () => {
    const draft = buildQuickStartDraft({ choice: httpChoice, strategyValues: {}, itemValues: {} });
    const problems = quickStartProblems({
      draft,
      strategy: httpStrategy,
      collectorDefs: [requestCollector],
    });
    expect(problems.map((problem) => `${problem.part}:${problem.path}`)).toEqual(["item:url"]);
  });

  it("accepts a complete draft (defaulted fields need no value)", () => {
    const draft = buildQuickStartDraft({
      choice: httpChoice,
      strategyValues: {},
      itemValues: { url: "https://api.example.com/health" },
    });
    expect(
      quickStartProblems({ draft, strategy: httpStrategy, collectorDefs: [requestCollector] }),
    ).toEqual([]);
  });

  it("reports an invalid strategy value", () => {
    const [tcpChoice] = quickStartChoices({ strategies: [tcpStrategy] });
    const draft = buildQuickStartDraft({
      choice: tcpChoice,
      strategyValues: { host: "db", port: 70_000 },
      itemValues: {},
    });
    const problems = quickStartProblems({ draft, strategy: tcpStrategy, collectorDefs: [] });
    expect(problems.map((problem) => `${problem.part}:${problem.path}`)).toEqual(["strategy:port"]);
  });
});

describe("createAndStartBlocker", () => {
  it("says what is missing until a type and a system are picked", () => {
    // Regression: the button only appeared after a system pick, although the
    // intro promised "create and start it right away".
    expect(createAndStartBlocker({ hasType: false, systemId: undefined })).toBe(
      "Pick what to check first.",
    );
    expect(createAndStartBlocker({ hasType: true, systemId: undefined })).toBe(
      "Pick a system to create and start the check on it.",
    );
    expect(createAndStartBlocker({ hasType: true, systemId: "sys-1" })).toBeUndefined();
  });
});

describe("buildCreateAndAssignInput", () => {
  it("names the check after its target and seeds the default rules", () => {
    const [choice] = quickStartChoices({ strategies: [httpStrategy] });
    const draft = buildQuickStartDraft({
      choice,
      strategyValues: {},
      itemValues: { url: "https://api.example.com/health" },
    });
    const input = buildCreateAndAssignInput({
      draft,
      systemId: "sys-1",
      fallbackName: "Website or API",
      collectorDefs: [requestCollector],
      newId: () => "item-1",
    });
    expect(input.systemId).toBe("sys-1");
    expect(input.enabled).toBe(true);
    expect(input.configuration.name).toBe("api.example.com/health");
    expect(input.configuration.strategyId).toBe("healthcheck-http");
    expect(input.configuration.intervalSeconds).toBe(60);
    expect(input.configuration.collectors).toEqual([
      {
        id: "item-1",
        collectorId: "healthcheck-http.request",
        config: { method: "GET", url: "https://api.example.com/health" },
        assertions: requestCollector.result.defaults,
      },
    ]);
  });

  it("falls back to the given name when the target yields none", () => {
    const [choice] = quickStartChoices({ strategies: [tcpStrategy] });
    const draft = buildQuickStartDraft({ choice, strategyValues: {}, itemValues: {} });
    const input = buildCreateAndAssignInput({
      draft,
      systemId: "sys-1",
      fallbackName: "Port",
      collectorDefs: [],
      newId: () => "x",
    });
    expect(input.configuration.name).toBe("Port");
  });
});
