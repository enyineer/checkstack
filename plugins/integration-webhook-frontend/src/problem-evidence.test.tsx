import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, renderProblemEvidence } from "@checkstack/test-utils-frontend";
import { webhookDeliveryEvidence } from "./problem-evidence";

afterEach(() => cleanup());

describe("webhookDeliveryEvidence", () => {
  it("renders the stored evidence", () => {
    const { text, empty } = renderProblemEvidence({
      renderer: webhookDeliveryEvidence,
      evidence: {"endpoint": "https://hooks.example.com", "lastStatus": 503, "consecutiveFailures": 3, "lastError": "Service Unavailable", "automationId": "auto-1", "runId": "run-1"},
    });
    expect(empty).toBe(false);
    expect(text).toContain("https://hooks.example.com");
    expect(text).toContain("3");
    expect(text).toContain("503");
    expect(text).toContain("Service Unavailable");
    expect(text).toContain("View run");
  });

  it("renders the optional and nullable fields' fallbacks", () => {
    const { text, empty } = renderProblemEvidence({
      renderer: webhookDeliveryEvidence,
      evidence: {"endpoint": "https://hooks.example.com", "lastStatus": null, "consecutiveFailures": 3, "lastError": null, "automationId": null, "runId": null},
    });
    expect(empty).toBe(false);
    expect(text).toContain("No response");
    expect(text).not.toContain("View run");
  });

  it("renders nothing for evidence that no longer matches the kind", () => {
    const { empty } = renderProblemEvidence({
      renderer: webhookDeliveryEvidence,
      evidence: { unrelated: true },
    });
    expect(empty).toBe(true);
  });
});
