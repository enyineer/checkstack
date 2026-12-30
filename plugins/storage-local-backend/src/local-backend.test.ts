import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  StorageIntegrityError,
  bytesToStream,
  sha256Hex,
  streamToBytes,
} from "@checkstack/storage-backend-api";
import { createLocalBackend, hashFile, objectPath } from "./local-backend";

let root: string;
beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "checkstack-storage-local-"));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const text = (value: string) => {
  const bytes = new TextEncoder().encode(value);
  return { bytes, sha256: sha256Hex({ bytes }), size: bytes.byteLength };
};

const put = ({
  backend,
  data,
  namespace = "models",
}: {
  backend: ReturnType<typeof createLocalBackend>;
  data: ReturnType<typeof text>;
  namespace?: string;
}) =>
  backend.put({
    namespace,
    sha256: data.sha256,
    size: data.size,
    contentType: "text/plain",
    body: bytesToStream({ bytes: data.bytes }),
  });

describe("local folder backend", () => {
  it("stores an object under a sharded path and reads it back", async () => {
    const backend = createLocalBackend({ root });
    const data = text("hello folder");
    await put({ backend, data });
    expect(
      await Bun.file(
        objectPath({ root, namespace: "models", sha256: data.sha256 }),
      ).text(),
    ).toBe("hello folder");
    const read = await backend.get({
      namespace: "models",
      sha256: data.sha256,
    });
    expect(
      new TextDecoder().decode(
        await streamToBytes({ stream: read!.stream, maxBytes: 100 }),
      ),
    ).toBe("hello folder");
    expect(
      await backend.head({ namespace: "models", sha256: data.sha256 }),
    ).toEqual({ size: 12 });
  });

  it("refuses an object the disk took only in part, and replaces a partial one", async () => {
    // A file size limit stands in for a full disk: the write is cut short. The
    // unit of `ulimit -f` is 512 or 1024 bytes, depending on the shell.
    const script = `
      import { bytesToStream, sha256Hex } from "@checkstack/storage-backend-api";
      import { createLocalBackend } from "./local-backend";
      const bytes = new Uint8Array(5000);
      await createLocalBackend({ root: process.env.STORAGE_ROOT }).put({
        namespace: "models", sha256: sha256Hex({ bytes }), size: 5000,
        contentType: "text/plain", body: bytesToStream({ bytes }),
      });
      console.log("stored");`;
    const child = Bun.spawnSync({
      cmd: ["sh", "-c", 'ulimit -f 2 && exec "$0" -e "$1"', process.execPath, script],
      cwd: import.meta.dir,
      env: { ...process.env, STORAGE_ROOT: root },
    });
    expect(child.stdout.toString()).toBe("");
    expect(child.exitCode).not.toBe(0);

    const backend = createLocalBackend({ root });
    const bytes = new Uint8Array(5000);
    const data = { bytes, sha256: sha256Hex({ bytes }), size: 5000 };
    const id = { namespace: "models", sha256: data.sha256 };
    expect(await backend.head(id)).toBeUndefined();
    await mkdir(path.dirname(objectPath({ root, ...id })), { recursive: true });
    await writeFile(objectPath({ root, ...id }), bytes.subarray(0, 1024));
    await put({ backend, data });
    expect(await backend.head(id)).toEqual({ size: 5000 });
  });

  it("keeps nothing - no final file, no temp file - when the SHA-256 is wrong", async () => {
    const backend = createLocalBackend({ root });
    const data = text("tampered");
    await expect(
      backend.put({
        namespace: "models",
        sha256: "a".repeat(64),
        size: data.size,
        contentType: "text/plain",
        body: bytesToStream({ bytes: data.bytes }),
      }),
    ).rejects.toBeInstanceOf(StorageIntegrityError);
    expect(
      await backend.head({ namespace: "models", sha256: "a".repeat(64) }),
    ).toBeUndefined();
    expect(await readdir(path.join(root, ".tmp"))).toEqual([]);
  });

  it("reads a byte range", async () => {
    const backend = createLocalBackend({ root });
    const data = text("0123456789");
    await put({ backend, data });
    const read = await backend.get({
      namespace: "models",
      sha256: data.sha256,
      range: { start: 2, endInclusive: 5 },
    });
    expect(
      new TextDecoder().decode(
        await streamToBytes({ stream: read!.stream, maxBytes: 100 }),
      ),
    ).toBe("2345");
  });

  it("is idempotent, and delete of a missing object is not an error", async () => {
    const backend = createLocalBackend({ root });
    const data = text("twice");
    await put({ backend, data });
    await put({ backend, data });
    await backend.delete({ namespace: "models", sha256: data.sha256 });
    await backend.delete({ namespace: "models", sha256: data.sha256 });
    expect(
      await backend.get({ namespace: "models", sha256: data.sha256 }),
    ).toBeUndefined();
  });

  it("lists a namespace page by page", async () => {
    const backend = createLocalBackend({ root });
    const all = ["a", "b", "c", "d", "e"].map((value) => text(value));
    for (const data of all) await put({ backend, data });
    await put({ backend, data: text("other"), namespace: "elsewhere" });
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await backend.list({
        namespace: "models",
        limit: 2,
        ...(cursor ? { cursor } : {}),
      });
      seen.push(...page.items.map((item) => item.sha256));
      cursor = page.nextCursor;
    } while (cursor);
    expect(seen.toSorted()).toEqual(all.map((d) => d.sha256).toSorted());
  });

  it("refuses a namespace or hash that could leave the folder", async () => {
    const backend = createLocalBackend({ root });
    await expect(
      backend.head({ namespace: "../etc", sha256: "a".repeat(64) }),
    ).rejects.toThrow();
    await expect(
      backend.head({ namespace: "models", sha256: "../../x" }),
    ).rejects.toThrow();
  });

  it("records and lists pod markers", async () => {
    const backend = createLocalBackend({ root });
    await backend.markers!.write({ podId: "pod-a" });
    await backend.markers!.write({ podId: "pod-b" });
    const found = await backend.markers!.list();
    expect(found.map((m) => m.podId).toSorted()).toEqual(["pod-a", "pod-b"]);
    await backend.markers!.remove({ podId: "pod-a" });
    expect((await backend.markers!.list()).map((m) => m.podId)).toEqual([
      "pod-b",
    ]);
  });

  it("stores a 700 MB stream generated on the fly with bounded memory", async () => {
    const backend = createLocalBackend({ root });
    const chunk = new Uint8Array(1024 * 1024).fill(42);
    const chunks = 700;
    const size = chunk.byteLength * chunks;
    const sha256 = createHash("sha256");
    for (let i = 0; i < chunks; i += 1) sha256.update(chunk);
    const digest = sha256.digest("hex");

    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent === chunks) {
          controller.close();
          return;
        }
        sent += 1;
        controller.enqueue(chunk);
      },
    });

    Bun.gc(true);
    const before = process.memoryUsage().rss;
    let peak = before;
    const sampler = setInterval(() => {
      peak = Math.max(peak, process.memoryUsage().rss);
    }, 50);
    await backend.put({
      namespace: "models",
      sha256: digest,
      size,
      contentType: "application/octet-stream",
      body,
    });
    clearInterval(sampler);
    const info = await stat(
      objectPath({ root, namespace: "models", sha256: digest }),
    );
    expect(info.size).toBe(size);
    expect(
      await hashFile({
        file: objectPath({ root, namespace: "models", sha256: digest }),
      }),
    ).toBe(digest);
    // The object is 700 MB; the process never held more than a few chunks of it.
    expect(peak - before).toBeLessThan(150 * 1024 * 1024);
  }, 120_000);
});
