import { describe, expect, it } from "bun:test";
import { defaultAuthor, resolveOwnership, validateLicense } from "./ownership";

describe("who a plugin belongs to", () => {
  it("defaults to the git identity, then the login name, and to no license", () => {
    expect(defaultAuthor({ gitName: () => "Ada", loginName: () => "ada1" })).toBe("Ada");
    expect(defaultAuthor({ gitName: () => undefined, loginName: () => "ada1" })).toBe("ada1");
    expect(resolveOwnership({ fallbackAuthor: () => "Ada" })).toEqual({
      author: "Ada",
      license: "UNLICENSED",
    });
  });

  it("takes what the author passes", () => {
    expect(
      resolveOwnership({
        author: "Grace",
        license: "Apache-2.0",
        repository: "https://git.example/x",
        fallbackAuthor: () => "never",
      }),
    ).toEqual({
      author: "Grace",
      license: "Apache-2.0",
      repository: "https://git.example/x",
    });
  });

  it("refuses a license npm would not understand", () => {
    expect(validateLicense({ license: "MIT OR Apache-2.0" }).valid).toBe(true);
    expect(validateLicense({ license: "do what you want" }).valid).toBe(false);
    expect(() =>
      resolveOwnership({ license: "my license", fallbackAuthor: () => "Ada" }),
    ).toThrow("SPDX");
  });
});
