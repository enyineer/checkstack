import { describe, expect, it } from "bun:test";
import { triageHooks } from "./hooks";

const stored = {
  systemId: "s",
  userId: "u",
  userName: "Ann",
  acknowledgedAt: "2026-01-01T00:00:00Z",
};

describe("triage.system.acknowledged", () => {
  const { payload } = triageHooks.systemAcknowledged;

  it("reads an event stored before `source` existed as an acknowledge on Home", () => {
    expect(payload.parse(stored)).toEqual({ ...stored, source: "home" });
  });

  it("keeps the source it carries", () => {
    expect(payload.parse({ ...stored, source: "alert" }).source).toBe("alert");
  });
});
