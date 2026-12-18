import { describe, expect, it } from "bun:test";
import {
  REDACTED,
  dryRunPlan,
  dryRunProblems,
  redactHeaders,
  redactSecretsInText,
} from "./dry-run";

describe("dry-run helpers", () => {
  it("redacts credential headers and keeps the rest", () => {
    expect(
      redactHeaders({
        headers: {
          Authorization: "Bearer abc",
          "X-Api-Key": "k",
          "X-Webhook-Secret": "s",
          "Content-Type": "application/json",
        },
      }),
    ).toEqual({
      Authorization: REDACTED,
      "X-Api-Key": REDACTED,
      "X-Webhook-Secret": REDACTED,
      "Content-Type": "application/json",
    });
    expect(redactHeaders({ headers: undefined })).toEqual({});
  });

  it("redacts secrets inside text and ignores empty secrets", () => {
    expect(
      redactSecretsInText({
        text: "token=abc and abc",
        secrets: ["abc", undefined, ""],
      }),
    ).toBe(`token=${REDACTED} and ${REDACTED}`);
  });

  it("builds a successful plan and a failing problems report", () => {
    const ok = dryRunPlan({ summary: "s", payload: { a: 1 }, externalId: "e" });
    expect(ok).toEqual({
      success: true,
      dryRun: { summary: "s", payload: { a: 1 } },
      externalId: "e",
      artifact: undefined,
    });
    const bad = dryRunProblems({ problems: ["a.", "b."] });
    expect(bad.success).toBe(false);
    expect(bad.error).toBe("a. b.");
    expect(bad.dryRun?.payload).toEqual({ problems: ["a.", "b."] });
  });
});
