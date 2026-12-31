import { describe, expect, it } from "bun:test";
import {
  KNOWN_AUDIO_FORMATS,
  SpeechArtifactKindSchema,
  SpeechPlatformSchema,
  currentSpeechPlatform,
  supportsLocale,
  callConversationEngineExtensionPoint,
  speechToTextEngineExtensionPoint,
  ttsEngineExtensionPoint,
  voiceHooks,
  voiceProviderExtensionPoint,
} from "./index";

describe("voice backend contract", () => {
  it("names its extension points and hooks after the plugin", () => {
    expect(voiceProviderExtensionPoint.id).toBe("voice.provider");
    expect(ttsEngineExtensionPoint.id).toBe("voice.ttsEngine");
    expect(speechToTextEngineExtensionPoint.id).toBe("voice.speechToText");
    expect(callConversationEngineExtensionPoint.id).toBe(
      "voice.callConversation",
    );
    expect(voiceHooks.callFinished.id).toBe("voice.call.finished");
  });
});

describe("open declarations", () => {
  it("matches a declared language by prefix and treats an absent declaration as any language", () => {
    expect(supportsLocale({ declared: ["en"], locale: "en-US" })).toBe(true);
    expect(supportsLocale({ declared: ["en-US"], locale: "en_us" })).toBe(true);
    expect(supportsLocale({ declared: ["en-US"], locale: "en-GB" })).toBe(
      false,
    );
    expect(supportsLocale({ declared: ["en"], locale: "de" })).toBe(false);
    expect(supportsLocale({ declared: undefined, locale: "de" })).toBe(true);
    expect(supportsLocale({ declared: [], locale: "de" })).toBe(true);
  });

  it("the call-finished hook tolerates an outcome or status a newer platform added", () => {
    const parsed = voiceHooks.callFinished.payload.safeParse({
      callId: "c",
      notificationId: null,
      providerId: "voice-sip.sip",
      outcome: "voicemail",
      status: "transferred",
    });
    expect(parsed.success).toBe(true);
  });

  it("an audio format and a platform are open strings, a kind the platform cannot unpack still validates", () => {
    expect(SpeechPlatformSchema.safeParse("darwin-arm64").success).toBe(true);
    expect(SpeechPlatformSchema.safeParse("Linux x64").success).toBe(false);
    expect(SpeechArtifactKindSchema.safeParse("zip").success).toBe(true);
    expect(currentSpeechPlatform({ platform: "win32", arch: "x64" })).toBe(
      "win32-x64",
    );
    expect(KNOWN_AUDIO_FORMATS).toContain("pcm_s16le_8k");
  });
});
