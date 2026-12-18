import { describe, expect, it, mock } from "bun:test";
import { resolveRoute } from "@checkstack/common";
import { metricstreamRoutes } from "@checkstack/metricstream-common";
import { createTriageChangeNotifier } from "@checkstack/triage-backend-api";
import {
  METRICSTREAM_TRIAGE_EVENTS,
  METRICSTREAM_TRIAGE_SOURCE_ID,
  createMetricstreamTriageSourceFromReaders,
} from "./triage-source";

const status = ({
  id,
  systemIds,
  event,
}: {
  id: string;
  systemIds: string[];
  event: { type: string; ts: string } | null;
}) => ({ id, name: `${id} stream`, systemIds, lastImportantEvent: event });

describe("metricstream triage source", () => {
  it("identifies itself and is gated on the stream read rule", () => {
    const source = createMetricstreamTriageSourceFromReaders({
      readers: {
        listLinkedSystemIds: async () => [],
        listLinkedStreamStatuses: async () => [],
      },
    });
    expect(source.sourceId).toBe(METRICSTREAM_TRIAGE_SOURCE_ID);
    expect(source.kinds[0].id).toBe("metricstream.metric");
    expect(source.accessRule.pluginId).toBe("metricstream");
    expect(source.accessRule.resource).toBe("stream");
    expect(source.resourceType).toBe("metricstream.stream");
  });

  it("maps every signal-worthy event type to an issue", async () => {
    const eventTypes = Object.keys(METRICSTREAM_TRIAGE_EVENTS);
    const statuses = eventTypes.map((type, index) =>
      status({
        id: `st-${index}`,
        systemIds: ["sys-1"],
        event: { type, ts: "2026-06-01T10:00:00.000Z" },
      }),
    );
    const source = createMetricstreamTriageSourceFromReaders({
      readers: {
        listLinkedSystemIds: async () => ["sys-1"],
        listLinkedStreamStatuses: async () => statuses,
      },
    });
    const drafts = await source.readAll();
    expect(drafts).toHaveLength(eventTypes.length);
    for (const [index, type] of eventTypes.entries()) {
      const mapping = (METRICSTREAM_TRIAGE_EVENTS as Record<string, { severity: string; title: string }>)[type];
      expect(drafts[index]).toMatchObject({
        systemId: "sys-1",
        kind: "metricstream.metric",
        severity: mapping.severity,
        title: mapping.title,
        dedupeKey: `st-${index}`,
        gateResourceId: `st-${index}`,
        since: "2026-06-01T10:00:00.000Z",
        href: resolveRoute(metricstreamRoutes.routes.detail, {
          streamId: `st-${index}`,
        }),
        accessRule: "metricstream.stream.read",
      });
    }
  });

  it("ignores streams without a signal-worthy event and links with no streams", async () => {
    const source = createMetricstreamTriageSourceFromReaders({
      readers: {
        listLinkedSystemIds: async () => ["sys-1", "sys-2"],
        listLinkedStreamStatuses: async () => [
          status({ id: "quiet", systemIds: ["sys-1"], event: null }),
          status({
            id: "noise",
            systemIds: ["sys-2"],
            event: { type: "something_else", ts: "2026-06-01T10:00:00.000Z" },
          }),
        ],
      },
    });
    expect(await source.readAll()).toEqual([]);
  });

  it("reports one issue per linked system of a stream", async () => {
    const [type] = Object.keys(METRICSTREAM_TRIAGE_EVENTS);
    const source = createMetricstreamTriageSourceFromReaders({
      readers: {
        listLinkedSystemIds: async () => ["sys-1", "sys-2"],
        listLinkedStreamStatuses: async () => [
          status({
            id: "st-1",
            systemIds: ["sys-1", "sys-2"],
            event: { type, ts: "2026-06-01T10:00:00.000Z" },
          }),
        ],
      },
    });
    const drafts = await source.readAll();
    expect(drafts.map((d) => d.systemId)).toEqual(["sys-1", "sys-2"]);
  });

  it("does not read statuses when no system has a linked stream", async () => {
    const listLinkedStreamStatuses = mock(async () => []);
    const source = createMetricstreamTriageSourceFromReaders({
      readers: { listLinkedSystemIds: async () => [], listLinkedStreamStatuses },
    });
    expect(await source.readAll()).toEqual([]);
    expect(listLinkedStreamStatuses).not.toHaveBeenCalled();
  });

  it("forwards change notifications so triage evicts its cache", () => {
    const notifier = createTriageChangeNotifier();
    const source = createMetricstreamTriageSourceFromReaders({
      readers: {
        listLinkedSystemIds: async () => [],
        listLinkedStreamStatuses: async () => [],
      },
      notifier,
    });
    const listener = mock(() => {});
    source.subscribe?.(listener);
    notifier.notify({ systemIds: ["sys-1"] });
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
