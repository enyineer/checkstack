import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  CHROMIUM_DOCKERFILES,
  chromiumChangeset,
  chromiumVersionsIn,
  compareDebianVersions,
  newestInstallableChromium,
  readPinnedChromium,
  writePinnedChromium,
} from "./chromium-pin.logic";

const ROOT = path.join(import.meta.dir, "..");

describe("compareDebianVersions", () => {
  const cmp = (a: string, b: string) => Math.sign(compareDebianVersions({ a, b }));

  it("orders Chromium security builds", () => {
    expect(cmp("156.0.8078.79-1~deb13u1", "156.0.8078.149-1~deb13u1")).toBe(-1);
    expect(cmp("156.0.8078.149-1~deb13u1", "156.0.8078.149-1~deb13u1")).toBe(0);
    expect(cmp("157.0.1.2-1~deb13u1", "156.0.8078.149-1~deb13u1")).toBe(1);
  });

  it("sorts a tilde before the bare version and a revision bump after it", () => {
    expect(cmp("1.0~rc1-1", "1.0-1")).toBe(-1);
    expect(cmp("1.0-1~deb13u1", "1.0-1")).toBe(-1);
    expect(cmp("1.0-2", "1.0-1")).toBe(1);
    expect(cmp("1.0-1+b1", "1.0-1")).toBe(1);
  });

  it("compares numbers numerically and honours the epoch", () => {
    expect(cmp("1.10-1", "1.9-1")).toBe(1);
    expect(cmp("1:0.1-1", "9.9-1")).toBe(1);
  });
});

describe("chromiumVersionsIn", () => {
  const index = [
    "Package: chromium\nVersion: 156.0.8078.149-1~deb13u1\nArchitecture: amd64",
    "Package: chromium-common\nVersion: 156.0.8078.149-1~deb13u1",
    "Package: chromium-sandbox\nVersion: 156.0.8078.149-1~deb13u1",
    "Package: chromium\nVersion: 156.0.8078.79-1~deb13u1\nDepends: x",
  ].join("\n\n");

  it("returns only the chromium package, not chromium-common or -sandbox", () => {
    expect(chromiumVersionsIn({ index })).toEqual([
      "156.0.8078.149-1~deb13u1",
      "156.0.8078.79-1~deb13u1",
    ]);
  });
});

describe("newestInstallableChromium", () => {
  it("picks the newest version every architecture offers", () => {
    expect(
      newestInstallableChromium({
        versionsByArch: {
          amd64: ["157.0.1-1~deb13u1", "156.0.8078.149-1~deb13u1"],
          arm64: ["156.0.8078.149-1~deb13u1", "156.0.8078.79-1~deb13u1"],
        },
      }),
    ).toBe("156.0.8078.149-1~deb13u1");
  });

  it("returns undefined when the architectures share no build", () => {
    expect(
      newestInstallableChromium({ versionsByArch: { amd64: ["2-1"], arm64: ["1-1"] } }),
    ).toBeUndefined();
  });
});

describe("the pin in a Dockerfile", () => {
  it("reads and rewrites CHROMIUM_VERSION", () => {
    const dockerfile = "FROM x\nARG CHROMIUM_VERSION=1.0-1~deb13u1\nRUN true\n";
    expect(readPinnedChromium({ dockerfile })).toBe("1.0-1~deb13u1");
    expect(writePinnedChromium({ dockerfile, version: "2.0-1~deb13u1" })).toBe(
      "FROM x\nARG CHROMIUM_VERSION=2.0-1~deb13u1\nRUN true\n",
    );
  });

  it("refuses to rewrite a Dockerfile that has no pin", () => {
    expect(() => writePinnedChromium({ dockerfile: "FROM x\n", version: "1" })).toThrow();
  });

  it("is pinned, and to the SAME build, in every browser image Dockerfile", () => {
    const pins = CHROMIUM_DOCKERFILES.map((file) =>
      readPinnedChromium({ dockerfile: readFileSync(path.join(ROOT, file), "utf8") }),
    );
    expect(pins.every((pin) => pin !== undefined && /^\d+\.\d+\.\d+\.\d+-\d/.test(pin))).toBe(true);
    expect(new Set(pins).size).toBe(1);
  });
});

describe("chromiumChangeset", () => {
  it("is a patch changeset for the browser plugin, never for the sdk", () => {
    const text = chromiumChangeset({ version: "157.0.1-1~deb13u1" });
    expect(text).toContain('"@checkstack/healthcheck-browser-backend": patch');
    expect(text).toContain("157.0.1-1~deb13u1");
    expect(text).not.toContain("@checkstack/sdk");
  });
});
