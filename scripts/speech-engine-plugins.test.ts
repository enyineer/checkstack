import { describe, expect, it } from "bun:test";
import { Glob } from "bun";
import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dir, "..");

/**
 * Guard: every speech engine is a PLUGIN of the voice platform (`plugins/speech-*-backend`)
 * and reaches the platform only through the public contract
 * `@checkstack/voice-backend-api`. Importing the platform (`voice-backend`,
 * `voice-common`, `voice-frontend`, a deep path into them) would make the
 * platform and its engines inseparable again, and a plugin that registers an
 * engine of a library entry must name the entry (`libraryEntryId`) so the
 * platform can find the engine of the voice an administrator chose.
 */
const pluginDirs = [
  ...new Glob("plugins/speech-*-backend").scanSync({
    cwd: ROOT,
    onlyFiles: false,
  }),
].toSorted();

function sourcesOf({
  dir,
}: {
  dir: string;
}): Array<{ file: string; text: string }> {
  return [...new Glob("src/**/*.ts").scanSync({ cwd: path.join(ROOT, dir) })]
    .filter((file) => !file.endsWith(".test.ts") && !file.endsWith(".d.ts"))
    .map((file) => ({
      file,
      text: readFileSync(path.join(ROOT, dir, file), "utf8"),
    }));
}

describe("speech engine plugins use only the voice contract", () => {
  it("finds the engine plugins (flite, espeak, tinyasr, whisper, neural, openai-compatible)", () => {
    expect(pluginDirs.map((dir) => path.basename(dir))).toEqual([
      "speech-espeak-backend",
      "speech-flite-backend",
      "speech-neural-backend",
      "speech-openai-compatible-backend",
      "speech-tinyasr-backend",
      "speech-whisper-backend",
    ]);
  });

  for (const dir of pluginDirs) {
    describe(path.basename(dir), () => {
      it("imports nothing from voice-backend, voice-common or voice-frontend", () => {
        const offenders = sourcesOf({ dir }).flatMap(({ file, text }) =>
          [
            ...text.matchAll(
              /from\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g,
            ),
          ]
            .map((match) => match[1] ?? match[2]!)
            .filter(
              (specifier) =>
                /^@checkstack\/voice-(backend|common|frontend)(\/|$)/.test(
                  specifier,
                ) || /voice-backend\/src/.test(specifier),
            )
            .map((specifier) => `${file}: ${specifier}`),
        );
        expect(offenders).toEqual([]);
      });

      it("depends on the voice contract package only", () => {
        const json = JSON.parse(
          readFileSync(path.join(ROOT, dir, "package.json"), "utf8"),
        ) as { dependencies: Record<string, string> };
        expect(
          Object.keys(json.dependencies).filter((name) =>
            /^@checkstack\/voice-/.test(name),
          ),
        ).toEqual(["@checkstack/voice-backend-api"]);
      });

      it("names the library entry of every engine it registers", () => {
        const index = readFileSync(
          path.join(ROOT, dir, "src/index.ts"),
          "utf8",
        );
        const engineFiles = sourcesOf({ dir }).filter(
          ({ text }) =>
            /displayName:/.test(text) && /checkAvailable/.test(text),
        );
        expect(index).toMatch(/speechLibraryExtensionPoint/);
        for (const { file, text } of engineFiles)
          expect({ file, named: /libraryEntryId/.test(text) }).toEqual({
            file,
            named: true,
          });
      });
    });
  }
});
