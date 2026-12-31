/**
 * Guard (license rule, Elastic-2.0 product): the SHIPPED image (the last stage
 * of `Dockerfile`) never installs a GPL-family speech engine or any package that
 * pulls one in. Every `apk add` package of the final stage must be on an
 * explicit allowlist that records its license. Build-only stages are not shipped
 * and are not checked.
 *
 * History: `espeak-ng` (GPL-3.0) was installed in the image, and the Alpine
 * `whisper.cpp` package (MIT itself) drags in ~65 packages including GPL codecs
 * (x264, x265, xvidcore, libdvdread/libdvdnav/libdvdcss through ffmpeg). Both
 * are install-on-request / built-from-source now.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { apkPackagesOf } from "./satellite-image-no-speech.test";

const ROOT = path.join(import.meta.dir, "..");

/** The runtime image's OS packages, each with its license. Adding one needs a license here. */
export const ALLOWED_RUNTIME_APK: Record<string, string> = {
  tini: "MIT",
  wget: "GPL-3.0-or-later (GNU wget, a general tool, not a speech engine; used by the healthcheck)",
  bubblewrap: "LGPL-2.0-or-later (a separate executable, not linked)",
  slirp4netns: "GPL-2.0-or-later (a separate executable, not linked)",
  "util-linux": "GPL/BSD mix (separate executables)",
  nftables: "GPL-2.0-only (a separate executable, not linked)",
};

/** Packages that must never be installed in the image, with the reason. */
export const FORBIDDEN_RUNTIME_APK: Record<string, string> = {
  "espeak-ng": "GPL-3.0 speech engine: install-on-request only",
  "espeak-ng-libs": "GPL-3.0 speech engine: install-on-request only",
  pcaudiolib: "GPL-3.0 audio library of espeak-ng",
  "whisper.cpp":
    "pulls GPL codecs (x264, x265, xvidcore, libdvd*) through ffmpeg: whisper-cli is built from source instead",
  ffmpeg: "pulls GPL codecs",
  piper: "GPL-3.0 since piper1-gpl",
  "piper-tts": "GPL-3.0 since piper1-gpl",
  festival: "mixed licenses incl. non-commercial voices",
  mimic: "BSD-style but bundles espeak-ng",
};

/** The last stage of a Dockerfile: what is shipped. */
export function finalStageOf({ dockerfile }: { dockerfile: string }): string {
  const parts = dockerfile.split(/^FROM\s/m);
  return `FROM ${parts.at(-1) ?? ""}`;
}

export function violationsOf({ dockerfile }: { dockerfile: string }): string[] {
  const packages = apkPackagesOf({ dockerfile: finalStageOf({ dockerfile }) });
  const problems: string[] = [];
  for (const pkg of packages) {
    if (pkg in FORBIDDEN_RUNTIME_APK)
      problems.push(`${pkg}: ${FORBIDDEN_RUNTIME_APK[pkg]}`);
    else if (!(pkg in ALLOWED_RUNTIME_APK))
      problems.push(`${pkg}: not on the allowlist (record its license first)`);
  }
  return problems;
}

describe("the shipped Dockerfile image carries no GPL-family speech engine", () => {
  const dockerfile = readFileSync(path.join(ROOT, "Dockerfile"), "utf8");

  it("the parser sees the runtime apk add line", () => {
    expect(apkPackagesOf({ dockerfile: finalStageOf({ dockerfile }) })).toEqual(
      expect.arrayContaining(["tini", "bubblewrap"]),
    );
  });

  it("every runtime package is allowlisted and none is forbidden", () => {
    expect(violationsOf({ dockerfile })).toEqual([]);
  });

  it("the guard fails when espeak-ng or the apk whisper.cpp is added again", () => {
    const readded = dockerfile.replace(
      "util-linux nftables",
      "util-linux nftables espeak-ng whisper.cpp",
    );
    expect(violationsOf({ dockerfile: readded })).toEqual([
      expect.stringContaining("espeak-ng"),
      expect.stringContaining("whisper.cpp"),
    ]);
  });

  it("an unknown package fails until its license is recorded", () => {
    const unknown = dockerfile.replace(
      "util-linux nftables",
      "util-linux nftables mystery-tts",
    );
    expect(violationsOf({ dockerfile: unknown })).toEqual([
      expect.stringContaining("mystery-tts"),
    ]);
  });

  it("a build-only stage may use build tools (they are not shipped)", () => {
    expect(violationsOf({ dockerfile })).not.toContain(
      expect.stringContaining("cmake"),
    );
  });
});
