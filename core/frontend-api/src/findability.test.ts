import { describe, expect, it } from "bun:test";
import {
  emitFindabilityEvent,
  subscribeFindabilityEvents,
  type FindabilityEvent,
} from "./findability";

describe("findability event bus", () => {
  it("delivers events to subscribers until they unsubscribe", () => {
    const seen: FindabilityEvent[] = [];
    const unsubscribe = subscribeFindabilityEvents((event) => seen.push(event));
    emitFindabilityEvent({ type: "page.notFound" });
    unsubscribe();
    emitFindabilityEvent({ type: "page.emptyState" });
    expect(seen).toEqual([{ type: "page.notFound" }]);
  });

  it("is a no-op without subscribers", () => {
    expect(() => emitFindabilityEvent({ type: "page.notFound" })).not.toThrow();
  });

  it("isolates a throwing subscriber from the emitter and other subscribers", () => {
    const seen: string[] = [];
    const a = subscribeFindabilityEvents(() => {
      throw new Error("boom");
    });
    const b = subscribeFindabilityEvents((event) => seen.push(event.type));
    expect(() =>
      emitFindabilityEvent({ type: "search.selected", query: "x", resultCount: 1 }),
    ).not.toThrow();
    a();
    b();
    expect(seen).toEqual(["search.selected"]);
  });
});
