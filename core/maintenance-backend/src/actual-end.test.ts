import { describe, expect, it } from "bun:test";
import type { MaintenanceStatus } from "@checkstack/maintenance-common";
import { actualEndOf } from "./actual-end";

const at = (hour: number, minute = 0) => new Date(Date.UTC(2026, 5, 1, hour, minute));
const endAt = at(14);
const entry = (statusChange: MaintenanceStatus, createdAt: Date) => ({
  statusChange,
  createdAt,
});

describe("actualEndOf", () => {
  it("is the moment an early close was recorded", () => {
    expect(
      actualEndOf({
        endAt,
        statusEntries: [entry("in_progress", at(10)), entry("completed", at(10, 20))],
      }),
    ).toEqual(at(10, 20));
  });

  it("is the first close, not a later repeat", () => {
    expect(
      actualEndOf({
        endAt,
        statusEntries: [entry("completed", at(10, 20)), entry("completed", at(13))],
      }),
    ).toEqual(at(10, 20));
  });

  it("is the last close of a window that was reopened", () => {
    expect(
      actualEndOf({
        endAt,
        statusEntries: [
          entry("completed", at(10, 20)),
          entry("scheduled", at(11)),
          entry("completed", at(13)),
        ],
      }),
    ).toEqual(at(13));
  });

  it("is the planned end when it was closed after it, or by nobody", () => {
    expect(
      actualEndOf({ endAt, statusEntries: [entry("completed", at(14, 1))] }),
    ).toEqual(endAt);
    expect(actualEndOf({ endAt, statusEntries: [] })).toEqual(endAt);
  });
});
