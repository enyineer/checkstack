/**
 * Guard (license rule): Kokoro's multilingual voices use eSpeak NG (GPL-3.0)
 * ONLY as a program the speech library downloads on request from the Alpine
 * mirror and runs as a separate process. It is never vendored: no Dockerfile
 * copies or installs it, no package or plugin source ships a binary, library
 * or data file of it, and the neural plugin never links it (no import, no
 * WebAssembly build) - it reaches it only through the library's
 * `localProgramOf` and spawns it with an argument array.
 */
import { describe, expect, it } from "bun:test";
import { Glob } from "bun";
import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.join(import.meta.dir, "..");
const NEURAL = "plugins/speech-neural-backend";

/** The instructions of a Dockerfile that mention eSpeak (comments are not instructions). */
export function espeakInstructionsOf({
  dockerfile,
}: {
  dockerfile: string;
}): string[] {
  return dockerfile
    .replaceAll(/\\\n/g, " ")
    .split("\n")
    .filter(
      (line) => !line.trimStart().startsWith("#") && /espeak/i.test(line),
    );
}

/** Binary or data files of eSpeak NG that must not sit in the repository. */
export const ESPEAK_FILE =
  /(^|\/)(espeak(-ng)?(-data)?|libespeak(-ng)?\.(so|a|dylib)[^/]*|espeak-ng\.(wasm|data)|[a-z]{2,3}_dict|phondata|phontab|phonindex|intonations)$/i;

describe("eSpeak NG is never vendored by Kokoro", () => {
  const dockerfiles = [
    "Dockerfile",
    "Dockerfile.browser",
    "Dockerfile.satellite",
    "Dockerfile.satellite.browser",
  ];

  it("no shipped Dockerfile installs, copies or names eSpeak in an instruction", () => {
    for (const file of dockerfiles) {
      const dockerfile = readFileSync(path.join(ROOT, file), "utf8");
      expect({
        file,
        lines: espeakInstructionsOf({ dockerfile }),
      }).toEqual({ file, lines: [] });
    }
  });

  it("the guard itself sees an instruction and ignores a comment", () => {
    const dockerfile = "# no espeak here\nRUN apk add --no-cache espeak-ng\n";
    expect(espeakInstructionsOf({ dockerfile })).toEqual([
      "RUN apk add --no-cache espeak-ng",
    ]);
  });

  it("no eSpeak binary, library or data file sits in the repository's plugins or packages", () => {
    const offenders = [
      ...new Glob("{core,plugins}/**/*").scanSync({ cwd: ROOT }),
    ].filter(
      (file) =>
        !file.includes("node_modules") &&
        !file.includes(".tsbuild") &&
        ESPEAK_FILE.test(file),
    );
    expect(offenders).toEqual([]);
  });

  it("the file pattern recognizes what it must catch", () => {
    for (const file of [
      "plugins/x/usr/bin/espeak-ng",
      "plugins/x/lib/libespeak-ng.so.1",
      "plugins/x/espeak-ng-data/fr_dict",
      "plugins/x/espeak-ng.wasm",
    ])
      expect(ESPEAK_FILE.test(file)).toBe(true);
    expect(ESPEAK_FILE.test("plugins/x/src/espeak-phonemizer.ts")).toBe(false);
  });

  it("the neural plugin runs eSpeak only through the library's program, as a separate process", () => {
    const phonemizer = readFileSync(
      path.join(ROOT, NEURAL, "src/espeak-phonemizer.ts"),
      "utf8",
    );
    const index = readFileSync(path.join(ROOT, NEURAL, "src/index.ts"), "utf8");
    expect(phonemizer).toMatch(/Bun\.spawn\(\[command, \.\.\.args\]/);
    expect(index).toMatch(/localProgramOf/);
    // No other way to reach it: no import of an eSpeak module, no shell.
    for (const file of new Glob("src/**/*.ts").scanSync({
      cwd: path.join(ROOT, NEURAL),
    })) {
      if (file.endsWith(".test.ts")) continue;
      const text = readFileSync(path.join(ROOT, NEURAL, file), "utf8");
      expect({
        file,
        imports: [...text.matchAll(/from\s+["']([^"']*espeak[^"']*)["']/gi)]
          .map((match) => match[1]!)
          .filter((specifier) => !specifier.startsWith("./")),
      }).toEqual({ file, imports: [] });
      expect({
        file,
        shell: /\bshell\s*:\s*true|\bexec(Sync)?\(/.test(text),
      }).toEqual({
        file,
        shell: false,
      });
    }
  });

  it("Kokoro's entry lists no eSpeak artifact: the multilingual variant only requires the eSpeak entry", () => {
    const entries = readFileSync(
      path.join(ROOT, NEURAL, "src/entries.ts"),
      "utf8",
    );
    expect(entries).not.toMatch(/alpinelinux|apk\(/i);
    expect(entries).toMatch(/requiresEntries/);
  });
});
