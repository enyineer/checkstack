import { describe, expect, it } from "bun:test";
import { nextCronRun, parseCron } from "./cron";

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

describe("parseCron", () => {
  it("steps through the matches in the given time zone, across a clock change", () => {
    const runs = parseCron({
      cronPattern: "30 2 * * *",
      after: new Date("2026-10-24T12:00:00Z"),
      timezone: "Europe/Berlin",
    });
    expect([runs.next(), runs.next()].map((run) => run.toISOString())).toEqual([
      "2026-10-25T00:30:00.000Z",
      "2026-10-26T01:30:00.000Z",
    ]);
  });

  it("keeps reading the patterns people have saved", () => {
    for (const cronPattern of ["*/5 * * * *", "0 0 * * 7", "0 0 * * MON-FRI", "0 0 L * *", "0 0 * * 1#2", "@daily", "*/30 * * * * *", "0 9 1 JAN *"]) {
      expect(parseCron({ cronPattern }).next()).toBeInstanceOf(Date);
    }
  });

  it("refuses H, which would be another time on every read", () => {
    for (const cronPattern of ["H * * * *", "0 H * * *", "5,H * * * *", "H/15 * * * *"]) {
      expect(() => parseCron({ cronPattern })).toThrow("Invalid characters");
    }
    expect(parseCron({ cronPattern: "@hourly" }).next()).toBeInstanceOf(Date);
    expect(parseCron({ cronPattern: "0 0 * * THU" }).next()).toBeInstanceOf(Date);
  });
});
