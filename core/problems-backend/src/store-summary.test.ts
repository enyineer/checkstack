import { describe, expect, it } from "bun:test";
import { carryEvidenceForward, rowToRecord, rowToSummary } from "./store";
import type * as schema from "./schema";

type ProblemRow = typeof schema.problems.$inferSelect;

const at = new Date("2026-06-01T10:00:00Z");
const row: ProblemRow = {
  id: "p-1",
  kindId: "slo.breach",
  dedupeKey: "obj-1",
  key: { objectiveId: "obj-1" },
  keyVersion: 1,
  gateId: "sys-1",
  systemId: "sys-1",
  environmentId: null,
  state: "open",
  severity: "critical",
  title: "SLO breached: Test",
  // Stored before summaries were plain text.
  summary: "**Test** used up the error budget of its 99.9% objective.",
  openedAt: at,
  backfilled: false,
  lastBadAt: at,
  recoveringSince: null,
  closeAt: null,
  closedAt: null,
  flapCount: 0,
  flapStartedAt: null,
  occurrence: 1,
  responderUserId: null,
    responderPickedAt: null,
  recoveryMs: 0,
  flapLookbackMs: null,
  evidenceAtOpen: {},
  evidenceAtClose: null,
  evidenceLatest: {},
  evidenceVersion: 1,
  storyAtOpen: null,
  storyLatest: null,
  storyAtClose: null,
  observedAt: at,
  mutedByKind: null,
  mutedById: null,
  openNotified: true,
  announcedSeverity: null,
  seq: 1,
  createdAt: at,
  updatedAt: at,
};

describe("rowToSummary", () => {
  it("reads a summary stored with markdown as plain text", () => {
    const summary = rowToSummary({ row, labels: { labelOf: () => undefined } });
    expect(summary.summary).toBe("Test used up the error budget of its 99.9% objective.");
  });
});

describe("carryEvidenceForward", () => {
  const migrateEvidence = async ({ version, data }: { version: number; data: Record<string, unknown> }) => ({
    ...data,
    migratedFrom: version,
  });

  it("migrates all three evidence blobs and stamps the new version", async () => {
    const record = {
      ...rowToRecord({ ...row, evidenceAtClose: { b: 1 } }),
      evidenceAtOpen: { a: 1 },
      evidenceLatest: { c: 1 },
    };
    const next = await carryEvidenceForward({ record, to: 2, migrateEvidence });
    expect(next.evidenceVersion).toBe(2);
    expect(next.evidenceAtOpen).toEqual({ a: 1, migratedFrom: 1 });
    expect(next.evidenceLatest).toEqual({ c: 1, migratedFrom: 1 });
    expect(next.evidenceAtClose).toEqual({ b: 1, migratedFrom: 1 });
  });

  it("leaves a row already at the version untouched and keeps a missing close evidence null", async () => {
    const record = rowToRecord({ ...row, evidenceAtClose: null });
    expect(await carryEvidenceForward({ record, to: 1, migrateEvidence })).toBe(record);
    const next = await carryEvidenceForward({ record, to: 2, migrateEvidence });
    expect(next.evidenceAtClose).toBeNull();
  });
});
