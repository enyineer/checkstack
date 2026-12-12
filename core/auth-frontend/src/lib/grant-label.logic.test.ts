import { describe, expect, test } from "bun:test";
import { grantName, lowerLabel } from "./grant-label.logic";

const base = {
  objectId: "23f227d4-240e-4c4c-ac80-7c3c96ecfe92",
  names: {},
  missing: new Set<string>(),
  loaded: true,
  typeLabel: "Incident",
};

describe("lowerLabel", () => {
  test("lowercases a plain noun and keeps acronyms and product names", () => {
    expect(lowerLabel({ label: "Incident" })).toBe("incident");
    expect(lowerLabel({ label: "Health check" })).toBe("health check");
    expect(lowerLabel({ label: "SLO" })).toBe("SLO");
    expect(lowerLabel({ label: "GitOps" })).toBe("GitOps");
  });
});

describe("grantName", () => {
  test("uses the resolved name", () => {
    expect(grantName({ ...base, names: { [base.objectId]: "DB outage" } })).toEqual({
      text: "DB outage",
      deleted: false,
    });
  });

  test("calls a confirmed-missing object a deleted one of its type, never the id", () => {
    const result = grantName({ ...base, missing: new Set([base.objectId]) });
    expect(result).toEqual({ text: "Deleted incident", deleted: true });
    expect(result.text).not.toContain(base.objectId);
  });

  test("says Loading while the lookup is pending", () => {
    expect(grantName({ ...base, loaded: false }).text).toBe("Loading...");
  });

  test("falls back to an unnamed object of the type when it cannot be resolved", () => {
    const result = grantName({ ...base, typeLabel: "Telemetry source" });
    expect(result).toEqual({ text: "Unnamed telemetry source", deleted: false });
  });
});
