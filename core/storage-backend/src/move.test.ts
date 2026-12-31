import { describe, expect, it } from "bun:test";
import {
  startMove,
  runMove,
  resumeStaleMoves,
  MOVE_STALE_MS,
  type MoveDeps,
} from "./move";
import { createHarness, payload } from "./test-support/harness";
import { createMemoryAdapter, memoryAdapterId } from "./test-support/memory";

const LOCAL = memoryAdapterId({ id: "local" });
const S3 = memoryAdapterId({ id: "s3" });
import { createMemoryMoveStore } from "./test-support/memory-stores";

async function setup({ now }: { now?: () => number } = {}) {
  const local = createMemoryAdapter({ id: "local" });
  const s3 = createMemoryAdapter({ id: "s3" });
  const harness = createHarness({ adapters: [local.adapter, s3.adapter] });
  harness.service.registerNamespace({
    id: "storage-models", label: "Test title",
    sizeClass: "large",
    description: "storage-models",
  });
  const moves = createMemoryMoveStore(now ? { now } : {});
  const queued: { sizeClass: "small" | "large"; nonce: string }[] = [];
  const deps: MoveDeps = {
    namespaces: harness.namespaces,
    configs: harness.configs,
    index: harness.index,
    moves,
    connect: harness.connect,
    enqueue: async (job) => {
      queued.push(job);
    },
    logger: { debug() {}, warn() {}, error() {} },
  };
  await harness.configs.save({ adapterId: LOCAL, input: {} });
  await harness.configs.save({ adapterId: S3, input: {} });
  await harness.configs.select({ sizeClass: "large", adapterId: LOCAL });
  return { ...harness, local, s3, moves, deps, queued };
}

async function store({
  service,
  text,
}: {
  service: { put: Function };
  text: string;
}) {
  const data = payload({ text });
  await service.put({
    namespace: "storage-models",
    sha256: data.sha256,
    size: data.size,
    body: data.stream(),
  });
  return data;
}

describe("moving objects between adapters", () => {
  it("copies every object, flips the index, removes the old copy and reports progress", async () => {
    const t = await setup();
    const a = await store({ service: t.service, text: "model-a" });
    const b = await store({ service: t.service, text: "model-b" });
    expect(t.local.store.objects.size).toBe(2);

    await t.configs.select({ sizeClass: "large", adapterId: S3 });
    const started = await startMove({ deps: t.deps, sizeClass: "large" });
    expect(started.started).toBe(true);
    expect(started.state.total).toBe(2);
    expect(t.queued).toHaveLength(1);

    await runMove({ deps: t.deps, sizeClass: "large" });
    const done = await t.moves.get({ sizeClass: "large" });
    expect(done.status).toBe("completed");
    expect(done.moved).toBe(2);
    expect(t.s3.store.objects.size).toBe(2);
    expect(t.local.store.objects.size).toBe(0);
    expect(
      (await t.service.head({ namespace: "storage-models", sha256: a.sha256 }))
        ?.adapterId,
    ).toBe(S3);
    const read = await t.service.getBytes({
      namespace: "storage-models",
      sha256: b.sha256,
      maxBytes: 100,
    });
    expect(new TextDecoder().decode(read)).toBe("model-b");
  });

  it("reads stay correct at every moment: an unmoved object is read from its old adapter", async () => {
    const t = await setup();
    const a = await store({ service: t.service, text: "still-here" });
    await t.configs.select({ sizeClass: "large", adapterId: S3 });
    const read = await t.service.getBytes({
      namespace: "storage-models",
      sha256: a.sha256,
      maxBytes: 100,
    });
    expect(new TextDecoder().decode(read)).toBe("still-here");
    const fresh = await store({ service: t.service, text: "new-object" });
    expect(
      (
        await t.service.head({
          namespace: "storage-models",
          sha256: fresh.sha256,
        })
      )?.adapterId,
    ).toBe(S3);
  });

  it("refuses to start a second move while one runs, and when nothing is left to move", async () => {
    const t = await setup();
    await store({ service: t.service, text: "x" });
    await t.configs.select({ sizeClass: "large", adapterId: S3 });
    expect(
      (await startMove({ deps: t.deps, sizeClass: "large" })).started,
    ).toBe(true);
    const again = await startMove({ deps: t.deps, sizeClass: "large" });
    expect(again.started).toBe(false);
    expect(again.reason).toContain("already running");
    await runMove({ deps: t.deps, sizeClass: "large" });
    const none = await startMove({ deps: t.deps, sizeClass: "large" });
    expect(none.started).toBe(false);
    expect(none.reason).toContain("already in the chosen place");
  });

  it("fails the move and keeps the old copy when the target stores damaged bytes", async () => {
    const t = await setup();
    const a = await store({ service: t.service, text: "precious" });
    await t.configs.select({ sizeClass: "large", adapterId: S3 });
    // The source returns bytes that do not match the recorded SHA-256.
    t.local.store.objects.set(
      `storage-models/${a.sha256}`,
      new TextEncoder().encode("corrupt!"),
    );
    await startMove({ deps: t.deps, sizeClass: "large" });
    await runMove({ deps: t.deps, sizeClass: "large" });
    const state = await t.moves.get({ sizeClass: "large" });
    expect(state.status).toBe("error");
    expect(t.s3.store.objects.size).toBe(0);
    expect(
      (await t.service.head({ namespace: "storage-models", sha256: a.sha256 }))
        ?.adapterId,
    ).toBe(LOCAL);
  });

  it("resumes a crashed move exactly once and finishes the remaining objects", async () => {
    let clock = 1_000_000;
    const t = await setup({ now: () => clock });
    await store({ service: t.service, text: "one" });
    await store({ service: t.service, text: "two" });
    await t.configs.select({ sizeClass: "large", adapterId: S3 });
    await startMove({ deps: t.deps, sizeClass: "large" });
    // The pod dies before running the job: the heartbeat goes stale.
    clock += MOVE_STALE_MS + 1;
    expect(await resumeStaleMoves({ deps: t.deps })).toBe(1);
    expect(await resumeStaleMoves({ deps: t.deps })).toBe(0);
    expect(t.queued).toHaveLength(2);
    await runMove({ deps: t.deps, sizeClass: "large" });
    expect((await t.moves.get({ sizeClass: "large" })).status).toBe(
      "completed",
    );
    expect(t.s3.store.objects.size).toBe(2);
  });
});

describe("moving objects their adapter lost", () => {
  it("skips them, moves the rest and names them in the report", async () => {
    const t = await setup();
    const lost = await store({ service: t.service, text: "lost" });
    const kept = await store({ service: t.service, text: "kept" });
    for (const key of [...t.local.store.objects.keys()]) {
      if (key.includes(lost.sha256)) t.local.store.objects.delete(key);
    }
    await t.configs.select({ sizeClass: "large", adapterId: S3 });
    await startMove({ deps: t.deps, sizeClass: "large" });
    await runMove({ deps: t.deps, sizeClass: "large" });

    const done = await t.moves.get({ sizeClass: "large" });
    expect(done.status).toBe("completed");
    expect(done.moved).toBe(1);
    expect(done.missing).toBe(1);
    expect(done.missingObjects).toEqual([`storage-models/${lost.sha256}`]);
    expect(
      (await t.service.head({ namespace: "storage-models", sha256: kept.sha256 }))
        ?.adapterId,
    ).toBe(S3);
  });
});
