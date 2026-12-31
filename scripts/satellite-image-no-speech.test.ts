/**
 * Guard: the satellite image never carries a speech engine. Satellites run
 * health checks and scripts; calls (text-to-speech / speech-to-text) are placed
 * by the core only, and no voice code references satellites. A speech package
 * added to `Dockerfile.satellite` would ship tens of megabytes (and their
 * CVE surface) to every remote location for nothing.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.join(import.meta.dir, "..");

/** Speech engine packages (Alpine names and well-known engines) that must not be installed. */
export const SPEECH_PACKAGE =
  /^(espeak(-ng)?(-dev|-libs)?|whisper(\.cpp)?|piper(-tts)?|flite|festival|pico2wave|vosk|kaldi|mimic|coqui-tts|sphinx|pocketsphinx)$/;

/** Every package named by an `apk add` in the Dockerfile's instructions (comments ignored). */
export function apkPackagesOf({
  dockerfile,
}: {
  dockerfile: string;
}): string[] {
  const code = dockerfile
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("#"))
    .join("\n")
    .replaceAll(/\\\n/g, " ");
  const packages: string[] = [];
  for (const match of code.matchAll(/apk\s+add\b([^&;|\n]*)/g)) {
    for (const token of (match[1] ?? "").split(/\s+/)) {
      if (token === "" || token.startsWith("-")) continue;
      // Strip a version pin or repository suffix: name=1.2, name~1.2.
      packages.push(token.split(/[=~<>]/)[0] ?? token);
    }
  }
  return packages;
}

export function speechPackagesIn({
  dockerfile,
}: {
  dockerfile: string;
}): string[] {
  return apkPackagesOf({ dockerfile }).filter((pkg) =>
    SPEECH_PACKAGE.test(pkg),
  );
}

describe("Dockerfile.satellite carries no speech engine", () => {
  const dockerfile = readFileSync(
    path.join(ROOT, "Dockerfile.satellite"),
    "utf8",
  );

  it("installs real packages (the parser sees the apk add line)", () => {
    expect(apkPackagesOf({ dockerfile })).toEqual(
      expect.arrayContaining(["tini", "bubblewrap", "slirp4netns"]),
    );
  });

  it("installs no speech engine package", () => {
    expect(speechPackagesIn({ dockerfile })).toEqual([]);
  });

  it("the guard catches a speech package when it is added again", () => {
    const readded = dockerfile.replace(
      "util-linux nftables",
      "util-linux nftables espeak-ng whisper.cpp",
    );
    expect(speechPackagesIn({ dockerfile: readded })).toEqual([
      "espeak-ng",
      "whisper.cpp",
    ]);
    const pinned = dockerfile.replace(
      "util-linux nftables",
      "util-linux nftables piper-tts=1.2",
    );
    expect(speechPackagesIn({ dockerfile: pinned })).toEqual(["piper-tts"]);
  });

  it("a package named only in a comment is not an install", () => {
    expect(
      speechPackagesIn({
        dockerfile: "# apk add espeak-ng\nRUN apk add tini\n",
      }),
    ).toEqual([]);
  });
});

describe("the E2E job provides GoAlert (so the GoAlert specs never skip in CI)", () => {
  const workflow = readFileSync(
    path.join(ROOT, ".github/workflows/pr-checks.yml"),
    "utf8",
  );

  it("starts the goalert service and passes its URL to the E2E run", () => {
    expect(workflow).toMatch(
      /docker compose -f docker-compose-it\.yml up -d --wait[^\n]* goalert/,
    );
    expect(workflow).toContain(
      "CHECKSTACK_E2E_GOALERT_URL: http://127.0.0.1:25083",
    );
  });

  it("the spec fails instead of skipping when CI has no GoAlert", () => {
    const spec = readFileSync(
      path.join(ROOT, "core/e2e/tests/oncall-goalert.spec.ts"),
      "utf8",
    );
    expect(spec).toContain("!GOALERT_URL && !IN_CI");
    expect(spec).toContain("IN_CI && !GOALERT_URL");
  });
});
