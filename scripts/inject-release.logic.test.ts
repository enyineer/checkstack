import { describe, expect, it } from "bun:test";
import { releaseBump } from "./inject-release.logic";

describe("releaseBump", () => {
  it("releases only fixes as a patch", () => {
    expect(releaseBump({ bumps: ["patch", "patch"] })).toBe("patch");
  });

  it("releases anything new as a minor", () => {
    expect(releaseBump({ bumps: ["patch", "minor"] })).toBe("minor");
  });

  it("never makes a major of Checkstack by itself", () => {
    expect(releaseBump({ bumps: ["patch", "major"] })).toBe("minor");
  });
});
