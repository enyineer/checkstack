import { describe, expect, it } from "bun:test";
import type { CallConversationEngine } from "@checkstack/voice-backend-api";
import { previewComposedText } from "./compose";

const engine = (
  compose: CallConversationEngine["compose"],
): CallConversationEngine => ({
  id: "fake",
  label: "Fake",
  isAvailable: async () => true,
  listConnections: async () => [],
  compose,
  respond: async () => ({ kind: "none" }),
});

describe("previewComposedText", () => {
  it("says why nothing was written and writes in the asked language", async () => {
    const locales: string[] = [];
    const preview = await previewComposedText({
      engine: engine(async ({ locale }) => {
        locales.push(locale);
        return { text: "", reason: "cut-off" };
      }),
      connectionId: "c",
      instruction: "x",
      fallback: "Der Webshop ist nicht erreichbar.",
      maxWords: 20,
      variables: {},
      locale: "de",
      calleeUserId: "alice",
    });
    expect(locales).toEqual(["de"]);
    expect(preview).toEqual({
      text: "Der Webshop ist nicht erreichbar.",
      usedFallback: true,
      reason:
        "The assistant wrote nothing usable: its reply was cut off at the length limit.",
    });
  });
});
