import { describe, expect, it } from "bun:test";
import { IdentityAuditActionSchema } from "@checkstack/auth-common";
import { actionWording } from "@checkstack/ui";
import {
  accountHistorySentence,
  decidableRequestIds,
  decisionToastText,
  linkAccountsQuestion,
} from "./link-requests.logic";

describe("decidableRequestIds", () => {
  it("drops expired, decided and unselected requests", () => {
    const requests = [
      { id: "a", status: "pending", expired: false },
      { id: "b", status: "pending", expired: true },
      { id: "c", status: "approved", expired: false },
      { id: "d", status: "pending", expired: false },
    ];
    expect(
      decidableRequestIds({ requests, selectedIds: new Set(["a", "b", "c"]) }),
    ).toEqual(["a"]);
  });
});

describe("decisionToastText", () => {
  it("summarizes approved, denied and skipped requests", () => {
    expect(
      decisionToastText({
        results: [
          { outcome: "approved" },
          { outcome: "approved" },
          { outcome: "expired" },
        ],
      }),
    ).toBe(
      "2 approved, 1 skipped (expired, already decided, already connected elsewhere or the user has more access than you).",
    );
    expect(decisionToastText({ results: [{ outcome: "denied" }] })).toBe(
      "1 denied.",
    );
    expect(decisionToastText({ results: [] })).toBe("Nothing to decide.");
  });
});

describe("linkAccountsQuestion", () => {
  it.each([[1], [3]])("asks to link accounts with a normal button (%d)", (count) => {
    const wording = actionWording(linkAccountsQuestion({ count }));
    expect(wording.button).toBe("Link accounts");
    expect(wording.tone).not.toBe("danger");
    expect(wording.sentence).toContain("a matching email is not proof");
  });
});

describe("accountHistorySentence", () => {
  it("names who did what to whom, for every kind of event", () => {
    expect(
      accountHistorySentence({
        action: "email-marked-verified",
        actorName: "Alex Rivera",
        targetName: "Omar Said",
      }),
    ).toBe("Alex Rivera confirmed the email of Omar Said");
    for (const action of IdentityAuditActionSchema.options) {
      const sentence = accountHistorySentence({ action, actorName: "Alex", targetName: undefined });
      expect(sentence).toMatch(/^(Alex|a deleted user|Checkstack) /);
    }
  });
});
