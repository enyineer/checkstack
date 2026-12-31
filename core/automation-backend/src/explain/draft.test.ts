import { describe, expect, it } from "bun:test";
import { ExplanationItemSchema, explain } from "@checkstack/automation-common";
import { finishItem } from "./draft";

const at = new Date("2026-12-22T14:44:00Z");

describe("finishItem", () => {
  it("answers with a string for any client, and with the moments for a browser", () => {
    const item = finishItem({
      kind: "condition",
      tone: "ok",
      title: "The conditions hold",
      detail: explain`Checked at ${at}.`,
      clauses: [{ expression: "After 08:00", detail: explain`It was ${at}` }],
    });
    expect(item.detail).toBe("Checked at Dec 22, 2026, 2:44:00 PM UTC.");
    expect(item.detailParts).toEqual(["Checked at ", { time: at }, "."]);
    expect(item.clauses?.[0]?.detail).toBe("It was Dec 22, 2026, 2:44:00 PM UTC");
    expect(item).not.toHaveProperty("titleParts");
    expect(ExplanationItemSchema.safeParse(item).success).toBe(true);
  });
});
