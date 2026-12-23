import { describe, expect, it } from "bun:test";
import {
  CONFIRM_ACTIONS,
  actionWording,
  deleteWording,
  type ConfirmActionName,
} from "./confirmActions.logic";

const actions = Object.keys(CONFIRM_ACTIONS) as ConfirmActionName[];

describe("confirmation wording", () => {
  it("delete: the name in the title, the loss in the sentence, the type on the button", () => {
    expect(deleteWording({ type: "team", name: "Payments", loses: "Its members lose access." })).toEqual({
      title: "Delete Payments?",
      sentence: "Its members lose access. This cannot be undone.",
      button: "Delete team",
      running: "Deleting...",
      tone: "danger",
    });
  });

  it.each(actions)("%s: the button starts with the verb of the title", (action) => {
    const wording = actionWording({ action, name: "X", effect: "It happens" });
    const verb = wording.title.split(" ")[0];
    expect(wording.title).toEndWith("?");
    expect(wording.title).toContain("X");
    expect(wording.button.split(" ")[0]).toBe(verb!);
    expect(wording.running).toMatch(/^\w+ing\b.*\.\.\.$/);
    expect(wording.sentence).toBe("It happens.");
  });

  it("puts the kind of thing on the button", () => {
    expect(
      actionWording({ action: "revoke", type: "token", name: "CI", effect: "Scripts stop." }).button,
    ).toBe("Revoke token");
  });

  it("is red only for what is lost", () => {
    expect(CONFIRM_ACTIONS.replace.tone).toBe("danger");
    expect(CONFIRM_ACTIONS.takeOffline.tone).toBe("danger");
    expect(CONFIRM_ACTIONS.resolve.tone).toBe("default");
    expect(CONFIRM_ACTIONS.alertOnCall.tone).toBe("default");
  });
});
