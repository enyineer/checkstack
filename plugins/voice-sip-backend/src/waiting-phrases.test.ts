import { describe, expect, it } from "bun:test";
import {
  FILLER_AFTER_MS,
  LONGER_FILLER_AFTER_MS,
} from "@checkstack/voice-common";
import {
  FILLER_ASK_GRACE_MS,
  scheduleFillers,
  type Clock,
} from "./waiting-phrases";

/** A clock that only moves when told to. */
function fakeClock() {
  let now = 0;
  const timers: Array<{ at: number; run: () => void }> = [];
  const clock: Clock = {
    now: () => now,
    after: (ms, run) => {
      const timer = { at: now + ms, run };
      timers.push(timer);
      return () => {
        const index = timers.indexOf(timer);
        if (index >= 0) timers.splice(index, 1);
      };
    },
  };
  const flush = async () => {
    for (let tick = 0; tick < 10; tick++) await Promise.resolve();
  };
  const advance = async (ms: number) => {
    const end = now + ms;
    for (;;) {
      await flush();
      const due = timers
        .filter((timer) => timer.at <= end)
        .toSorted((a, b) => a.at - b.at)[0];
      if (!due) break;
      timers.splice(timers.indexOf(due), 1);
      now = due.at;
      due.run();
    }
    now = end;
    await flush();
  };
  return { clock, advance };
}

const phrases = {
  first: ["a", "b", "c", "d"].map((text) => ({
    text,
    pcm: new TextEncoder().encode(text),
  })),
  longer: ["x", "y"].map((text) => ({
    text,
    pcm: new TextEncoder().encode(text),
  })),
};

function setup({ quietMs = 300 }: { quietMs?: number } = {}) {
  const { clock, advance } = fakeClock();
  const said: Array<{ text: string; at: number }> = [];
  const counts = { first: 0, longer: 0 };
  const schedule = () =>
    scheduleFillers({
      phrases,
      callId: "call-1",
      counts,
      quietMs,
      clock,
      say: async ({ pcm }) => {
        said.push({ text: new TextDecoder().decode(pcm), at: clock.now() });
        return true;
      },
    });
  return { schedule, advance, said, counts };
}

describe("scheduleFillers", () => {
  it("says nothing while nobody was asked", async () => {
    const { schedule, advance, said } = setup();
    schedule();
    await advance(20_000);
    expect(said).toEqual([]);
  });

  it("says a phrase one second after the caller stopped talking", async () => {
    const { schedule, advance, said } = setup({ quietMs: 300 });
    schedule().asked();
    await advance(FILLER_AFTER_MS - 300 - 1);
    expect(said).toEqual([]);
    await advance(2);
    expect(said).toHaveLength(1);
    expect(said[0]!.at).toBe(FILLER_AFTER_MS - 300);
  });

  it("waits a moment after asking when the second has already passed", async () => {
    const { schedule, advance, said } = setup({ quietMs: 900 });
    const filling = schedule();
    await advance(2000);
    filling.asked();
    await advance(FILLER_ASK_GRACE_MS - 1);
    expect(said).toEqual([]);
    await advance(2);
    expect(said).toHaveLength(1);
  });

  it("says nothing for a reply that comes sooner", async () => {
    const { schedule, advance, said } = setup();
    const filling = schedule();
    filling.asked();
    await advance(400);
    filling.cancel();
    await advance(20_000);
    expect(said).toEqual([]);
  });

  it("says one longer phrase much later, and never a third", async () => {
    const { schedule, advance, said, counts } = setup();
    schedule().asked();
    await advance(60_000);
    expect(said).toHaveLength(2);
    expect(said[1]!.at - said[0]!.at).toBe(LONGER_FILLER_AFTER_MS);
    expect(["x", "y"]).toContain(said[1]!.text);
    expect(counts).toEqual({ first: 1, longer: 1 });
  });

  it("never says the same phrase twice in a row over several answers", async () => {
    const { schedule, advance, said } = setup();
    for (let turn = 0; turn < 6; turn++) {
      const filling = schedule();
      filling.asked();
      await advance(FILLER_AFTER_MS);
      filling.cancel();
    }
    expect(said).toHaveLength(6);
    for (let index = 1; index < said.length; index++)
      expect(said[index]!.text).not.toBe(said[index - 1]!.text);
  });
});
