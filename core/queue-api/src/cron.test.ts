import { describe, expect, it } from "bun:test";
import { nextCronRun } from "./cron";

describe("nextCronRun", () => {
  it("is the next match strictly after the given time", () => {
    const at = new Date(2026, 0, 1, 3, 0, 0);
    expect(nextCronRun({ cronPattern: "0 3 * * *", after: at })).toEqual(
      new Date(2026, 0, 2, 3, 0, 0),
    );
    expect(
      nextCronRun({
        cronPattern: "0 3 * * *",
        after: new Date(at.getTime() - 1000),
      }),
    ).toEqual(at);
  });

  it("refuses a pattern that does not parse", () => {
    expect(() => nextCronRun({ cronPattern: "not a pattern" })).toThrow();
  });
});
