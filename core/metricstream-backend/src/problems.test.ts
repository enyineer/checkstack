import { describe, expect, it } from "bun:test";
import { UNRESTRICTED_READ_SCOPE } from "@checkstack/common";
import { createInMemoryProblems } from "@checkstack/problems-backend/testing";
import { canReadProblemOfKind, staticGateFacts } from "@checkstack/problems-common";
import {
  metricScrapeFailingProblem,
  metricstreamAlertType,
  metricstreamResource,
} from "@checkstack/metricstream-common";
import {
  buildScrapeFailingDispatch,
  MAX_SCRAPE_ERROR_CHARS,
  scrapeProblemReport,
} from "./problems";
import type { ScrapeHealthEvent } from "./sources/prometheus/source-type";

const MIN = 60_000;
const stream = { name: "node-metrics", environmentId: "prod" };

function harness({ systemIds = ["sys-1"] }: { systemIds?: string[] } = {}) {
  const sent: Array<NonNullable<ReturnType<typeof buildScrapeFailingDispatch>>> = [];
  const sim = createInMemoryProblems({ kind: metricScrapeFailingProblem, notify: async (context) => {
      const dispatch = buildScrapeFailingDispatch({
        context,
        systemIds,
        streamName: stream.name,
      });
      if (dispatch) sent.push(dispatch);
    } });
  const health = (event: Partial<ScrapeHealthEvent>) =>
    sim.handle.report(
      scrapeProblemReport({
        event: {
          condition: "failing",
          streamId: "stream-1",
          sourceId: "src-1",
          sourceName: "node-exporter",
          consecutiveFailures: 3,
          error: "HTTP 503",
          at: sim.date(),
          ...event,
        },
        stream,
        systemIds: [],
      }),
    );
  return { sim, sent, health };
}

describe("Metric scrape failing problem", () => {
  it("opens at the threshold and notifies followers of the linked systems", async () => {
    const { sent, health } = harness();
    const result = await health({});
    expect(result.state).toBe("open");
    expect(sent).toHaveLength(1);
    expect(sent[0]!.alertTypeId).toBe(metricstreamAlertType.alertTypeId);
    expect(sent[0]!.about.map((a) => a.resourceKey)).toEqual(["sys-1"]);
    expect(sent[0]!.originEnvironmentId).toBe("prod");
    expect(sent[0]!.action.url).toBe(result.href!);
  });

  it("further failures continue the same problem; the first success recovers it after 5 min", async () => {
    const { sim, sent, health } = harness();
    await health({});
    await sim.advance(MIN);
    await health({ consecutiveFailures: 4 });
    await sim.advance(MIN);
    expect((await health({ condition: "recovered", consecutiveFailures: 0, error: null })).state).toBe(
      "recovering",
    );
    await sim.advance(5 * MIN);
    expect(sim.problems()).toHaveLength(1);
    expect(sim.problems()[0]!.state).toBe("closed");
    expect(sent.map((s) => s.importance)).toEqual(["warning", "info"]);
  });

  it("sends nothing for a stream linked to no system", async () => {
    const { sim, sent, health } = harness({ systemIds: [] });
    await health({});
    expect(sent).toHaveLength(0);
    expect(sim.problems()).toHaveLength(1);
  });

  it("truncates the scrape error in the evidence", () => {
    const report = scrapeProblemReport({
      event: {
        condition: "failing",
        streamId: "s",
        sourceId: "src",
        sourceName: "n",
        consecutiveFailures: 3,
        error: "x".repeat(2000),
        at: new Date(0),
      },
      stream,
      systemIds: [],
    });
    expect(report.evidence.lastError).toHaveLength(MAX_SCRAPE_ERROR_CHARS);
  });

  it("is readable by readers of that stream only", () => {
    const key = { streamId: "stream-1", sourceId: "src-1", environmentId: "prod" };
    const read = (facts: Parameters<typeof canReadProblemOfKind>[0]["facts"]) =>
      canReadProblemOfKind({ kind: metricScrapeFailingProblem, key, facts });
    const scoped = (scope: Parameters<typeof staticGateFacts>[0]["scopes"]) =>
      staticGateFacts({ scopes: scope });
    expect(read(scoped([{ resourceType: metricstreamResource.type, scope: UNRESTRICTED_READ_SCOPE }]))).toBe(
      true,
    );
    expect(
      read(scoped([{ resourceType: metricstreamResource.type, scope: { kind: "ids", ids: ["stream-1"] } }])),
    ).toBe(true);
    expect(
      read(scoped([{ resourceType: metricstreamResource.type, scope: { kind: "ids", ids: ["stream-2"] } }])),
    ).toBe(false);
    expect(read(staticGateFacts({}))).toBe(false);
    expect(read(staticGateFacts({ isService: true }))).toBe(true);
  });
});
