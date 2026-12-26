import { describe, expect, it } from "bun:test";
import { Glob } from "bun";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dir, "../../..");
const pluginDir = path.join(root, "plugins/speech-openai-compatible-backend");

/**
 * Guard: this plugin is a plain extension of the voice platform. It reaches it
 * only through the PUBLIC contract (`@checkstack/voice-backend-api`: the
 * speech library and text to speech extension points). Importing the platform
 * (`@checkstack/voice-backend`, or a deep path into it) would make the voice
 * platform and its engines inseparable again.
 */
describe("the OpenAI-compatible speech plugin uses no voice-backend internals", () => {
  const sources = [...new Glob("src/**/*.ts").scanSync({ cwd: pluginDir })]
    .filter((file) => !file.endsWith(".test.ts") && !file.endsWith(".d.ts"))
    .map((file) => ({
      file,
      text: readFileSync(path.join(pluginDir, file), "utf8"),
    }));

  it("sees its own sources", () => {
    expect(sources.length).toBeGreaterThan(3);
  });

  it("imports nothing from @checkstack/voice-backend, voice-common or another plugin's internals", () => {
    const offenders = sources.flatMap(({ file, text }) =>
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
      readFileSync(path.join(pluginDir, "package.json"), "utf8"),
    ) as { dependencies: Record<string, string> };
    const voice = Object.keys(json.dependencies).filter((name) =>
      /^@checkstack\/voice-/.test(name),
    );
    expect(voice).toEqual(["@checkstack/voice-backend-api"]);
  });

  it("registers through the public extension points", () => {
    const index = readFileSync(path.join(pluginDir, "src/index.ts"), "utf8");
    expect(index).toMatch(/speechLibraryExtensionPoint/);
    expect(index).toMatch(/ttsEngineExtensionPoint/);
    expect(index).toMatch(/speechToTextEngineExtensionPoint/);
  });
});
