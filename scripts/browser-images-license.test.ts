/**
 * Guard (license rule, Elastic-2.0 product): the browser image variants
 * (`Dockerfile.browser`, `Dockerfile.satellite.browser`) install only
 * allowlisted OS packages, each with its license recorded, and never a GPL-family
 * speech engine or codec pack. Chromium's LGPL-licensed parts (FFmpeg built
 * LGPL-only, a few shared libraries) ship as part of the separate Chromium
 * subprocess: they are not linked into Checkstack and are not modified. Also
 * pins the browser rules: Chromium (unpinned, version recorded), a non-root user, and never
 * `--no-sandbox`. The normal images must carry no browser at all.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { FORBIDDEN_RUNTIME_APK } from "./dockerfile-no-gpl-speech.test";

const ROOT = path.join(import.meta.dir, "..");

/** The browser images' OS packages, each with its license. Adding one needs a license here. */
export const ALLOWED_BROWSER_APT: Record<string, string> = {
  tini: "MIT",
  wget: "GPL-3.0-or-later (GNU wget, a general tool; used by the healthcheck)",
  bubblewrap: "LGPL-2.0-or-later (a separate executable, not linked)",
  slirp4netns: "GPL-2.0-or-later (a separate executable, not linked)",
  "util-linux": "GPL/BSD mix (separate executables)",
  nftables: "GPL-2.0-only (a separate executable, not linked)",
  "ca-certificates": "MPL-2.0 (the CA bundle) and GPL-2.0+ (the update script)",
  chromium:
    "BSD-3-Clause, with bundled MPL-2.0 / Apache-2.0 / MIT parts and LGPL-licensed components (FFmpeg built LGPL-only without GPL codecs). A separate subprocess, unmodified, not linked into Checkstack",
  "libnss3-tools": "MPL-2.0 (certutil, used to trust extra CA certificates)",
  "iputils-ping":
    "BSD-3-Clause and GPL-2.0-or-later (a separate executable, not linked; ping checks run it)",
  "libcap2-bin": "BSD-3-Clause or GPL-2.0-only (setcap, for ping's capability)",
  "fonts-liberation": "SIL OFL-1.1 (metric-compatible fonts so pages render)",
};

/** Packages that must never be installed in a browser image. */
export const FORBIDDEN_BROWSER_APT: Record<string, string> = {
  ...FORBIDDEN_RUNTIME_APK,
  "chromium-sandbox": "a setuid helper: the namespace sandbox is used instead",
  "libavcodec-extra": "pulls GPL codecs",
  ffmpeg: "pulls GPL codecs",
  "x264": "GPL codec",
  "x265": "GPL codec",
};

/** The last stage of a Dockerfile: what is shipped. */
export function finalStageOf({ dockerfile }: { dockerfile: string }): string {
  const parts = dockerfile.split(/^FROM\s/m);
  return `FROM ${parts.at(-1) ?? ""}`;
}

/** Every package named by an `apt-get install` of the Dockerfile (comments ignored, pins stripped). */
export function aptPackagesOf({ dockerfile }: { dockerfile: string }): string[] {
  const code = dockerfile
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("#"))
    .join("\n")
    .replaceAll(/\\\n/g, " ");
  const packages: string[] = [];
  for (const match of code.matchAll(/apt-get\s+install\b([^&;|\n]*)/g)) {
    for (const token of (match[1] ?? "").split(/\s+/)) {
      if (token === "" || token.startsWith("-")) continue;
      packages.push(token.split(/[=~<>]/)[0] ?? token);
    }
  }
  return packages;
}

export function violationsOf({ dockerfile }: { dockerfile: string }): string[] {
  const problems: string[] = [];
  for (const pkg of aptPackagesOf({ dockerfile: finalStageOf({ dockerfile }) })) {
    if (pkg in FORBIDDEN_BROWSER_APT) problems.push(`${pkg}: ${FORBIDDEN_BROWSER_APT[pkg]}`);
    else if (!(pkg in ALLOWED_BROWSER_APT)) {
      problems.push(`${pkg}: not on the allowlist (record its license first)`);
    }
  }
  return problems;
}

const BROWSER_IMAGES = ["Dockerfile.browser", "Dockerfile.satellite.browser"] as const;

describe.each(BROWSER_IMAGES)("%s", (file) => {
  const dockerfile = readFileSync(path.join(ROOT, file), "utf8");
  const final = finalStageOf({ dockerfile });

  it("the parser sees the apt-get install line with the browser in it", () => {
    expect(aptPackagesOf({ dockerfile: final })).toEqual(
      expect.arrayContaining(["chromium", "bubblewrap", "slirp4netns", "nftables"]),
    );
  });

  it("every runtime package is allowlisted with its license and none is forbidden", () => {
    expect(violationsOf({ dockerfile })).toEqual([]);
  });

  it("installs ping, startable with all capabilities dropped", () => {
    expect(aptPackagesOf({ dockerfile: final })).toContain("iputils-ping");
    // "+ep" would make the kernel refuse to start ping without the capability.
    expect(final).toMatch(/setcap cap_net_raw\+p \/usr\/bin\/ping/);
  });

  it("the guard fails on an unknown package, a speech engine and a GPL codec pack", () => {
    const worse = dockerfile.replace(
      "libnss3-tools fonts-liberation",
      "libnss3-tools fonts-liberation mystery-tts espeak-ng ffmpeg",
    );
    expect(violationsOf({ dockerfile: worse })).toEqual([
      expect.stringContaining("mystery-tts"),
      expect.stringContaining("espeak-ng"),
      expect.stringContaining("ffmpeg"),
    ]);
  });

  it("installs Debian's current Chromium and records the installed version", () => {
    expect(final).not.toContain("CHROMIUM_VERSION");
    expect(final).toContain("/etc/checkstack/chromium-version");
  });

  it("points the app at the browser and runs as the non-root uid", () => {
    expect(final).toContain("CHECKSTACK_BROWSER_EXECUTABLE=/usr/bin/chromium");
    expect(final).toMatch(/^USER 65532:65532$/m);
  });

  it("never turns Chromium's sandbox off", () => {
    const code = dockerfile
      .split("\n")
      .filter((line) => !line.trimStart().startsWith("#"))
      .join("\n");
    expect(code).not.toContain("--no-sandbox");
    expect(code).not.toContain("--disable-gpu-sandbox");
  });

  it("documents Chromium's licensing", () => {
    expect(dockerfile).toContain("LGPL");
  });
});

describe("the normal images ship no browser", () => {
  it.each(["Dockerfile", "Dockerfile.satellite"])("%s", (file) => {
    const dockerfile = readFileSync(path.join(ROOT, file), "utf8");
    expect(dockerfile.toLowerCase()).not.toMatch(/chromium|playwright|chrome-headless/);
  });
});
