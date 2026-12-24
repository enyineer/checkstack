import { describe, expect, it } from "bun:test";
import path from "node:path";
import { satelliteImageTag } from "./satellite-image-tag";

describe("satelliteImageTag", () => {
  it("is the version of this server, for a release and for a candidate", () => {
    expect(satelliteImageTag({ releaseVersion: "1.0.0" })).toBe("1.0.0");
    expect(satelliteImageTag({ releaseVersion: "1.0.0-rc.18" })).toBe("1.0.0-rc.18");
  });

  it("falls back to latest for a build that has no published image", () => {
    for (const releaseVersion of ["", "0.0.0", "0.0.0-dev", "1.2.0-snapshot.20261224", "main"]) {
      expect(satelliteImageTag({ releaseVersion })).toBe("latest");
    }
  });

  it("matches the tags the release workflows publish: the version, without a v", async () => {
    const workflows = path.resolve(import.meta.dir, "../../../.github/workflows");
    const candidate = await Bun.file(path.join(workflows, "release-candidate.yml")).text();
    expect(candidate).toMatch(/^\s*tags: \$\{\{ needs\.plan\.outputs\.version \}\}$/m);
    const release = await Bun.file(path.join(workflows, "release.yml")).text();
    expect(release).toContain("latest");
    expect(release).not.toMatch(/checkstack-satellite:v/);
  });
});
