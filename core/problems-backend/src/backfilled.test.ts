import { describe, expect, it } from "bun:test";
import { fixtureStory } from "@checkstack/problems-common/testing";
import { z } from "zod";
import { defineAccessRule, Versioned } from "@checkstack/common";
import { defineProblemKind } from "@checkstack/problems-common";
import { applyReport, type LifecycleReport, type ProblemRecord } from "./lifecycle";
import { rowToRecord, rowToSummary } from "./store";
import { createInMemoryProblems } from "./testing";
import type * as schema from "./schema";

const MIN = 60_000;
const T0 = new Date("2026-01-01T00:00:00Z");
const kind = { clear: "edge" as const, notifyOnDeescalate: false };

function report(overrides: Partial<LifecycleReport> = {}): LifecycleReport {
  return {
    condition: "bad",
    severity: "error",
    title: "API failing",
    summary: null,
    evidence: {},
    observedAt: T0,
    recoveryMs: 2 * MIN,
    flapLookbackMs: undefined,
    ...overrides,
  };
}

function created({ alreadyOngoing }: { alreadyOngoing?: boolean }): Omit<ProblemRecord, "id"> {
  const decision = applyReport({
    current: null,
    latest: null,
    report: report(alreadyOngoing === undefined ? {} : { alreadyOngoing }),
    kind,
    mutedNow: null,
  });
  if (decision.action !== "create") throw new Error(`expected create, got ${decision.action}`);
  return decision.record;
}

describe("backfilled problems (the condition predates tracking)", () => {
  it("marks a problem opened by an alreadyOngoing report as backfilled", () => {
    const record = created({ alreadyOngoing: true });
    expect(record.backfilled).toBe(true);
    // The open time is still the first observation: it is what the UI labels "First seen".
    expect(record.openedAt).toEqual(T0);
  });

  it("does not mark a normally opened problem", () => {
    expect(created({}).backfilled).toBe(false);
    expect(created({ alreadyOngoing: false }).backfilled).toBe(false);
  });

  it("never changes the mark of an existing problem", () => {
    const normal: ProblemRecord = { id: "p1", ...created({}) };
    const continued = applyReport({
      current: normal,
      latest: normal,
      report: report({ observedAt: new Date(T0.getTime() + MIN), alreadyOngoing: true }),
      kind,
      mutedNow: null,
    });
    expect(continued.action).toBe("update");
    if (continued.action === "update") expect(continued.record.backfilled).toBe(false);

    const backfilled: ProblemRecord = { id: "p2", ...created({ alreadyOngoing: true }) };
    const cleared = applyReport({
      current: backfilled,
      latest: backfilled,
      report: report({ condition: "clear", observedAt: new Date(T0.getTime() + MIN) }),
      kind,
      mutedNow: null,
    });
    if (cleared.action === "update") expect(cleared.record.backfilled).toBe(true);
  });

  it("carries the stored flag to the record and the contract summary", () => {
    const row: typeof schema.problems.$inferSelect = {
      id: "p-1",
      kindId: "healthcheck.check-failing",
      dedupeKey: "k",
      key: {},
      keyVersion: 1,
      gateId: "sys-1",
      systemId: "sys-1",
      environmentId: null,
      state: "open",
      severity: "error",
      title: "API failing",
      summary: null,
      openedAt: T0,
      backfilled: true,
      lastBadAt: T0,
      recoveringSince: null,
      closeAt: null,
      closedAt: null,
      flapCount: 0,
      flapStartedAt: null,
      occurrence: 1,
      responderUserId: null,
    responderPickedAt: null,
      recoveryMs: 2 * MIN,
      flapLookbackMs: null,
      evidenceAtOpen: {},
      evidenceAtClose: null,
      evidenceLatest: {},
      evidenceVersion: 1,
      storyAtOpen: null,
      storyLatest: null,
      storyAtClose: null,
      observedAt: T0,
      mutedByKind: null,
      mutedById: null,
      openNotified: true,
      announcedSeverity: null,
      seq: 1,
      createdAt: T0,
      updatedAt: T0,
    };
    expect(rowToRecord(row).backfilled).toBe(true);
    expect(rowToSummary({ row, labels: { labelOf: () => undefined } }).backfilled).toBe(true);
    expect(
      rowToSummary({ row: { ...row, backfilled: false }, labels: { labelOf: () => undefined } })
        .backfilled,
    ).toBe(false);
  });

  it("the kind handle passes alreadyOngoing through (in-memory harness, same lifecycle)", async () => {
    const meta = { pluginId: "fakehealth" };
    const fakeKind = defineProblemKind({
      plugin: meta,
      id: "failing",
      label: "Check failing",
      description: "A check fails.",
      icon: "HeartPulse",
      key: new Versioned({ version: 1, schema: z.object({ checkId: z.string() }) }),
      evidence: new Versioned({ version: 1, schema: z.object({}) }),
      gate: {
        by: "rule",
        rule: defineAccessRule({ plugin: meta, label: "Check", labelPlural: "Checks", resource: "check", level: "read", description: "Read" }),
      },
      gateId: (key) => key.checkId,
      recovery: { defaultMs: 2 * MIN },
    });
    const sim = createInMemoryProblems({ kind: fakeKind });
    const base = { severity: "error" as const, title: "Check failing", evidence: {}, condition: "bad" as const, story: fixtureStory() };
    await sim.handle.report({ ...base, key: { checkId: "old" }, observedAt: sim.date(), alreadyOngoing: true });
    await sim.handle.report({ ...base, key: { checkId: "new" }, observedAt: sim.date() });
    expect(sim.problems().map((problem) => problem.backfilled)).toEqual([true, false]);
  });
});
