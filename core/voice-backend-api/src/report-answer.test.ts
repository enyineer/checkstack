import { describe, expect, it } from "bun:test";
import { reportAnswer } from "./report-answer";

describe("reportAnswer", () => {
  it("tries again until the answer is stored", async () => {
    let attempts = 0;
    const stored = await reportAnswer({
      report: async () => {
        if (++attempts < 3) throw new Error("database");
      },
      delaysMs: [0, 0],
    });
    expect(stored).toBe(true);
    expect(attempts).toBe(3);
  });

  it("says so when it never could be stored", async () => {
    let attempts = 0;
    const stored = await reportAnswer({
      report: async () => {
        attempts++;
        throw new Error("database");
      },
      delaysMs: [0, 0],
    });
    expect(stored).toBe(false);
    expect(attempts).toBe(3);
  });
});
