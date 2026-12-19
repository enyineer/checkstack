import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, renderProblemEvidence } from "@checkstack/test-utils-frontend";
import { healthCheckProblemEvidence } from "./HealthCheckProblemEvidence";

afterEach(() => cleanup());

describe("healthCheckProblemEvidence", () => {
  it("renders the stored evidence", () => {
    const { text, empty } = renderProblemEvidence({
      renderer: healthCheckProblemEvidence,
      evidence: {"checkName": "Login page", "systemName": "Payments API", "environmentName": "prod", "status": "unhealthy", "runStatus": "unhealthy", "runAt": "2026-03-01T12:00:00.000Z", "latencyMs": 231.6, "sourceLabel": "Local", "failure": "statusCode equals 200, got 503", "collectors": [{"id": "c1", "collectorId": "http.request", "ok": false, "error": null, "failedAssertions": ["statusCode equals 200, got 503"]}]},
    });
    expect(empty).toBe(false);
    // The problem page heads each column; the renderer must not repeat it.
    expect(text).not.toContain("When it opened");
    expect(text).toContain("Login page");
    expect(text).toContain("232 ms");
    expect(text).toContain("Local");
    expect(text).toContain("statusCode equals 200, got 503");
    expect(text).toContain("http.request");
  });

  it("renders the optional and nullable fields' fallbacks", () => {
    const { text, empty } = renderProblemEvidence({
      renderer: healthCheckProblemEvidence,
      evidence: {"checkName": "Login page", "systemName": "Payments API", "environmentName": "prod", "status": "unhealthy", "runStatus": "unhealthy", "runAt": "2026-03-01T12:00:00.000Z", "latencyMs": null, "sourceLabel": null, "failure": null, "collectors": []},
    });
    expect(empty).toBe(false);
    expect(text).not.toContain("ms");
    expect(text).not.toContain("http.request");
  });

  it("renders nothing for evidence that no longer matches the kind", () => {
    const { empty } = renderProblemEvidence({
      renderer: healthCheckProblemEvidence,
      evidence: { unrelated: true },
    });
    expect(empty).toBe(true);
  });
});
