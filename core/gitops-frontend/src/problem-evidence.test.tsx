import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, renderProblemEvidence } from "@checkstack/test-utils-frontend";
import { gitopsSyncFailingEvidence } from "./problem-evidence";

afterEach(() => cleanup());

describe("gitopsSyncFailingEvidence", () => {
  it("renders the stored evidence", () => {
    const { text, empty } = renderProblemEvidence({
      renderer: gitopsSyncFailingEvidence,
      evidence: {"providerType": "gitops-github.github", "target": "acme/infra", "syncIntervalSeconds": 300, "lastSyncError": "401 Unauthorized"},
    });
    expect(empty).toBe(false);
    // The provider type is a plugin id (here "gitops-github.github"): never shown.
    expect(text).not.toContain("github");
    expect(text).toContain("acme/infra");
    expect(text).toContain("5 min");
    expect(text).toContain("401 Unauthorized");
  });

  it("renders the optional and nullable fields' fallbacks", () => {
    const { text, empty } = renderProblemEvidence({
      renderer: gitopsSyncFailingEvidence,
      evidence: {"providerType": "gitops-github.github", "target": "acme/infra", "syncIntervalSeconds": 300, "lastSyncError": null},
    });
    expect(empty).toBe(false);
    expect(text).not.toContain("Error");
  });

  it("renders nothing for evidence that no longer matches the kind", () => {
    const { empty } = renderProblemEvidence({
      renderer: gitopsSyncFailingEvidence,
      evidence: { unrelated: true },
    });
    expect(empty).toBe(true);
  });
});
