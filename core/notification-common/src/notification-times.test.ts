import { describe, expect, it } from "bun:test";
import { bodyWithTimes, formatNotificationTime } from "./notification-times";

const now = new Date("2026-12-20T10:00:00Z");
const times = [
  { label: "When", start: "2026-12-22T13:00:00.000Z", end: "2026-12-22T14:00:00.000Z" },
];

describe("formatNotificationTime", () => {
  it("writes the recipient's zone and names it", () => {
    expect(formatNotificationTime({ time: times[0]!, timeZone: "Europe/Berlin", now })).toBe(
      "Dec 22, 2:00 PM to 3:00 PM (Europe/Berlin)",
    );
    expect(formatNotificationTime({ time: times[0]!, timeZone: "UTC", now })).toBe(
      "Dec 22, 1:00 PM to 2:00 PM UTC",
    );
  });

  it("names the second day when the range crosses midnight in that zone", () => {
    const time = { start: "2026-12-22T21:00:00Z", end: "2026-12-22T23:30:00Z" };
    expect(formatNotificationTime({ time, timeZone: "UTC", now })).toBe(
      "Dec 22, 9:00 PM to 11:30 PM UTC",
    );
    expect(formatNotificationTime({ time, timeZone: "Europe/Berlin", now })).toBe(
      "Dec 22, 10:00 PM to Dec 23, 12:30 AM (Europe/Berlin)",
    );
  });

  it("writes the year when it is another one, and takes a single moment", () => {
    expect(
      formatNotificationTime({ time: { start: "2027-01-05T08:00:00Z" }, timeZone: "UTC", now }),
    ).toBe("Jan 5, 2027, 8:00 AM UTC");
  });
});

describe("bodyWithTimes", () => {
  it("puts the time on its own line after what happened", () => {
    expect(
      bodyWithTimes({
        body: "Maintenance has been scheduled.\n\nExpect a short outage.",
        details: { times },
        timeZone: "UTC",
        now,
      }),
    ).toBe(
      "Maintenance has been scheduled.\n\n**When:** Dec 22, 1:00 PM to 2:00 PM UTC\n\nExpect a short outage.",
    );
  });

  it("leaves a body without times alone", () => {
    expect(bodyWithTimes({ body: "Hello", details: undefined, timeZone: "UTC", now })).toBe("Hello");
    expect(
      bodyWithTimes({ body: undefined, details: {}, timeZone: "UTC", now }),
    ).toBeUndefined();
  });
});
