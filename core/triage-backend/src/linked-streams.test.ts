import { describe, expect, it } from "bun:test";
import { defineAccessRule } from "@checkstack/common";
import {
  createLinkedStreamTriageSource,
  deriveLinkedStreamDrafts,
} from "./linked-streams";
import { testKind } from "./kinds.test-utils";

const rule = defineAccessRule({ pluginId: "logstream" }, { resource: "stream", level: "read", description: "x" });
const events = {
  spike: { severity: "warn" as const, title: "Log error spike" },
};
const href = ({ streamId }: { streamId: string }) => `/logs/${streamId}`;

describe("deriveLinkedStreamDrafts", () => {
  it("reports one issue per linked system, keyed and gated on the stream", () => {
    const drafts = deriveLinkedStreamDrafts({
      statuses: [
        {
          id: "st-1",
          name: "api logs",
          systemIds: ["s1", "s2"],
          lastImportantEvent: { type: "spike", ts: "2026-06-01T10:00:00.000Z" },
        },
        {
          id: "st-2",
          name: "quiet",
          systemIds: ["s1"],
          lastImportantEvent: { type: "new_pattern", ts: new Date() },
        },
        {
          id: "st-3",
          name: "none",
          systemIds: ["s3"],
          lastImportantEvent: null,
        },
      ],
      kind: "log_pattern",
      events,
      href,
      linkAccessRule: rule,
    });
    expect(
      drafts.map((d) => [d.systemId, d.dedupeKey, d.gateResourceId]),
    ).toEqual([
      ["s1", "st-1", "st-1"],
      ["s2", "st-1", "st-1"],
    ]);
    expect(drafts[0]).toMatchObject({
      severity: "warn",
      title: "Log error spike",
      detail: "api logs",
      since: "2026-06-01T10:00:00.000Z",
      href: "/logs/st-1",
      accessRule: "logstream.stream.read",
    });
  });
});

describe("createLinkedStreamTriageSource", () => {
  it("skips the status query when no system has a linked stream", async () => {
    let called = false;
    const source = createLinkedStreamTriageSource({
      sourceId: "logstream",
      kind: testKind("log_pattern"),
      accessRule: rule,
      resourceType: "logstream.stream",
      listLinkedSystemIds: async () => [],
      listLinkedStreamStatuses: async () => {
        called = true;
        return [];
      },
      events,
      href,
    });
    expect(await source.readAll()).toEqual([]);
    expect(called).toBe(false);
    expect(source.resourceType).toBe("logstream.stream");
  });
});
