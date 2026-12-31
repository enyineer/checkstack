import { describe, expect, it } from "bun:test";
import { ORPCError } from "@orpc/server";
import { describeInputError, errorMessageWithCause } from "./api-router";

describe("describeInputError", () => {
  it("names the first field and its problem, and keeps the full list", () => {
    const issues = [
      { path: ["subjects"], message: "Too small: expected array to have >=1 items" },
      { path: ["title"], message: "Required" },
    ];
    const described = describeInputError(
      new ORPCError("BAD_REQUEST", { message: "Input validation failed", data: { issues } }),
    );
    expect(described?.message).toBe(
      "Input validation failed: subjects: Too small: expected array to have >=1 items (and 1 more)",
    );
    expect(described?.status).toBe(400);
    expect(described?.data).toEqual({ issues });
  });

  it("leaves every other error alone", () => {
    expect(describeInputError(new ORPCError("NOT_FOUND"))).toBeUndefined();
    expect(describeInputError(new Error("Input validation failed"))).toBeUndefined();
    expect(
      describeInputError(new ORPCError("BAD_REQUEST", { message: "Input validation failed" })),
    ).toBeUndefined();
  });
});

describe("errorMessageWithCause", () => {
  it("says why a query failed, not only which one", () => {
    const error = new Error("Failed query: select category from items", {
      cause: new Error('column "category" does not exist'),
    });
    expect(errorMessageWithCause(error)).toBe(
      'Failed query: select category from items (cause: column "category" does not exist)',
    );
    expect(errorMessageWithCause(new Error("plain"))).toBe("plain");
  });
});
