import { describe, expect, it } from "bun:test";
import { projectCreatedSatelliteForModel } from "./ai-projections";

describe("projectCreatedSatelliteForModel", () => {
  it("redacts the token and keeps the satellite record", () => {
    const out = projectCreatedSatelliteForModel({
      satellite: { id: "s1", name: "eu-1" },
      token: "hunter2",
    });
    expect(out).toEqual({
      satellite: { id: "s1", name: "eu-1" },
      token: "[redacted: replace the token and copy it in the UI]",
    });
    expect(JSON.stringify(out)).not.toContain("hunter2");
  });

  it("returns an unexpected shape unchanged", () => {
    expect(projectCreatedSatelliteForModel({ id: "x" })).toEqual({ id: "x" });
    expect(projectCreatedSatelliteForModel(undefined)).toBeUndefined();
  });
});
