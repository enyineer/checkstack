import { describe, expect, it } from "bun:test";
import { projectCreatedApplicationForModel } from "./ai-projections";

describe("projectCreatedApplicationForModel", () => {
  it("redacts the secret and keeps the application record", () => {
    const out = projectCreatedApplicationForModel({
      application: { id: "a1", name: "ci" },
      secret: "hunter2",
    });
    expect(out).toEqual({
      application: { id: "a1", name: "ci" },
      secret: "[redacted: regenerate and reveal it in the admin UI]",
    });
    expect(JSON.stringify(out)).not.toContain("hunter2");
  });

  it("returns an unexpected shape unchanged", () => {
    expect(projectCreatedApplicationForModel({ id: "x" })).toEqual({ id: "x" });
    expect(projectCreatedApplicationForModel(null)).toBe(null);
  });
});
