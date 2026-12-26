import { describe, expect, it } from "bun:test";
import {
  killTrackedSubprocesses,
  trackedSubprocessCount,
  trackSubprocess,
} from "./tracked-subprocess";

function fakeProc() {
  let exit: () => void = () => {};
  const exited = new Promise<number>((resolve) => {
    exit = () => resolve(0);
  });
  let killed = 0;
  return {
    proc: { kill: () => void (killed += 1), exited },
    exit,
    killCount: () => killed,
  };
}

describe("tracked subprocesses", () => {
  it("kills children that are still running and forgets finished ones", async () => {
    const running = fakeProc();
    const finished = fakeProc();
    trackSubprocess(running.proc);
    trackSubprocess(finished.proc);
    expect(trackedSubprocessCount()).toBe(2);

    finished.exit();
    await finished.proc.exited;
    await Promise.resolve();
    expect(trackedSubprocessCount()).toBe(1);

    expect(killTrackedSubprocesses()).toBe(1);
    expect(running.killCount()).toBe(1);
    expect(finished.killCount()).toBe(0);
    // Idempotent: nothing is left to kill.
    expect(killTrackedSubprocesses()).toBe(0);
  });

  it("returns the process it was given and survives a kill that throws", () => {
    const throwing = {
      kill: () => {
        throw new Error("already dead");
      },
      exited: new Promise<number>(() => {}),
    };
    expect(trackSubprocess(throwing)).toBe(throwing);
    expect(killTrackedSubprocesses()).toBe(0);
  });
});
