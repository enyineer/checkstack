import { describe, expect, it } from "bun:test";
import { rowToSummary } from "./store";
import type * as schema from "./schema";

type ProblemRow = typeof schema.problems.$inferSelect;

const at = new Date("2026-06-01T10:00:00Z");
const row: ProblemRow = {
  id: "p-1",
  kindId: "slo.breach",
  dedupeKey: "obj-1",
  key: { objectiveId: "obj-1" },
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
  recoveryMs: 0,
  flapLookbackMs: null,
  evidenceAtOpen: {},
  evidenceAtClose: null,
  evidenceLatest: {},
  observedAt: at,
  mutedByKind: null,
  mutedById: null,
  openNotified: true,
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
