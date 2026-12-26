/**
 * Guard (license rule, Elastic-2.0 product): no GPL/AGPL grapheme-to-phoneme
 * package may enter the repository, any `package.json` or `bun.lock`.
 *
 * The neural voices (Kokoro, Kitten TTS) need phonemes. The popular JavaScript
 * route, `kokoro-js`, depends on `phonemizer`, a WebAssembly build of eSpeak NG
 * (GPL-3.0). Checkstack uses `misaki-js` (Apache-2.0, own lexicons, no eSpeak)
 * instead. A dependency that drags eSpeak or Piper's phonemizer back in would
 * silently make the shipped image GPL, so it fails here.
 */
import { describe, expect, it } from "bun:test";
import { Glob } from "bun";
import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.join(import.meta.dir, "..");

/** npm packages that contain, or depend on, a GPL/AGPL phonemizer or speech engine. */
export const FORBIDDEN_PHONEMIZER_PACKAGES: Record<string, string> = {
  phonemizer: "WebAssembly eSpeak NG (GPL-3.0)",
  "kokoro-js": "depends on phonemizer (GPL-3.0)",
  "piper-phonemize": "eSpeak NG based (GPL-3.0)",
  "piper-wasm": "Piper and eSpeak NG (GPL-3.0)",
  "@diffusionstudio/vits-web": "depends on a Piper phonemizer (GPL-3.0)",
  "espeak-ng": "GPL-3.0",
  espeakng: "GPL-3.0",
  "espeak-ng.js": "GPL-3.0",
  "@echogarden/espeak-ng-emscripten": "GPL-3.0",
  meSpeak: "GPL-3.0 (eSpeak based)",
  mespeak: "GPL-3.0 (eSpeak based)",
};

/** The dependency names of a package.json text, across every dependency field. */
export function dependencyNamesOf({
  packageJson,
}: {
  packageJson: string;
}): string[] {
  const json = JSON.parse(packageJson) as Record<string, unknown>;
  const names = new Set<string>();
  for (const field of [
    "dependencies",
    "devDependencies",
    "peerDependencies",
    "optionalDependencies",
  ]) {
    const group = json[field];
    if (typeof group === "object" && group !== null)
      for (const name of Object.keys(group)) names.add(name);
  }
  return [...names];
}

/** Every package name that a bun.lock text resolves (the `"name": ["name@version", ...]` entries). */
export function lockedPackageNamesOf({ lock }: { lock: string }): string[] {
  const names = new Set<string>();
  for (const match of lock.matchAll(
    /^\s{4}"((?:@[^/"]+\/)?[^"@][^"]*)": \["/gm,
  ))
    names.add(match[1]!);
  return [...names];
}

export function forbiddenIn({ names }: { names: readonly string[] }): string[] {
  return names
    .filter((name) => name in FORBIDDEN_PHONEMIZER_PACKAGES)
    .map((name) => `${name}: ${FORBIDDEN_PHONEMIZER_PACKAGES[name]}`);
}

describe("no GPL phonemizer in the repository", () => {
  const manifests = [
    ...new Glob("{core,plugins,docs,scripts,.}/**/package.json").scanSync({
      cwd: ROOT,
    }),
  ].filter(
    (file) =>
      !file.includes("node_modules") &&
      !file.includes(".tsbuild") &&
      !file.includes("/.claude/"),
  );
  manifests.push("package.json");

  it("sees the workspace manifests", () => {
    expect(manifests.length).toBeGreaterThan(50);
    expect(manifests).toContain("core/voice-backend/package.json");
  });

  it("no package.json depends on a GPL phonemizer or speech engine", () => {
    const offenders = [...new Set(manifests)].flatMap((file) =>
      forbiddenIn({
        names: dependencyNamesOf({
          packageJson: readFileSync(path.join(ROOT, file), "utf8"),
        }),
      }).map((problem) => `${file}: ${problem}`),
    );
    expect(offenders).toEqual([]);
  });

  it("bun.lock resolves none of them, directly or through another package", () => {
    const names = lockedPackageNamesOf({
      lock: readFileSync(path.join(ROOT, "bun.lock"), "utf8"),
    });
    expect(names).toContain("misaki-js");
    expect(forbiddenIn({ names })).toEqual([]);
  });

  it("the neural voice plugin uses misaki-js (Apache-2.0) for phonemes", () => {
    const names = dependencyNamesOf({
      packageJson: readFileSync(
        path.join(ROOT, "plugins/speech-neural-backend/package.json"),
        "utf8",
      ),
    });
    expect(names).toEqual(
      expect.arrayContaining(["misaki-js", "onnxruntime-web"]),
    );
  });

  it("the guard itself fails when kokoro-js or phonemizer is added again", () => {
    const withKokoroJs = JSON.stringify({
      dependencies: { "kokoro-js": "^1.0.0", zod: "^4" },
    });
    expect(
      forbiddenIn({ names: dependencyNamesOf({ packageJson: withKokoroJs }) }),
    ).toEqual([expect.stringContaining("kokoro-js")]);
    const lock = `{\n  "packages": {\n    "phonemizer": ["phonemizer@1.2.1", "", {}, "sha512-x"],\n    "@scope/other": ["@scope/other@1.0.0", "", {}, "sha512-y"],\n  }\n}`;
    expect(lockedPackageNamesOf({ lock })).toEqual([
      "phonemizer",
      "@scope/other",
    ]);
    expect(forbiddenIn({ names: lockedPackageNamesOf({ lock }) })).toEqual([
      expect.stringContaining("phonemizer"),
    ]);
    const nested = JSON.stringify({
      devDependencies: { "@echogarden/espeak-ng-emscripten": "1" },
    });
    expect(
      forbiddenIn({ names: dependencyNamesOf({ packageJson: nested }) }).length,
    ).toBe(1);
  });
});
