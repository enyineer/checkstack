import { describe, expect, it } from "bun:test";
import { applyReport, applyUnmute, mutedNote, muteLabel, type MuteRef, type ProblemRecord } from "./lifecycle";

const AT = new Date("2026-01-01T00:00:00Z");
const window: MuteRef = {
  kind: "maintenance.window",
  id: "mw-1",
  label: muteLabel({ noun: "maintenance window", label: "DB upgrade" }),
};

function openMuted({ mute }: { mute: MuteRef }) {
  const decision = applyReport({
    current: null,
    latest: null,
    report: {
      condition: "bad",
      severity: "error",
      title: "API failing",
      summary: null,
      evidence: {},
      observedAt: AT,
      recoveryMs: 120_000,
      flapLookbackMs: undefined,
    },
    kind: { clear: "edge", notifyOnDeescalate: false },
    mutedNow: mute,
  });
  if (decision.action !== "create") throw new Error("expected a new problem");
  return decision;
}

describe("muteLabel", () => {
  it("names the mute by its source noun and its own label", () => {
    expect(muteLabel({ noun: "maintenance window", label: "DB upgrade" })).toBe(
      'the maintenance window "DB upgrade"',
    );
    expect(muteLabel({ label: "DB upgrade" })).toBe('"DB upgrade"');
    expect(muteLabel({ noun: "incident" })).toBe("an incident");
    expect(muteLabel({ noun: "maintenance window" })).toBe("a maintenance window");
    expect(muteLabel({})).toBeUndefined();
  });
});

describe("mute notes on the problem timeline", () => {
  it("say what silenced the problem, never the internal mute kind id", () => {
    const decision = openMuted({ mute: window });
    const event = decision.events.find((e) => e.type === "muted");
    const note = event?.note ?? "";
    // The name is kept apart from the text: not every reader may see it.
    expect(note).toStartWith("Opened while silenced;");
    expect(event?.ref).toEqual({
      type: "mute",
      muteKind: "maintenance.window",
      muteId: "mw-1",
      label: 'the maintenance window "DB upgrade"',
    });
    expect(mutedNote({ note, label: window.label ?? null })).toStartWith(
      'Opened while silenced by the maintenance window "DB upgrade";',
    );
    expect(mutedNote({ note, label: null })).toBe(note);
    expect(decision.record.mutedBy).toMatchObject({ kind: "maintenance.window", id: "mw-1" });
  });

  it("falls back to plain 'silenced' for a source without a noun or label", () => {
    const decision = openMuted({ mute: { kind: "other.mute", id: "m-1" } });
    const note = decision.events.find((e) => e.type === "muted")?.note ?? "";
    expect(note).toStartWith("Opened while silenced;");
    expect(note).not.toContain("other.mute");
  });

  it("names the mute when it is still silenced at a re-check", () => {
    const created = openMuted({ mute: window });
    const current: ProblemRecord = { id: "p1", ...created.record };
    const decision = applyUnmute({ current, now: AT, stillMuted: window });
    if (decision.action === "ignore") throw new Error("expected an event");
    const [event] = decision.events;
    expect(mutedNote({ note: event?.note ?? "", label: window.label ?? null })).toBe(
      'Still silenced by the maintenance window "DB upgrade"',
    );
  });
});
