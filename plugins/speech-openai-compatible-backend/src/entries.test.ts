import { describe, expect, it } from "bun:test";
import { SpeechLibraryEntrySchema } from "@checkstack/voice-backend-api";
import {
  OPENAI_BASE_URL,
  OPENAI_COMPATIBLE_ENTRIES,
  openAiEntry,
  selfHostedEntry,
} from "./entries";

describe("the OpenAI-compatible library entries", () => {
  it("keep the persisted ids and kinds", () => {
    expect(selfHostedEntry.meta).toMatchObject({
      id: "openai-compatible-server",
      kind: "both",
      setup: "self-hosted",
    });
    expect(openAiEntry.meta).toMatchObject({
      id: "openai-audio",
      kind: "both",
      setup: "cloud",
    });
    expect(OPENAI_COMPATIBLE_ENTRIES.map((entry) => entry.meta.id)).toEqual([
      "openai-compatible-server",
      "openai-audio",
    ]);
  });

  it("are valid for the platform's entry contract", () => {
    for (const entry of OPENAI_COMPATIBLE_ENTRIES)
      expect(SpeechLibraryEntrySchema.safeParse(entry).success).toBe(true);
  });

  it("download nothing: no artifacts, no program, no install on request, permissive license only", () => {
    for (const {
      meta,
      artifacts,
      layout,
      variants,
    } of OPENAI_COMPATIBLE_ENTRIES) {
      expect(artifacts).toEqual([]);
      expect(layout).toBeUndefined();
      expect(variants).toBeUndefined();
      expect(meta.installOnRequest).toBe(false);
      expect(meta.licenseNotice).toBeUndefined();
      expect(meta.recommendedRank).toBeUndefined();
      for (const license of meta.licenses) expect(license.spdx).toBe("MIT");
    }
  });

  it("OpenAI pins the base URL (the key only ever goes there); the self-hosted server starts blank", () => {
    expect(OPENAI_BASE_URL).toBe("https://api.openai.com/v1");
    expect(openAiEntry.connection).toEqual({
      fixedBaseUrl: "https://api.openai.com/v1",
      defaults: {
        baseUrl: "https://api.openai.com/v1",
        model: "gpt-4o-mini-tts",
        voice: "alloy",
      },
      placeholders: {
        model: "gpt-4o-mini-tts",
        voice: "alloy",
        secret: "openai-api-key",
      },
    });
    expect(selfHostedEntry.connection?.fixedBaseUrl).toBeUndefined();
    expect(selfHostedEntry.connection?.defaults).toEqual({
      baseUrl: "",
      model: "",
      voice: "",
    });
    expect(selfHostedEntry.connection?.placeholders.baseUrl).toBe(
      "http://gpu-box:8000/v1",
    );
  });

  it("say honestly what leaves the instance", () => {
    expect(openAiEntry.meta.privacy).toMatch(/leave your instance/);
    expect(selfHostedEntry.meta.privacy).toMatch(/server you configure/);
  });
});
