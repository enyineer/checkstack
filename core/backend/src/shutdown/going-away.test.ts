import { describe, expect, it } from "bun:test";
import { closeSocketsGoingAway, WS_CLOSE_GOING_AWAY } from "./going-away";

describe("closeSocketsGoingAway", () => {
  it("closes every socket with 1001 and a reason", () => {
    const frames: Array<[number | undefined, string | undefined]> = [];
    const socket = {
      close: (code?: number, reason?: string) => void frames.push([code, reason]),
    };
    const count = closeSocketsGoingAway({ sockets: new Set([socket, socket]) });
    expect(count).toBe(1);
    expect(frames).toEqual([[WS_CLOSE_GOING_AWAY, "Server shutting down"]]);
    expect(WS_CLOSE_GOING_AWAY).toBe(1001);
  });

  it("skips a socket that throws and still closes the rest", () => {
    const closed: string[] = [];
    const count = closeSocketsGoingAway({
      sockets: [
        {
          close: () => {
            throw new Error("already closing");
          },
        },
        { close: () => void closed.push("b") },
      ],
    });
    expect(count).toBe(1);
    expect(closed).toEqual(["b"]);
  });

  it("tolerates sockets removed from the set while closing", () => {
    const sockets = new Set<{ close: () => void }>();
    const a = { close: () => void sockets.delete(a) };
    const b = { close: () => void sockets.delete(b) };
    sockets.add(a);
    sockets.add(b);
    expect(closeSocketsGoingAway({ sockets })).toBe(2);
    expect(sockets.size).toBe(0);
  });
});
