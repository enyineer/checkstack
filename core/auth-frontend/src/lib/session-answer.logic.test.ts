import { describe, expect, it } from "bun:test";
import { readSessionAnswer } from "./session-answer.logic";

const session = { session: { id: "s" }, user: { id: "u", email: "a@b.c" } };
const base = { data: null, isPending: false, error: null };

describe("readSessionAnswer", () => {
  it("only a null session or a 401 says that nobody is signed in", () => {
    expect(readSessionAnswer(base)).toEqual({ kind: "answered", session: undefined });
    expect(
      readSessionAnswer({ ...base, error: { status: 401, message: "Unauthorized" } }),
    ).toEqual({ kind: "answered", session: undefined });
  });

  it("no failed request ever says that somebody is signed out", () => {
    for (const error of [
      new TypeError("Failed to fetch"),
      { status: 0, message: "" },
      ...[403, 404, 408, 429, 500, 502, 503, 504].map((status) => ({ status, message: "x" })),
    ]) {
      expect(readSessionAnswer({ ...base, error }).kind).toBe("failed");
    }
    // A proxy's page with status 200.
    expect(readSessionAnswer({ ...base, data: "<html>" }).kind).toBe("failed");
  });

  it("keeps the status, so the failure can be put into words", () => {
    const answer = readSessionAnswer({ ...base, error: { status: 503, message: "Busy" } });
    expect(answer).toMatchObject({ kind: "failed", error: { status: 503, message: "Busy" } });
  });

  it("a known session outlives a failed refetch", () => {
    expect(
      readSessionAnswer({ data: session, isPending: false, error: new Error("x") }).kind,
    ).toBe("answered");
  });

  it("waits while the request is on its way", () => {
    expect(readSessionAnswer({ ...base, isPending: true })).toEqual({ kind: "waiting" });
  });
});
