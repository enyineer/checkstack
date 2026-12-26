import { describe, it, expect } from "bun:test";
import {
  isThreadCollapsed,
  markThreadsRead,
  timelineTruncationNote,
} from "./threads.logic";

const n = (isRead: boolean) => ({ isRead });
const thread = (key: string) => ({
  key,
  unreadCount: 2,
  representative: n(false),
  notifications: [n(false), n(false)],
});

describe("thread helpers", () => {
  it("collapses only multi-notification threads", () => {
    expect(isThreadCollapsed({ thread: { count: 1 } })).toBe(false);
    expect(isThreadCollapsed({ thread: { count: 2 } })).toBe(true);
  });

  it("notes hidden members when the timeline is capped", () => {
    const members = Array.from({ length: 25 }, () => ({}) as never);
    expect(timelineTruncationNote({ thread: { count: 25, notifications: members } })).toBeUndefined();
    expect(timelineTruncationNote({ thread: { count: 140, notifications: members } })).toBe(
      "115 older updates are not shown.",
    );
    expect(timelineTruncationNote({ thread: { count: 26, notifications: members } })).toBe(
      "1 older update is not shown.",
    );
  });

  it("marks one thread read, leaving others untouched", () => {
    const result = markThreadsRead({ items: [thread("a"), thread("b")], threadKey: "a" });
    expect(result[0]!.unreadCount).toBe(0);
    expect(result[0]!.representative.isRead).toBe(true);
    expect(result[0]!.notifications.every((x) => x.isRead)).toBe(true);
    expect(result[1]!.unreadCount).toBe(2);
    expect(result[1]!.representative.isRead).toBe(false);
  });

  it("marks every thread read when no key is given", () => {
    const result = markThreadsRead({ items: [thread("a"), thread("b")] });
    expect(result.every((t) => t.unreadCount === 0)).toBe(true);
  });
});
