import { describe, expect, it } from "bun:test";
import { fateOfRow } from "./outbox";

const now = new Date("2026-03-10T12:00:00Z");
const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000);
const DAY = 24 * 60;

const fate = ({
  message = "opened",
  age,
  state = "open",
  lastBad = age,
  attempts = 1,
}: {
  message?: "opened" | "recovered" | null;
  age: number;
  state?: string;
  lastBad?: number;
  attempts?: number;
}) =>
  fateOfRow({
    row: { message, createdAt: ago(age), attempts },
    problem: { state, lastBadAt: ago(lastBad) },
    now,
  });

describe("a problem message that waited", () => {
  it("is sent while it is news", () => {
    expect(fate({ age: 20 })).toBe("send");
    expect(fate({ age: 20, state: "closed" })).toBe("send");
  });

  it("is dropped when the problem is long over", () => {
    expect(fate({ age: 14 * DAY, state: "closed" })).toBe("drop");
  });

  it("is sent, however old, when the problem is still reported: nobody may miss an outage that goes on", () => {
    expect(fate({ age: 14 * DAY, lastBad: 1 })).toBe("send");
  });

  it("waits for the first fresh report after a downtime, and not forever", () => {
    expect(fate({ age: 14 * DAY })).toBe("defer");
    expect(fate({ age: 14 * DAY, attempts: 7 })).toBe("drop");
  });

  it("says that it is over for a day: people were told it was not", () => {
    expect(fate({ message: "recovered", age: 5 * 60, state: "closed" })).toBe("send");
    expect(fate({ message: "recovered", age: 2 * DAY, state: "closed" })).toBe("drop");
  });

  it("treats a silent row alike, its trigger is what matters then", () => {
    expect(fate({ message: null, age: 14 * DAY, state: "closed" })).toBe("drop");
  });
});
