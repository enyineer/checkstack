import { describe, expect, it } from "bun:test";
import { nextCandidate } from "./next-release-candidate";

describe("nextCandidate", () => {
  const tags = ["refs/tags/v1.0.0-rc.1", "refs/tags/v1.0.0-rc.9", "refs/tags/v1.0.0-rc.10", "refs/tags/v0.9.0"];

  it("continues the newest candidate line numerically (rc.10 after rc.9)", () => {
    expect(nextCandidate({ tags })).toEqual({ version: "1.0.0-rc.11", tag: "v1.0.0-rc.11" });
  });

  it("starts at rc.1 for an explicit new version", () => {
    expect(nextCandidate({ tags, version: "1.1.0" }).tag).toBe("v1.1.0-rc.1");
  });

  it("honours an explicit candidate number", () => {
    expect(nextCandidate({ tags, rc: 12 }).tag).toBe("v1.0.0-rc.12");
  });

  it("refuses a candidate number that exists", () => {
    expect(() => nextCandidate({ tags, rc: 9 })).toThrow("already exists");
  });

  it("needs a version when there is no candidate tag", () => {
    expect(() => nextCandidate({ tags: ["v0.9.0"] })).toThrow("pass the Checkstack version");
  });

  it("needs a version once the newest candidate line is released", () => {
    expect(() => nextCandidate({ tags: [...tags, "v1.0.0"] })).toThrow("already released");
    expect(nextCandidate({ tags: [...tags, "v1.0.0"], version: "1.0.1" }).tag).toBe("v1.0.1-rc.1");
  });

  it("rejects a malformed version", () => {
    expect(() => nextCandidate({ tags, version: "1.0" })).toThrow("Version must look like");
  });
});
