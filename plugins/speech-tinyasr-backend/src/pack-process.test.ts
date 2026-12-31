import { describe, expect, it } from "bun:test";
import { createPackPool, startPackProcess } from "./pack-process";
import { fakeProgram } from "./test-support";

const paths = { modelPath: "/p/fr-de.tzf", vadPath: "/p/vad.onnx" };
const open = { live: true, language: "de", hints: "" };

describe("a pack process", () => {
  it("runs several recognitions at once and keeps them apart", async () => {
    const program = fakeProgram({
      answer: ({ session }) => JSON.stringify([session.audio[0]]),
    });
    const process = startPackProcess({
      command: "x",
      ...paths,
      spawn: program.spawn,
    });
    expect(await process.ready).toEqual(["de", "fr"]);
    const one = process.open(open);
    const two = process.open({ ...open, language: "fr" });
    expect(process.sessions).toBe(2);
    two.audio({ pcm16k: new Uint8Array([2, 0]) });
    one.audio({ pcm16k: new Uint8Array([1, 0]) });
    expect(await Promise.all([two.finish(), one.finish()])).toEqual([
      "[2]",
      "[1]",
    ]);
    expect(process.sessions).toBe(0);
    process.stop();
  });

  it("fails every open recognition when the program crashes", async () => {
    const program = fakeProgram();
    const process = startPackProcess({
      command: "x",
      ...paths,
      spawn: program.spawn,
    });
    await process.ready;
    const session = process.open(open);
    program.processes[0]!.crash();
    await expect(session.finish()).rejects.toThrow("stopped");
    expect(process.alive).toBe(false);
    expect(() => process.open(open)).toThrow("stopped");
  });

  it("gives up on a program that never loads", async () => {
    const program = fakeProgram({ ready: false });
    const process = startPackProcess({
      command: "x",
      ...paths,
      spawn: program.spawn,
      readyTimeoutMs: 5,
    });
    await expect(process.ready).rejects.toThrow("in time");
    expect(program.processes[0]!.killed).toBe(true);
  });

  it("aborting ends only that recognition", async () => {
    const program = fakeProgram();
    const process = startPackProcess({
      command: "x",
      ...paths,
      spawn: program.spawn,
    });
    await process.ready;
    const one = process.open(open);
    const two = process.open(open);
    one.abort();
    one.abort();
    expect(process.sessions).toBe(1);
    expect(await two.finish()).toBe("[]");
    expect(program.processes[0]!.sessions.get(1)?.ended).toBe("abort");
    process.stop();
  });
});

describe("the pool", () => {
  const pool = (overrides: { idleMs?: number; maxPacks?: number } = {}) => {
    const program = fakeProgram();
    return {
      program,
      pool: createPackPool({
        command: () => "x",
        spawn: program.spawn,
        ...overrides,
      }),
    };
  };

  it("keeps one warm process per pack and starts a new one after a crash", async () => {
    const { program, pool: packs } = pool();
    const first = packs.get(paths);
    expect(packs.get(paths)).toBe(first);
    await first.ready;
    program.processes[0]!.crash();
    await Bun.sleep(1);
    const second = packs.get(paths);
    expect(second).not.toBe(first);
    expect(await second.ready).toEqual(["de", "fr"]);
    expect(program.processes).toHaveLength(2);
    packs.stopAll();
  });

  it("unloads a pack that was not used for a while, never one in use", async () => {
    const { program, pool: packs } = pool({ idleMs: 10 });
    const process = packs.get(paths);
    await process.ready;
    const session = process.open(open);
    await Bun.sleep(30);
    expect(packs.size).toBe(1);
    await session.finish();
    await Bun.sleep(30);
    expect(packs.size).toBe(0);
    expect(program.processes[0]!.killed).toBe(true);
  });

  it("limits how many packs are loaded, dropping the longest unused one", async () => {
    const { program, pool: packs } = pool({ maxPacks: 2 });
    const busy = packs.get({ ...paths, modelPath: "a" });
    busy.open(open);
    packs.get({ ...paths, modelPath: "b" });
    packs.get({ ...paths, modelPath: "c" });
    expect(packs.size).toBe(2);
    expect(
      program.processes.filter((p) => p.killed).map((p) => p.modelPath),
    ).toEqual(["b"]);
    packs.get({ ...paths, modelPath: "c" }).open(open);
    expect(() => packs.get({ ...paths, modelPath: "d" })).toThrow("busy");
    packs.stopAll();
  });
});
