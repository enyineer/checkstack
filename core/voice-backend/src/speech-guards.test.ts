import { describe, expect, it } from "bun:test";
import { Glob } from "bun";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dir, "../../..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const dependencies = (pkg: string): string[] => {
  const json = JSON.parse(read(`${pkg}/package.json`)) as Record<
    string,
    Record<string, string> | undefined
  >;
  return Object.keys({
    ...json.dependencies,
    ...json.devDependencies,
    ...json.peerDependencies,
  });
};

/**
 * Guards for the speech and assistant design. They are structural: a later
 * change that breaks one of these rules fails here, not on a phone call.
 */
describe("guard: voice never imports AI", () => {
  it("no voice package depends on an ai package (voice-backend-api is the contract ai-backend imports)", () => {
    for (const pkg of [
      "core/voice-common",
      "core/voice-backend-api",
      "core/voice-backend",
      "core/voice-frontend",
      "plugins/voice-sip-backend",
    ]) {
      const bad = dependencies(pkg).filter((name) =>
        /^@checkstack\/ai-/.test(name),
      );
      expect(bad, `${pkg} depends on ${bad.join(", ")}`).toEqual([]);
    }
  });

  it("ai-backend reaches voice only through voice-backend-api", () => {
    const voice = dependencies("core/ai-backend").filter((name) =>
      /^@checkstack\/voice-/.test(name),
    );
    expect(voice).toEqual(["@checkstack/voice-backend-api"]);
  });
});

describe("guard: the platform never transcribes what a provider already transcribed", () => {
  const sources = (dir: string) =>
    [...new Glob("**/*.ts").scanSync({ cwd: path.join(root, dir) })]
      .filter(
        (file) => !file.endsWith(".test.ts") && !file.includes("node_modules"),
      )
      .map((file) => ({
        file: `${dir}/${file}`,
        text: read(`${dir}/${file}`),
      }));

  it("only the speech service (and the engine itself) calls transcribe: events are never re-transcribed", () => {
    const callers = sources("core/voice-backend/src")
      .filter(({ text }) => /\.transcribe\(/.test(text))
      .map(({ file }) => path.basename(file));
    expect(callers.toSorted()).toEqual(["speech-service.ts"]);
  });

  it("the call state reducer takes a speech event's text as it is (a provider-side transcript)", () => {
    const state = read("core/voice-backend/src/call-state.ts");
    expect(state).not.toMatch(/stt|transcrib/i);
  });

  it("a provider receives the speech services through placeCall, never as a global", () => {
    const api = read("core/voice-backend-api/src/index.ts");
    expect(api).toMatch(/stt: SpeechTranscriber/);
    expect(api).toMatch(/assistant: CallResponder/);
  });
});

describe("guard: the assistant costs AI tokens, so it is asked only on purpose", () => {
  const sources = (dir: string) =>
    [...new Glob("**/*.ts").scanSync({ cwd: path.join(root, dir) })]
      .filter(
        (file) =>
          !file.endsWith(".test.ts") &&
          !file.includes("node_modules") &&
          !file.includes("test-support"),
      )
      .map((file) => ({
        file: `${dir}/${file}`,
        text: read(`${dir}/${file}`),
      }));

  it("a provider hands a transcript to the assistant only through understandSpeech (the step's phrases are matched first)", () => {
    // The Twilio webhook once asked the assistant about EVERY answer, so a plain
    // "yes" cost an AI request. Every provider package is scanned.
    const providers = [
      ...new Glob("plugins/voice-*-backend/src").scanSync({
        cwd: root,
        onlyFiles: false,
      }),
    ];
    expect(providers.length).toBeGreaterThanOrEqual(2);
    const offenders = providers
      .flatMap((dir) => sources(dir))
      .filter(
        ({ text }) =>
          /\b(host|assistant|responder)\.respond\(/.test(text) ||
          /\.respond\(\{\s*(providerId|stepId)/.test(text),
      )
      .filter(({ text }) => !/understandSpeech\(/.test(text))
      .map(({ file }) => file);
    expect(offenders).toEqual([]);
  });

  it("only the platform's compose and responder modules call the engine, each under a time budget and a signal", () => {
    const callers = sources("core/voice-backend/src")
      .filter(({ text }) =>
        /\bengine\.compose\(|\bassistant\.respond\(/.test(text),
      )
      .map(({ file }) => path.basename(file));
    expect(callers.toSorted()).toEqual([
      "assistant-responder.ts",
      "compose.ts",
    ]);
    for (const file of ["compose.ts", "assistant-responder.ts"]) {
      expect(read(`core/voice-backend/src/${file}`)).toMatch(
        /AbortSignal\.timeout\(/,
      );
    }
  });

  it("the platform asks no one without a chosen connection: the id is a required argument of compose and respond", () => {
    const api = read("core/voice-backend-api/src/index.ts");
    // One shared context carries it (required, `string | undefined`: no optional property to forget), and both calls extend it.
    expect(api).toMatch(
      /interface CallConversationContext \{[^}]*connectionId: string \| undefined;/s,
    );
    expect(api).toMatch(
      /CallConversationComposeArgs = CallConversationContext &/,
    );
    expect(api).toMatch(
      /CallConversationRespondArgs = CallConversationContext &/,
    );
    expect(api).toMatch(
      /isAvailable\(args: \{ connectionId: string \| undefined \}\)/,
    );
  });
});

describe("guard: a model file is never trusted without its checksum", () => {
  it("the reconciler checks size and SHA-256 of every download before it renames it into place", () => {
    const source = read("core/voice-backend/src/library/reconciler.ts");
    const check = source.indexOf("digest !== sha256");
    expect(check).toBeGreaterThan(0);
    expect(check).toBeLessThan(source.indexOf("await rename(partial, file)"));
    expect(source.indexOf("received !== size")).toBeGreaterThan(0);
  });

  it("an entry cannot be registered with an artifact that has no SHA-256 and size (the schema requires both)", () => {
    const api = read("core/voice-backend-api/src/speech-library.ts");
    expect(api).toMatch(
      /sha256: z\.string\(\)\.regex\(\/\^\[0-9a-f\]\{64\}\$\/\)/,
    );
    expect(api).toMatch(/size: z\.number\(\)\.int\(\)\.positive\(\)/);
  });
});

/** The names of the engines the platform must never know: they live in their own plugins. */
const ENGINE_NAMES =
  /(^|[^a-z0-9])(flite|whisper|espeak|openai|kokoro|kitten|neural|twilio-native)([^a-z0-9]|$)/i;

/** Every quoted string literal of a source text (single and double quotes, one line each). */
function stringLiterals({ text }: { text: string }): string[] {
  return [...text.matchAll(/(["'])((?:\\.|(?!\1)[^\\\n])*)\1/g)].map(
    (match) => match[2]!,
  );
}

/** The engine name a literal mentions, ignoring the protocol name "OpenAI-compatible" (an API shape, not an engine). */
function engineNameIn({ literal }: { literal: string }): string | undefined {
  return ENGINE_NAMES.exec(literal.replaceAll(/openai-compatible/gi, ""))?.[2];
}

describe("guard: the platform core ships no engine and names none", () => {
  const CORE = [
    "core/voice-backend/src",
    "core/voice-common/src",
    "core/voice-frontend/src",
    "core/voice-backend-api/src",
  ];
  const coreSources = CORE.flatMap((dir) =>
    [...new Glob("**/*.{ts,tsx}").scanSync({ cwd: path.join(root, dir) })]
      .filter(
        (file) =>
          !/\.(test|it\.test|stories)\.tsx?$/.test(file) &&
          !file.includes("fixture") &&
          !file.includes("node_modules"),
      )
      .map((file) => ({
        file: `${dir}/${file}`,
        text: read(`${dir}/${file}`),
      })),
  );

  it("scans the sources of the four core voice packages", () => {
    expect(coreSources.length).toBeGreaterThan(30);
    for (const dir of CORE)
      expect(coreSources.some(({ file }) => file.startsWith(dir))).toBe(true);
  });

  it("no string literal of core names an engine (flite, whisper, espeak, openai, kokoro, kitten, neural, twilio-native)", () => {
    const offenders = coreSources.flatMap(({ file, text }) =>
      stringLiterals({ text })
        .map((literal) => ({ literal, name: engineNameIn({ literal }) }))
        .filter(({ name }) => name !== undefined)
        .map(
          ({ literal, name }) =>
            `${file}: "${name}" in "${literal.slice(0, 60)}"`,
        ),
    );
    expect(offenders).toEqual([]);
  });

  it("the guard itself recognises an engine name as an id and in a sentence, and lets the protocol name pass", () => {
    expect(engineNameIn({ literal: "flite" })).toBe("flite");
    expect(engineNameIn({ literal: "whisper-base.en" })).toBe("whisper");
    expect(engineNameIn({ literal: "twilio-native" })).toBe("twilio-native");
    expect(engineNameIn({ literal: "Use espeak for this" })).toBe("espeak");
    expect(
      engineNameIn({ literal: "An OpenAI-compatible server" }),
    ).toBeUndefined();
    expect(engineNameIn({ literal: "voice.ttsEngine" })).toBeUndefined();
  });

  it("the platform registers no library entry and no engine of its own, apart from the test fixtures", () => {
    const index = read("core/voice-backend/src/index.ts");
    expect(index).not.toMatch(/BUILT_IN_ENTRIES|WHISPER_ENTRY_ID/);
    expect(
      existsSync(path.join(root, "core/voice-backend/src/library/entries.ts")),
    ).toBe(false);
    expect(
      existsSync(path.join(root, "core/voice-backend/src/speech-model.ts")),
    ).toBe(false);
    // Every engine the core registers is the fixture engine of the end-to-end tests.
    const registrations = [
      ...index.matchAll(
        /(ttsEngines|speechEngines)\.register\(\{[^}]*?engine: ([A-Za-z]+)\(/gs,
      ),
    ].map((match) => match[2]);
    expect(
      registrations.every((name) => name === "createFixtureTtsEngine"),
    ).toBe(true);
  });
});

describe("guard: the platform decides by a provider's declared capabilities, never by its id", () => {
  it("platform speech is read from capabilities.usesPlatformSpeech (the call claim gate and the activation gate), not from a provider id", () => {
    const index = read("core/voice-backend/src/index.ts");
    const router = read("core/voice-backend/src/router.ts");
    expect(index).toMatch(/capabilities\s*\?\.usesPlatformSpeech\s*===\s*true/);
    expect(router).toMatch(
      /capabilities\s*\?\.usesPlatformSpeech\s*===\s*true/,
    );
    for (const text of [
      index,
      router,
      read("core/voice-backend/src/call-service.ts"),
    ]) {
      expect(text).not.toMatch(
        /providerId === "|provider\.id === "|\.id === "(sip|twilio)/,
      );
    }
  });
});
