import { describe, expect, it } from "bun:test";
import { createPauseBuffer, createPauseStore } from "./pause-store";

describe("createPauseBuffer", () => {
  it("runs jobs immediately while live", () => {
    const ran: string[] = [];
    const buffer = createPauseBuffer<string>({
      isPaused: () => false,
      run: (job) => ran.push(job),
      keyOf: (job) => job,
    });
    buffer.submit("a");
    expect(ran).toEqual(["a"]);
  });

  it("holds deduplicated jobs while paused and releases them on flush", () => {
    const store = createPauseStore();
    const ran: string[] = [];
    const buffer = createPauseBuffer<string>({
      isPaused: store.isPaused,
      run: (job) => ran.push(job),
      keyOf: (job) => job,
    });
    store.setPaused(true);
    buffer.submit("a");
    buffer.submit("a");
    buffer.submit("b");
    expect(ran).toEqual([]);
    expect(buffer.size()).toBe(2);
    store.setPaused(false);
    buffer.flush();
    expect(ran).toEqual(["a", "b"]);
    expect(buffer.size()).toBe(0);
  });
});

describe("createPauseStore", () => {
  it("notifies only on change", () => {
    const store = createPauseStore();
    const seen: boolean[] = [];
    const unsubscribe = store.subscribe((paused) => seen.push(paused));
    store.setPaused(true);
    store.setPaused(true);
    store.setPaused(false);
    unsubscribe();
    store.setPaused(true);
    expect(seen).toEqual([true, false]);
  });
});
