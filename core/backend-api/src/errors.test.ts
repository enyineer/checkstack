import { describe, expect, it } from "bun:test";
import { configValidationError, notFound, orThrow } from "./errors";

describe("notFound", () => {
  it("is a NOT_FOUND error naming what is missing", () => {
    const error = notFound({ what: "Incident" });
    expect(error.code).toBe("NOT_FOUND");
    expect(error.status).toBe(404);
    expect(error.message).toBe("Incident not found");
  });

  it("keeps a given id out of the sentence and puts it in the data", () => {
    const error = notFound({ what: "Automation template", id: "r-1" });
    expect(error.message).toBe("This automation template no longer exists.");
    expect(error.data).toEqual({ id: "r-1" });
  });

  it("lets a sentence that cannot be built from the pieces replace the message", () => {
    const error = notFound({
      what: "Skill",
      message: "Skill not found, or you are not its author.",
    });
    expect(error.code).toBe("NOT_FOUND");
    expect(error.message).toBe("Skill not found, or you are not its author.");
  });
});

describe("orThrow", () => {
  it("returns a found value untouched", () => {
    const value = { id: "i1" };
    expect(orThrow({ value, what: "Incident" })).toBe(value);
  });

  it("keeps falsy-but-present values", () => {
    expect(orThrow({ value: 0, what: "Count" })).toBe(0);
    expect(orThrow({ value: "", what: "Name" })).toBe("");
  });

  it("throws NOT_FOUND for undefined and null", () => {
    expect(() => orThrow({ value: undefined, what: "Incident" })).toThrow(
      "Incident not found",
    );
    expect(() => orThrow({ value: null, what: "Incident", id: "i2" })).toThrow(
      "This incident no longer exists.",
    );
  });
});

describe("configValidationError", () => {
  it("carries every issue as form-mappable data and names them in the message", () => {
    const error = configValidationError({
      what: "provider config",
      issues: [
        { path: ["target"], message: "Required" },
        { path: ["nested", 0, Symbol("x")], message: "Too big" },
      ],
    });
    expect(error.code).toBe("BAD_REQUEST");
    expect(error.data).toEqual({
      code: "CONFIG_VALIDATION",
      issues: [
        { path: ["target"], message: "Required" },
        { path: ["nested", 0], message: "Too big" },
      ],
    });
    expect(error.message).toBe("Invalid provider config: target: Required; nested.0: Too big");
  });
});
