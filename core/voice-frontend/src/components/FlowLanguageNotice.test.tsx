import { describe, expect, it } from "bun:test";
import type { VoiceStatus } from "@checkstack/voice-common";
import { missingForLanguage } from "./FlowLanguageNotice";

const status = (
  change: Partial<VoiceStatus> = {},
): Pick<
  VoiceStatus,
  "languages" | "activeProviderId" | "activeProviderUsesPlatformSpeech"
> => ({
  activeProviderId: "sip",
  activeProviderUsesPlatformSpeech: true,
  languages: [
    { language: "en", voice: true, recognition: true },
    { language: "de", voice: false, recognition: false },
  ],
  ...change,
});

describe("what a flow's language is missing", () => {
  it("needs a German voice, and recognition only when the flow listens", () => {
    expect(
      missingForLanguage({ status: status(), language: "de", listens: false }),
    ).toEqual({ voice: true, recognition: false });
    expect(
      missingForLanguage({ status: status(), language: "de", listens: true }),
    ).toEqual({ voice: true, recognition: true });
  });

  it("says nothing for English or for a provider that speaks itself", () => {
    const nothing = { voice: false, recognition: false };
    expect(
      missingForLanguage({ status: status(), language: "en", listens: true }),
    ).toEqual(nothing);
    expect(
      missingForLanguage({
        status: status({
          activeProviderId: "twilio",
          activeProviderUsesPlatformSpeech: false,
        }),
        language: "de",
        listens: true,
      }),
    ).toEqual(nothing);
  });
});
