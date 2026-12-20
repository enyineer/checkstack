import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

/**
 * Debian drops superseded Chromium builds, so a `chromium=<version>` pin breaks
 * the image build as soon as Debian ships the next one (rc.16 was lost to it).
 * The -browser images install Debian's current build and record its version in
 * /etc/checkstack/chromium-version instead. Pinning again must be deliberate:
 * delete this guard in the same change.
 */
export function chromiumPins({ dockerfile }: { dockerfile: string }): string[] {
  return dockerfile
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("#"))
    .filter((line) => /\bchromium(-[a-z-]+)?=/.test(line) || /\bCHROMIUM_VERSION\b/.test(line));
}

describe("no Dockerfile pins Chromium", () => {
  it("detects a pin", () => {
    expect(chromiumPins({ dockerfile: "RUN apt-get install chromium=1.2.3" })).toHaveLength(1);
    expect(chromiumPins({ dockerfile: "ARG CHROMIUM_VERSION=1" })).toHaveLength(1);
    expect(chromiumPins({ dockerfile: "# chromium=1\nRUN apt-get install chromium" })).toHaveLength(0);
  });

  const root = path.join(import.meta.dir, "..");
  for (const file of readdirSync(root).filter((name) => name.startsWith("Dockerfile"))) {
    it(file, () => {
      expect(chromiumPins({ dockerfile: readFileSync(path.join(root, file), "utf8") })).toEqual([]);
    });
  }
});
