import { describe, expect, test } from "bun:test";
import { parseCandidateVersion } from "./version-release-candidate";

describe("parseCandidateVersion", () => {
  test("splits a candidate version into the changesets snapshot tag", () => {
    expect(parseCandidateVersion({ args: ["1.0.0-rc.1"] })).toEqual({
      version: "1.0.0-rc.1",
      snapshotTag: "rc.1",
    });
    expect(parseCandidateVersion({ args: ["12.3.40-rc.12"] }).snapshotTag).toBe(
      "rc.12",
    );
  });

  test("refuses anything else", () => {
    for (const bad of [
      undefined,
      "1.0.0",
      "rc.1",
      "1.0-rc.1",
      "1.0.0-beta.1",
      "1.0.0-rc",
      "1.0.0-rc.1.2",
      "1.0.0-rc.x",
      "1.0.0-rc.1; rm -rf /",
    ]) {
      expect(() =>
        parseCandidateVersion({ args: bad === undefined ? [] : [bad] }),
      ).toThrow();
    }
  });
});
