import { describe, expect, it } from "bun:test";
import {
  ACTION_KINDS,
  ActionConfigSchema,
  VOICE_NODE_PORTS,
  VOICE_NODE_STATIC,
} from "./voice-nodes";

describe("the outcome cards (voice.action)", () => {
  it("are terminal: no outputs", () => {
    expect(VOICE_NODE_PORTS.action).toEqual([]);
  });

  it("offer Acknowledge, Escalate and Decline as distinct cards in the palette", () => {
    expect(ACTION_KINDS).toEqual(["acknowledge", "escalate", "decline"]);
    const variants = VOICE_NODE_STATIC.action.variants;
    expect(variants.map((v) => v.key)).toEqual([
      "acknowledge",
      "escalate",
      "decline",
    ]);
    expect(variants.map((v) => v.config.action)).toEqual([...ACTION_KINDS]);
  });

  it("carry only a decision and a confirmation: behaviour is not a setting", () => {
    expect(
      ActionConfigSchema.parse({
        action: "escalate",
        confirm: { en: "Escalating." },
      }),
    ).toEqual({ action: "escalate", confirm: { en: "Escalating." } });
    expect(ActionConfigSchema.safeParse({ action: "retry" }).success).toBe(
      false,
    );
  });
});
