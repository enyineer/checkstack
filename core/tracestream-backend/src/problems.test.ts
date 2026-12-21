import { describe, expect, it } from "bun:test";
import { UNRESTRICTED_READ_SCOPE } from "@checkstack/common";
import { createInMemoryProblems } from "@checkstack/problems-backend/testing";
import { canReadProblemOfKind, staticGateFacts } from "@checkstack/problems-common";
import {
  traceErrorSpikeProblem,
  tracestreamAccess,
  tracestreamAlertType,
  tracestreamResource,
  type ImportantEvent,
} from "@checkstack/tracestream-common";
import { buildTraceSpikeDispatch, traceSpikeProblemReport, withSpikeProblems } from "./problems";
import type { ImportantEventRecorder } from "./events/recorder";

const MIN = 60_000;
const stream = { name: "payments", environmentId: "prod" };

function spikeAt(at: number): Pick<ImportantEvent, "streamId" | "type" | "detail" | "ts"> {
  const ts = new Date(at);
  return {
    streamId: "stream-1",
    type: "error_spike",
    ts,
    detail: {
      errorSpanCount: 120,
      threshold: 40,
      trailingAvgPerMinute: 3.5,
      minuteStart: ts.toISOString(),
    },
  };
}

function harness({ systemIds = ["sys-1", "sys-2"] }: { systemIds?: string[] } = {}) {
  const sent: Array<NonNullable<ReturnType<typeof buildTraceSpikeDispatch>>> = [];
  const sim = createInMemoryProblems({ kind: traceErrorSpikeProblem, notify: async (context) => {
      const dispatch = buildTraceSpikeDispatch({ context, systemIds });
      if (dispatch) sent.push(dispatch);
    } });
  const spike = () => sim.handle.report(traceSpikeProblemReport({ event: spikeAt(sim.now()), stream, systemIds: [] })!);
  return { sim, sent, spike };
}

describe("Trace error spike problem", () => {
  it("opens on a spike and notifies followers of every linked system", async () => {
    const { sent, spike } = harness();
    const result = await spike();
    expect(result.state).toBe("open");
    expect(sent).toHaveLength(1);
    expect(sent[0]!.alertTypeId).toBe(tracestreamAlertType.alertTypeId);
    expect(sent[0]!.about.map((a) => a.resourceKey)).toEqual(["sys-1", "sys-2"]);
    expect(sent[0]!.originEnvironmentId).toBe("prod");
    expect(sent[0]!.idempotencyKey).toMatch(/^problem:/);
    expect(sent[0]!.action.url).toBe(result.href!);
  });

  it("closes 15 minutes after the last spike (quiet), with one recovered message", async () => {
    const { sim, sent, spike } = harness();
    await spike();
    await sim.advance(10 * MIN);
    await spike(); // still spiking: same problem, no message
    await sim.advance(14 * MIN);
    expect(sim.problems()[0]!.state).not.toBe("closed");
    await sim.advance(2 * MIN);
    expect(sim.problems()).toHaveLength(1);
    expect(sim.problems()[0]!.state).toBe("closed");
    expect(sent.map((s) => s.title)).toEqual([
      "Error spike in trace stream payments",
      "Recovered: error spike in trace stream payments",
    ]);
  });

  it("sends nothing for a stream linked to no system (the problem is still listed)", async () => {
    const { sim, sent, spike } = harness({ systemIds: [] });
    await spike();
    expect(sent).toHaveLength(0);
    expect(sim.problems()).toHaveLength(1);
  });

  it("ignores events that are not spikes or carry an unreadable detail", () => {
    expect(traceSpikeProblemReport({ event: { ...spikeAt(0), type: "silence" }, stream, systemIds: [] })).toBeNull();
    expect(traceSpikeProblemReport({ event: { ...spikeAt(0), detail: null }, stream, systemIds: [] })).toBeNull();
  });

  it("dedupes a redelivered spike by stream and minute", () => {
    const report = traceSpikeProblemReport({ event: spikeAt(0), stream, systemIds: [] })!;
    expect(report.sourceEventId).toBe(`stream-1:${new Date(0).toISOString()}`);
  });

  it("the recorder wrapper reports spikes only", async () => {
    const seen: string[] = [];
    const recorder: ImportantEventRecorder = {
      record: async (input) => ({
        id: "e1",
        streamId: input.streamId,
        ts: input.ts,
        type: input.type,
        title: input.title,
        detail: input.detail ?? null,
        createdAt: new Date(0),
      }),
    };
    const wrapped = withSpikeProblems({ recorder, onSpike: async (e) => void seen.push(e.type) });
    await wrapped.record({ streamId: "s", ts: new Date(0), type: "error_spike", title: "x" });
    await wrapped.record({ streamId: "s", ts: new Date(0), type: "silence", title: "y" });
    expect(seen).toEqual(["error_spike"]);
  });

  it("is readable by stream readers only (team scope on that stream, global rule, service)", () => {
    const key = { streamId: "stream-1", environmentId: "prod" };
    const read = (facts: Parameters<typeof canReadProblemOfKind>[0]["facts"]) =>
      canReadProblemOfKind({ kind: traceErrorSpikeProblem, key, facts });
    const teamScope = (ids: string[]) =>
      staticGateFacts({
        scopes: [{ resourceType: tracestreamResource.type, scope: { kind: "ids", ids } }],
      });
    expect(read(teamScope(["stream-1"]))).toBe(true);
    expect(read(teamScope(["stream-2"]))).toBe(false);
    // The global read rule resolves to an unrestricted scope (minus team-private streams).
    expect(
      read(
        staticGateFacts({
          rules: [tracestreamAccess.read],
          scopes: [{ resourceType: tracestreamResource.type, scope: UNRESTRICTED_READ_SCOPE }],
        }),
      ),
    ).toBe(true);
    expect(
      read(
        staticGateFacts({
          scopes: [
            { resourceType: tracestreamResource.type, scope: { kind: "all", except: ["stream-1"] } },
          ],
        }),
      ),
    ).toBe(false);
    expect(read(staticGateFacts({}))).toBe(false);
    expect(read(staticGateFacts({ isService: true }))).toBe(true);
  });
});
