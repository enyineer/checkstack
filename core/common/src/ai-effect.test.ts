import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { aiCallEffect, aiExposureCallEffect, whenInput } from "./ai-effect";

const tool = {
  effect: "mutate" as const,
  destructiveWhen: whenInput({
    schema: z.object({ roles: z.array(z.string()).optional() }),
    is: ({ roles }) => roles !== undefined,
  }),
};

describe("aiCallEffect", () => {
  it("keeps the tool's effect when nothing depends on the input", () => {
    expect(aiCallEffect({ tool: { effect: "read" }, input: {} })).toBe("read");
    expect(aiCallEffect({ tool: { effect: "mutate" }, input: {} })).toBe("mutate");
    expect(aiCallEffect({ tool: { effect: "destructive" }, input: {} })).toBe("destructive");
  });

  it("raises a mutate call to destructive by its input", () => {
    expect(aiCallEffect({ tool, input: { name: "x" } })).toBe("mutate");
    expect(aiCallEffect({ tool, input: { roles: [] } })).toBe("destructive");
  });

  it("treats an input it cannot classify as destructive", () => {
    expect(aiCallEffect({ tool, input: { roles: "admin" } })).toBe("destructive");
    expect(aiCallEffect({ tool, input: null })).toBe("destructive");
  });
});

describe("aiExposureCallEffect", () => {
  it("answers for a contract exposure, and not for one that is no tool", () => {
    const exposure = { ...tool, label: "Update", description: "Update it." };
    expect(aiExposureCallEffect({ exposure, input: { roles: [] } })).toBe("destructive");
    expect(
      aiExposureCallEffect({ exposure: { exclude: "Only for the UI." }, input: {} }),
    ).toBeUndefined();
  });
});
