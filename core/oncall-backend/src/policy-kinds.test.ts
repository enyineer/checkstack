import { describe, expect, it } from "bun:test";
import { unknownProblemKinds } from "./policy-kinds";

const installed = ["healthcheck.check-failing", "slo.breach"];

describe("unknownProblemKinds", () => {
  it("accepts all kinds and installed ones", () => {
    expect(unknownProblemKinds({ requested: null, stored: null, installed })).toEqual([]);
    expect(
      unknownProblemKinds({ requested: ["slo.breach"], stored: null, installed }),
    ).toEqual([]);
  });

  it("names the kinds nobody installed", () => {
    expect(
      unknownProblemKinds({ requested: ["slo.breach", "x.y"], stored: null, installed }),
    ).toEqual(["x.y"]);
  });

  it("keeps a stored kind whose plugin is gone", () => {
    expect(
      unknownProblemKinds({ requested: ["gone.kind"], stored: ["gone.kind"], installed }),
    ).toEqual([]);
  });
});
