import { describe, expect, it } from "bun:test";
import { chatLinkResultMessage, isCompleteChatLinkCode } from "./chatLink.logic";

describe("isCompleteChatLinkCode", () => {
  it("accepts six digits with the separators people type", () => {
    expect(isCompleteChatLinkCode({ code: "482913" })).toBe(true);
    expect(isCompleteChatLinkCode({ code: "482 913" })).toBe(true);
    expect(isCompleteChatLinkCode({ code: "482-913" })).toBe(true);
  });

  it("rejects anything else", () => {
    expect(isCompleteChatLinkCode({ code: "48291" })).toBe(false);
    expect(isCompleteChatLinkCode({ code: "4829134" })).toBe(false);
    expect(isCompleteChatLinkCode({ code: "abcdef" })).toBe(false);
  });
});

describe("chatLinkResultMessage", () => {
  it("explains every failed outcome and nothing on success", () => {
    expect(chatLinkResultMessage({ result: { status: "linked" } })).toBeUndefined();
    expect(
      chatLinkResultMessage({ result: { status: "wrong-code", attemptsLeft: 3 } }),
    ).toBe("That code is not right. 3 tries left.");
    expect(
      chatLinkResultMessage({ result: { status: "wrong-code", attemptsLeft: 1 } }),
    ).toBe("That code is not right. 1 try left.");
    for (const status of [
      "locked",
      "other-user",
      "linked-to-other-user",
      "expired",
    ] as const) {
      expect(chatLinkResultMessage({ result: { status } })).toBeString();
    }
  });
});
