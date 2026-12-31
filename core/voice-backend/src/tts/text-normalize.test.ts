import { describe, expect, it } from "bun:test";
import { cardinal, digitWords, ordinal, yearWords } from "./numbers";
import {
  normalizeNumbersAndDates,
  normalizeSpokenText,
  splitCompounds,
  timeWords,
} from "./text-normalize";

describe("number words", () => {
  it("spells cardinals, ordinals, years and digit strings", () => {
    expect(cardinal({ n: 0 })).toBe("zero");
    expect(cardinal({ n: 21 })).toBe("twenty-one");
    expect(cardinal({ n: 1204 })).toBe("one thousand two hundred four");
    expect(cardinal({ n: 2_000_001 })).toBe("two million one");
    expect(ordinal({ n: 1 })).toBe("first");
    expect(ordinal({ n: 18 })).toBe("eighteenth");
    expect(ordinal({ n: 20 })).toBe("twentieth");
    expect(ordinal({ n: 22 })).toBe("twenty-second");
    expect(yearWords({ year: 2026 })).toBe("twenty twenty-six");
    expect(yearWords({ year: 2000 })).toBe("two thousand");
    expect(yearWords({ year: 2005 })).toBe("two thousand five");
    expect(yearWords({ year: 1999 })).toBe("nineteen ninety-nine");
    expect(yearWords({ year: 1900 })).toBe("nineteen hundred");
    expect(digitWords({ digits: "0142" })).toBe("zero one four two");
  });
});

describe("dates and times", () => {
  it("reads an ISO date as words instead of gluing the digits", () => {
    expect(normalizeNumbersAndDates({ text: "Breached on 2026-12-18." })).toBe(
      "Breached on December eighteenth, twenty twenty-six.",
    );
  });

  it("reads an ISO timestamp as date and time", () => {
    expect(
      normalizeNumbersAndDates({
        text: "At 2026-12-18T09:05:00Z the check failed",
      }),
    ).toBe(
      "At December eighteenth, twenty twenty-six, at nine oh five the check failed",
    );
  });

  it("leaves an impossible date alone", () => {
    expect(normalizeNumbersAndDates({ text: "build 2026-13-45" })).toBe(
      "build 2026-13-45",
    );
  });

  it("reads clock times", () => {
    expect(timeWords({ hour: 9, minute: 5 })).toBe("nine oh five");
    expect(timeWords({ hour: 14, minute: 32 })).toBe("fourteen thirty-two");
    expect(timeWords({ hour: 23, minute: 59 })).toBe("twenty-three fifty-nine");
    expect(timeWords({ hour: 14, minute: 0 })).toBe("fourteen hundred");
    expect(timeWords({ hour: 9, minute: 0 })).toBe("nine o'clock");
    expect(timeWords({ hour: 0, minute: 0 })).toBe("midnight");
    expect(timeWords({ hour: 9, minute: 30, meridiem: "p" })).toBe(
      "nine thirty P M",
    );
    expect(
      normalizeNumbersAndDates({ text: "since 14:32 and at 09:05." }),
    ).toBe("since fourteen thirty-two and at nine oh five.");
    expect(normalizeNumbersAndDates({ text: "at 9:30 pm" })).toBe(
      "at nine thirty P M",
    );
  });

  it("does not touch ratios, decimals and thousands", () => {
    expect(
      normalizeNumbersAndDates({ text: "3.5% of 1,200 requests, ratio 3:1" }),
    ).toBe("3.5% of 1,200 requests, ratio 3:1");
  });
});

describe("phone numbers", () => {
  it("reads digit groups one digit at a time", () => {
    expect(normalizeNumbersAndDates({ text: "Call 555 0142 now" })).toBe(
      "Call five five five, zero one four two now",
    );
    expect(normalizeNumbersAndDates({ text: "Call +49 151 2345678." })).toBe(
      "Call plus four nine, one five one, two three four five six seven eight.",
    );
    expect(normalizeNumbersAndDates({ text: "Call (555) 014-2000" })).toContain(
      "five five five, zero one four",
    );
  });

  it("does not read ordinary quantities as phone numbers", () => {
    expect(
      normalizeNumbersAndDates({ text: "about 12 percent of 1200 requests" }),
    ).toBe("about 12 percent of 1200 requests");
    expect(normalizeNumbersAndDates({ text: "10-20 requests" })).toBe(
      "10-20 requests",
    );
  });
});

describe("compounds", () => {
  it("splits hyphenated and underscored words", () => {
    expect(splitCompounds({ text: "escalate to on-call at eu_west" })).toBe(
      "escalate to on call at eu west",
    );
    expect(splitCompounds({ text: "ipv6 and e-mail 2-3" })).toBe(
      "ipv6 and e mail 2-3",
    );
  });
});

describe("normalizeSpokenText", () => {
  it("fixes the cases that were misread: dates, phone numbers and hyphenated words together", () => {
    expect(
      normalizeSpokenText({
        text: "On-call at 09:05 on 2026-12-18, call 555 0142.",
      }),
    ).toBe(
      "On call at nine oh five on December eighteenth, twenty twenty six, call five five five, zero one four two.",
    );
  });
});
