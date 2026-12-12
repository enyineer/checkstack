import { describe, expect, it } from "bun:test";
import { reportCaughtError, subscribeCaughtErrors } from "./caught-errors";

describe("caught errors", () => {
  it("delivers a reported error to subscribers until they unsubscribe", () => {
    const seen: unknown[] = [];
    const unsubscribe = subscribeCaughtErrors((error) => seen.push(error));
    const error = new Error("boom");
    reportCaughtError({ error });
    unsubscribe();
    reportCaughtError({ error: new Error("later") });
    expect(seen).toEqual([error]);
  });

  it("is a no-op without subscribers and survives a throwing one", () => {
    expect(() => reportCaughtError({ error: "x" })).not.toThrow();
    const seen: unknown[] = [];
    const a = subscribeCaughtErrors(() => {
      throw new Error("bad subscriber");
    });
    const b = subscribeCaughtErrors((error) => seen.push(error));
    expect(() => reportCaughtError({ error: 1 })).not.toThrow();
    expect(seen).toEqual([1]);
    a();
    b();
  });
});
