import { describe, expect, it } from "bun:test";
import { resolveStoredText, type CollectorResultContractDto, type StoredText } from "@checkstack/common";
import { ProblemStorySchema, normalizeStory, type ProblemStoryInput } from "@checkstack/problems-common";
import type { EnvelopeCollectorInfo } from "@checkstack/healthcheck-common";
import { buildHealthProblemStory } from "./problem-story";

const COLLECTOR_ID = "metricstream.metric-window";

/** The metric-window contract's relevant fields, as the registry serves them. */
const metricContract: CollectorResultContractDto = {
  assertable: [
    { field: "secondsSinceLastSample", label: "Time since last sample", symptom: "stopped receiving samples", kind: "duration", unit: "s" },
    { field: "lastValue", label: "Last value", symptom: "had an unexpected value", kind: "number" },
  ],
  defaults: [],
};

const SERIES = ["centrifugo", "centrifugo-nodes", "scrape-a", "scrape-b", "scrape-c"] as const;

function rule({
  field,
  operator,
  value,
  actual,
  failed,
  ruleId,
}: {
  field: string;
  operator: string;
  value: number;
  actual: number;
  failed: boolean;
  ruleId: string;
}) {
  return {
    key: `${field}|${operator}|${value}`,
    field,
    operator,
    value: String(value),
    valueType: "number",
    passed: !failed,
    state: failed ? "fail" : "pass",
    actual: String(actual),
    ruleId,
  };
}

/** A stored metric-window entry whose single rule is `secondsSinceLastSample < 180`. */
function storedMetric({ age, failed }: { age: number; failed: boolean }) {
  return {
    secondsSinceLastSample: age,
    lastValue: 0,
    _collectorId: COLLECTOR_ID,
    _assertions: [rule({ field: "secondsSinceLastSample", operator: "lessThan", value: 180, actual: age, failed, ruleId: "age" })],
    _verdict: { verdict: failed ? "unhealthy" : "healthy", decidedBy: failed ? ["age"] : [], groups: [] },
  };
}

const infos: EnvelopeCollectorInfo[] = SERIES.map((name, order) => ({
  entryId: `entry-${name}`,
  label: "Metric window",
  instanceLabel: `up{job="${name}"}`,
  collectorId: COLLECTOR_ID,
  order,
  contract: metricContract,
}));

/** The user's case: five metric entries on one check, four stopped reporting. */
function userCaseRun({ ages }: { ages: [number, number, number, number, number] }) {
  return {
    status: "unhealthy",
    message: "Check failed",
    metadata: {
      connected: true,
      collectors: Object.fromEntries(
        SERIES.map((name, index) => [`entry-${name}`, storedMetric({ age: ages[index]!, failed: ages[index]! >= 180 })]),
      ),
    },
  };
}

/** Every text a viewer can read from a story. */
function renderedTexts({ story }: { story: ProblemStoryInput }): string[] {
  const texts: StoredText[] = [story.headline];
  for (const group of story.findings) {
    texts.push(group.symptom);
    for (const item of group.items) {
      texts.push(item.label, ...(item.context ? [item.context] : []));
      for (const fact of item.facts) texts.push(fact.field);
    }
  }
  for (const link of story.links) texts.push(link.label);
  return texts.map((text) => resolveStoredText(text));
}

describe("buildHealthProblemStory: the metric stream case", () => {
  const input = {
    checkName: "Centrifugo & scrape targets",
    configurationId: "cfg-1",
    systemId: "sys-1",
    runId: "run-1",
    collectors: infos,
  };
  const story = buildHealthProblemStory({
    ...input,
    run: userCaseRun({ ages: [786, 786, 786, 786, 40] }),
  });

  it("says in one sentence what broke, naming the check", () => {
    expect(resolveStoredText(story.headline)).toBe(
      "4 of 5 items in Centrifugo & scrape targets stopped receiving samples",
    );
  });

  it("makes one group of the four items that broke the same rule, with the healthy one as ok", () => {
    expect(story.findings).toHaveLength(1);
    const group = story.findings[0]!;
    expect(resolveStoredText(group.symptom)).toBe("Stopped receiving samples");
    expect(group.items.map((item) => [resolveStoredText(item.label), item.state])).toEqual([
      ['up{job="centrifugo"}', "failing"],
      ['up{job="centrifugo-nodes"}', "failing"],
      ['up{job="scrape-a"}', "failing"],
      ['up{job="scrape-b"}', "failing"],
      ['up{job="scrape-c"}', "ok"],
    ]);
    expect(resolveStoredText(group.items[0]!.context!)).toBe("Metric window");
  });

  it("gives facts the field's human name with its unit, the current value and what was expected", () => {
    const fact = story.findings[0]!.items[0]!.facts[0]!;
    expect(resolveStoredText(fact.field)).toBe("Time since last sample");
    expect(fact.value).toBe("786 s");
    expect(fact.expected).toBe("less than 180 s");
    // The ok item shows its own healthy reading.
    expect(story.findings[0]!.items[4]!.facts[0]!.value).toBe("40 s");
  });

  it("keeps every group and item id the same on the next run, so the platform can compare", () => {
    const later = buildHealthProblemStory({
      ...input,
      run: userCaseRun({ ages: [1200, 1200, 1200, 1200, 40] }),
    });
    const ids = (value: ProblemStoryInput) =>
      value.findings.map((group) => [group.id, group.items.map((item) => item.id)]);
    expect(ids(later)).toEqual(ids(story));
    // Only the current value moved.
    expect(later.findings[0]!.items[0]!.facts[0]!.value).toBe("1200 s");
  });

  it("never shows a plugin id in anything a viewer reads", () => {
    for (const text of renderedTexts({ story })) {
      expect(text).not.toMatch(/\b[a-z0-9-]+\.[a-z0-9-]+\b/);
      expect(text).not.toContain(COLLECTOR_ID);
    }
  });

  it("links the check as subject and next step, and the stored run", () => {
    expect(story.links.map((link) => [link.role, link.kindId, link.resourceId])).toEqual([
      ["subject", "check", "cfg-1"],
      ["primary", "check", "cfg-1"],
      ["related", "run", "cfg-1/sys-1/run-1"],
    ]);
    expect(resolveStoredText(story.links[1]!.label)).toBe("Open check");
  });

  it("is a story the platform accepts", () => {
    expect(() => normalizeStory({ story })).not.toThrow();
    expect(ProblemStorySchema.safeParse(story).success).toBe(true);
  });
});

describe("buildHealthProblemStory: grouping and headlines", () => {
  it("keeps two different rules on the same items as two groups", () => {
    const run = userCaseRun({ ages: [786, 786, 40, 40, 40] });
    const entries = run.metadata.collectors as Record<string, ReturnType<typeof storedMetric>>;
    for (const name of ["centrifugo", "centrifugo-nodes"]) {
      entries[`entry-${name}`]!._assertions.push(
        rule({ field: "lastValue", operator: "greaterThan", value: 0, actual: 0, failed: true, ruleId: "value" }),
      );
      entries[`entry-${name}`]!._verdict.decidedBy.push("value");
    }
    const story = buildHealthProblemStory({
      checkName: "Centrifugo",
      configurationId: "c",
      systemId: "s",
      run,
      collectors: infos,
    });
    expect(story.findings.map((group) => resolveStoredText(group.symptom))).toEqual([
      "Stopped receiving samples",
      "Had an unexpected value",
    ]);
    expect(new Set(story.findings.map((group) => group.id)).size).toBe(2);
    expect(resolveStoredText(story.headline)).toBe("2 of 5 items in Centrifugo are failing");
    // No run was stored: no run link.
    expect(story.links.some((link) => link.kindId === "run")).toBe(false);
  });

  it("names the one failing item when the check has several", () => {
    const story = buildHealthProblemStory({
      checkName: "Centrifugo",
      configurationId: "c",
      systemId: "s",
      run: userCaseRun({ ages: [786, 40, 40, 40, 40] }),
      collectors: infos,
    });
    expect(resolveStoredText(story.headline)).toBe(
      "“up{job=\"centrifugo\"}” in Centrifugo stopped receiving samples",
    );
  });

  it("says a single-item check is down with the transport error", () => {
    const story = buildHealthProblemStory({
      checkName: "Website",
      configurationId: "c",
      systemId: "s",
      run: {
        status: "unhealthy",
        metadata: {
          connected: true,
          collectors: { http: { _collectorId: "healthcheck-http.request", _collectorError: "connection refused" } },
        },
      },
      collectors: [{ entryId: "http", label: "HTTP request", instanceLabel: "GET https://example.com", collectorId: "healthcheck-http.request" }],
    });
    expect(resolveStoredText(story.headline)).toBe("Website is down: connection refused");
    expect(story.findings).toHaveLength(1);
    expect(resolveStoredText(story.findings[0]!.symptom)).toBe("Could not complete");
    expect(resolveStoredText(story.findings[0]!.items[0]!.facts[0]!.field)).toBe("Error");
  });

  it("falls back to the run's own explanation when no item is to blame", () => {
    const story = buildHealthProblemStory({
      checkName: "Website",
      configurationId: "c",
      systemId: "s",
      run: { status: "unhealthy", metadata: { connected: false, error: "getaddrinfo ENOTFOUND example.com", transport: { stage: "dns" } } },
      collectors: [],
    });
    expect(resolveStoredText(story.headline)).toBe("Website is failing: getaddrinfo ENOTFOUND example.com");
    expect(story.findings).toEqual([]);
  });

  it("never names an item by its collector id when the collector is unknown", () => {
    const story = buildHealthProblemStory({
      checkName: "Old check",
      configurationId: "c",
      systemId: "s",
      run: userCaseRun({ ages: [786, 40, 40, 40, 40] }),
      collectors: [],
    });
    for (const text of renderedTexts({ story })) expect(text).not.toContain("metricstream");
  });

  it("keeps ids short and stable for a very long rule key", () => {
    const longValue = "x".repeat(400);
    const run = {
      status: "unhealthy",
      metadata: {
        collectors: {
          a: {
            _collectorId: COLLECTOR_ID,
            _assertions: [
              { ...rule({ field: "lastValue", operator: "equals", value: 1, actual: 0, failed: true, ruleId: "r" }), key: `lastValue|equals|${longValue}` },
            ],
            _verdict: { verdict: "unhealthy", decidedBy: ["r"], groups: [] },
          },
        },
      },
    };
    const first = buildHealthProblemStory({ checkName: "c", configurationId: "c", systemId: "s", run, collectors: infos.slice(0, 1).map((i) => ({ ...i, entryId: "a" })) });
    const second = buildHealthProblemStory({ checkName: "c", configurationId: "c", systemId: "s", run, collectors: infos.slice(0, 1).map((i) => ({ ...i, entryId: "a" })) });
    expect(first.findings[0]!.id.length).toBeLessThanOrEqual(200);
    expect(first.findings[0]!.id).toBe(second.findings[0]!.id);
    expect(() => normalizeStory({ story: first })).not.toThrow();
  });
});
