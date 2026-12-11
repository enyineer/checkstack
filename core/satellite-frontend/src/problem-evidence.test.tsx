import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, renderProblemEvidence } from "@checkstack/test-utils-frontend";
import { satelliteOfflineEvidence } from "./problem-evidence";

afterEach(() => cleanup());

describe("satelliteOfflineEvidence", () => {
  it("renders the stored evidence", () => {
    const { text, empty } = renderProblemEvidence({
      renderer: satelliteOfflineEvidence,
      evidence: {"satelliteName": "eu-probe", "region": "eu-central", "lastHeartbeatAt": "2026-03-01T12:00:00.000Z"},
    });
    expect(empty).toBe(false);
    expect(text).toContain("eu-probe");
    expect(text).toContain("eu-central");
    expect(text).toContain("2026");
  });

  it("renders the optional and nullable fields' fallbacks", () => {
    const { text, empty } = renderProblemEvidence({
      renderer: satelliteOfflineEvidence,
      evidence: {"satelliteName": "eu-probe", "region": "eu-central", "lastHeartbeatAt": null},
    });
    expect(empty).toBe(false);
    expect(text).toContain("Never");
  });

  it("renders nothing for evidence that no longer matches the kind", () => {
    const { empty } = renderProblemEvidence({
      renderer: satelliteOfflineEvidence,
      evidence: { unrelated: true },
    });
    expect(empty).toBe(true);
  });
});
