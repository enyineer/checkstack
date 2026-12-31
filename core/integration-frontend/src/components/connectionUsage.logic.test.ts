import { describe, expect, it } from "bun:test";
import { connectionDeleteFacts } from "./connectionUsage.logic";

const use = (name: string) => ({ kindLabel: "Automation", name });

describe("the question before a connection is deleted", () => {
  it("says nothing about users only when it is known that there are none", () => {
    expect(
      connectionDeleteFacts({ usage: { uses: [], hiddenCount: 0, complete: true } }).loses,
    ).toBe("Its address and credentials are deleted.");
    for (const usage of [undefined, { uses: [], hiddenCount: 0, complete: false }]) {
      const { loses } = connectionDeleteFacts({ usage });
      expect(loses).toContain("could not find out");
    }
  });

  it("names what the reader may see and counts the rest", () => {
    const facts = connectionDeleteFacts({
      usage: { uses: [use("Escalate")], hiddenCount: 2, complete: true },
    });
    expect(facts.shown.map((entry) => entry.name)).toEqual(["Escalate"]);
    expect(facts.loses).toContain("1 automation and 2 more things use it and stop working.");
    expect(facts.more).toBe("And 2 more that you do not have access to.");
  });

  it("counts what uses it by kind", () => {
    const uses = [use("A"), use("B"), use("C"), { kindLabel: "On-call schedule", name: "Primary" }];
    const { loses } = connectionDeleteFacts({ usage: { uses, hiddenCount: 0, complete: true } });
    expect(loses).toContain("3 automations and 1 on-call schedule use it and stop working.");
  });

  it("says that something uses it when the reader may see none of it", () => {
    const facts = connectionDeleteFacts({ usage: { uses: [], hiddenCount: 1, complete: true } });
    expect(facts.loses).toContain("1 thing uses it and stops working.");
    expect(facts.more).toBe("You do not have access to it.");
  });

  it("cuts a long list and says how many are left", () => {
    const uses = Array.from({ length: 11 }, (_, index) => use(`Automation ${index}`));
    const facts = connectionDeleteFacts({ usage: { uses, hiddenCount: 0, complete: true } });
    expect(facts.shown).toHaveLength(8);
    expect(facts.more).toBe("And 3 more.");
  });
});
