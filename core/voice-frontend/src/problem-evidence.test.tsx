import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, renderProblemEvidence } from "@checkstack/test-utils-frontend";
import { phoneProviderEvidence } from "./problem-evidence";

afterEach(() => cleanup());

describe("phoneProviderEvidence", () => {
  it("says which provider fails and why, in words", () => {
    const { text, empty } = renderProblemEvidence({
      renderer: phoneProviderEvidence,
      evidence: {
        providerName: "SIP trunk",
        stage: "sign-in",
        reason: "The sign-in was rejected.",
        failedAlertCalls: 2,
      },
    });
    expect(empty).toBe(false);
    expect(text).toContain("SIP trunk");
    expect(text).toContain("Sign-in rejected");
    expect(text).toContain("The sign-in was rejected.");
  });

  it("renders nothing for evidence that no longer matches the kind", () => {
    const { empty } = renderProblemEvidence({
      renderer: phoneProviderEvidence,
      evidence: { unrelated: true },
    });
    expect(empty).toBe(true);
  });
});
