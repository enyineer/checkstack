import { describe, expect, it } from "bun:test";
import {
  annotateInstants,
  currentTimeLine,
  findUnfoundedClockTime,
} from "./instants";

const now = new Date("2026-12-31T12:51:38Z"); // a Thursday

const at = (value: unknown, timeZone?: string) =>
  annotateInstants({ value, now, timeZone });

describe("annotateInstants", () => {
  it("adds the age and the person's local time", () => {
    expect(at({ since: "2026-12-31T10:51:38Z" }, "Europe/Berlin")).toEqual({
      since: "2026-12-31T10:51:38Z (about 2 hours ago, 11:51 today local time)",
    });
  });

  it("adds only the age when the zone is unknown or not one", () => {
    const age = "2026-12-31T10:51:38Z (about 2 hours ago)";
    expect(at("2026-12-31T10:51:38Z")).toBe(age);
    expect(at("2026-12-31T10:51:38Z", "Mars/Olympus")).toBe(age);
  });

  it.each([
    ["2026-12-30T22:30:00Z", "23:30 yesterday"],
    ["2026-12-29T10:00:00Z", "11:00 on Tuesday"],
    ["2026-11-03T10:00:00Z", "11:00 on 3 November"],
    ["2025-11-03T10:00:00Z", "11:00 on 3 November 2025"],
    ["2027-01-01T08:00:00Z", "09:00 tomorrow"],
  ])("names the day of %s", (instant, local) => {
    expect(at(instant, "Europe/Berlin")).toContain(`${local} local time)`);
  });

  it("follows daylight saving time", () => {
    const summer = annotateInstants({
      value: "2026-07-01T10:00:00Z",
      now: new Date("2026-07-01T11:00:00Z"),
      timeZone: "Europe/Berlin",
    });
    expect(summer).toContain("12:00 today local time");
    expect(at("2026-12-31T10:00:00Z", "Europe/Berlin")).toContain("11:00 today");
  });

  it.each([
    [new Date(now.getTime() - 20_000).toISOString(), "just now"],
    ["2026-12-31T12:50:00Z", "about 2 minutes ago"],
    ["2026-12-31T11:51:00Z", "about 1 hour ago"],
    ["2026-12-26T12:00:00Z", "about 5 days ago"],
    ["2026-12-31T15:51:38+00:00", "in about 3 hours"],
    ["2026-12-31T13:51:38.123+02:00", "about 1 hour ago"],
  ])("words the age of %s", (instant, age) => {
    expect(at(instant)).toBe(`${instant} (${age})`);
  });

  it("annotates dates, nested in lists and objects", () => {
    expect(at({ items: [{ at: new Date("2026-12-31T10:51:38Z") }] })).toEqual({
      items: [{ at: "2026-12-31T10:51:38.000Z (about 2 hours ago)" }],
    });
  });

  it.each([
    "2026-12-31",
    "2026-12-31 10:51:38",
    "2026-12-31T10:51:38",
    "2026-13-40T10:51:38Z",
    "started 2026-12-31T10:51:38Z",
    "10:51",
    "",
  ])("leaves %j alone, it is not an instant", (text) => {
    expect(at({ text, n: 5, b: true, z: null }, "Europe/Berlin")).toEqual({
      text,
      n: 5,
      b: true,
      z: null,
    });
  });

  it("annotates a bounded number of instants", () => {
    const many = Array.from({ length: 500 }, () => "2026-12-31T10:51:38Z");
    const out = at(many);
    expect(JSON.stringify(out).split("ago").length - 1).toBe(100);
  });
});

describe("currentTimeLine", () => {
  it("tells the local time when the zone is known", () => {
    expect(currentTimeLine({ now, timeZone: "Europe/Berlin" })).toBe(
      "It is now 2026-12-31T12:51:38Z (UTC). The person on the call is in Europe/Berlin, where it is 13:51 on Thursday 31 December.",
    );
  });

  it("says the zone is unknown, so no clock time may be named", () => {
    const line = currentTimeLine({ now });
    expect(line).toContain("2026-12-31T12:51:38Z (UTC)");
    expect(line).toContain("not known");
  });
});

describe("findUnfoundedClockTime", () => {
  const find = (text: string, given = "") => findUnfoundedClockTime({ text, given });

  it.each([
    ["Es hat etwa gegen 19 Uhr gestern angefangen.", "19 Uhr"],
    ["Das war um 19:20 Uhr.", "19:20"],
    ["Das war gegen neunzehn Uhr.", "neunzehn Uhr"],
    ["Seit Viertel vor eins.", "Viertel vor eins"],
    ["Es begann um halb drei.", "halb drei"],
    ["It started at 7 pm.", "7 pm"],
    ["It started around seven o'clock.", "seven o'clock"],
    ["It started at half past two.", "half past two"],
  ])("finds the time in %p", (text, found) => {
    expect(find(text)).toBe(found);
  });

  it.each([
    ["Seit etwa fünf Stunden, bei 140 Millisekunden statt 8."],
    ["Das System läuft rund um die Uhr."],
    ["Um wie viel Uhr, weiß ich leider nicht."],
    ["In UTC ist es 16:20 Uhr."],
    ["It has been failing for about 21 hours, am I clear?"],
    ["Two of three checks fail with status 503."],
  ])("leaves %p alone", (text) => {
    expect(find(text)).toBeUndefined();
  });

  it("lets a time be repeated that the call itself said", () => {
    expect(find("Das Backup um 02:00 ist fehlgeschlagen.", "Backup 02:00 failed")).toBeUndefined();
    expect(find("Das Backup um 03:00 ist fehlgeschlagen.", "Backup 02:00 failed")).toBe("03:00");
  });
});
