import { describe, expect, test } from "bun:test";
import { pickLandingBody } from "./landing.logic";

describe("pickLandingBody", () => {
  test("a sandbox-only caller (the shell activates the sandbox section) gets the sandbox body", () => {
    expect(pickLandingBody({ activeSectionId: "sandbox" })).toBe("sandbox");
  });

  test("the packages section and an unknown or missing section get the packages body", () => {
    expect(pickLandingBody({ activeSectionId: "packages" })).toBe("packages");
    expect(pickLandingBody({ activeSectionId: undefined })).toBe("packages");
  });
});
