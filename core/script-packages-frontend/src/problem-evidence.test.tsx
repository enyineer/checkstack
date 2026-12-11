import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, renderProblemEvidence } from "@checkstack/test-utils-frontend";
import { scriptPackageVulnerabilityEvidence } from "./problem-evidence";

afterEach(() => cleanup());

describe("scriptPackageVulnerabilityEvidence", () => {
  it("renders the stored evidence", () => {
    const { text, empty } = renderProblemEvidence({
      renderer: scriptPackageVulnerabilityEvidence,
      evidence: {"packageName": "lodash", "installedVersion": "4.17.20", "advisoryId": "GHSA-1", "title": "Prototype pollution", "url": "https://github.com/advisories/GHSA-1", "advisorySeverity": "high", "vulnerableVersions": "<4.17.21", "cvssScore": 7.4},
    });
    expect(empty).toBe(false);
    expect(text).toContain("lodash@4.17.20");
    expect(text).toContain("Prototype pollution");
    expect(text).toContain("high");
    expect(text).toContain("7.4");
    expect(text).toContain("<4.17.21");
  });

  it("renders the optional and nullable fields' fallbacks", () => {
    const { text, empty } = renderProblemEvidence({
      renderer: scriptPackageVulnerabilityEvidence,
      evidence: {"packageName": "lodash", "installedVersion": null, "advisoryId": "GHSA-1", "title": "", "url": null, "advisorySeverity": "high", "vulnerableVersions": "", "cvssScore": null},
    });
    expect(empty).toBe(false);
    expect(text).toContain("GHSA-1");
    expect(text).not.toContain("CVSS");
    expect(text).not.toContain("Affected versions");
  });

  it("renders nothing for evidence that no longer matches the kind", () => {
    const { empty } = renderProblemEvidence({
      renderer: scriptPackageVulnerabilityEvidence,
      evidence: { unrelated: true },
    });
    expect(empty).toBe(true);
  });
});
