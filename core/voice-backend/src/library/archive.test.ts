import { afterEach, describe, expect, it } from "bun:test";
import { lstat, mkdtemp, readFile, readlink, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { extractArchive, installDirectory, safeRelative } from "./archive";

function octal({ value, length }: { value: number; length: number }): string {
  return `${value.toString(8).padStart(length - 1, "0")}\0`;
}

function header({
  name,
  size = 0,
  type,
  mode = 0o644,
  linkName = "",
}: {
  name: string;
  size?: number;
  type: string;
  mode?: number;
  linkName?: string;
}): Uint8Array {
  const buf = new Uint8Array(512);
  const enc = new TextEncoder();
  const put = ({ text, at }: { text: string; at: number }) =>
    buf.set(enc.encode(text), at);
  put({ text: name, at: 0 });
  put({ text: octal({ value: mode, length: 8 }), at: 100 });
  put({ text: octal({ value: size, length: 12 }), at: 124 });
  put({ text: type, at: 156 });
  put({ text: linkName, at: 157 });
  put({ text: "        ", at: 148 });
  let sum = 0;
  for (const byte of buf) sum += byte;
  put({ text: `${sum.toString(8).padStart(6, "0")}\0 `, at: 148 });
  return buf;
}

interface Item {
  name: string;
  type?: string;
  data?: string;
  mode?: number;
  linkName?: string;
}

function tar({
  items,
  terminate = true,
}: {
  items: Item[];
  terminate?: boolean;
}): Uint8Array {
  const parts: Uint8Array[] = [];
  for (const item of items) {
    const data = new TextEncoder().encode(item.data ?? "");
    parts.push(
      header({
        name: item.name,
        size: data.byteLength,
        type: item.type ?? "0",
        mode: item.mode,
        linkName: item.linkName,
      }),
    );
    if (data.byteLength > 0) {
      const padded = new Uint8Array(Math.ceil(data.byteLength / 512) * 512);
      padded.set(data);
      parts.push(padded);
    }
  }
  if (terminate) parts.push(new Uint8Array(1024));
  const out = new Uint8Array(
    parts.reduce((sum, part) => sum + part.byteLength, 0),
  );
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.byteLength;
  }
  return out;
}

const dirs: string[] = [];
const tmp = async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "archive-test-"));
  dirs.push(dir);
  return dir;
};
afterEach(async () => {
  await Promise.all(
    dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

describe("extractArchive", () => {
  it("extracts files, directories and symlinks, keeping only the owner execute bit", async () => {
    const dest = path.join(await tmp(), "out");
    const archive = gzipSync(
      tar({
        items: [
          { name: "usr/", type: "5" },
          { name: "usr/bin/tool", data: "#!bin", mode: 0o4755 },
          { name: "usr/lib/libx.so.1.2", data: "lib" },
          { name: "usr/lib/libx.so.1", type: "2", linkName: "libx.so.1.2" },
        ],
      }),
    );
    await extractArchive({ archive, kind: "tar.gz", destination: dest });
    expect(await readFile(path.join(dest, "usr/bin/tool"), "utf8")).toBe(
      "#!bin",
    );
    expect((await stat(path.join(dest, "usr/bin/tool"))).mode & 0o7777).toBe(
      0o755,
    );
    expect(await readlink(path.join(dest, "usr/lib/libx.so.1"))).toBe(
      "libx.so.1.2",
    );
  });

  it("reads an apk: several gzip members, no terminator, metadata dropped", async () => {
    const dest = path.join(await tmp(), "out");
    const signature = gzipSync(
      tar({
        items: [{ name: ".SIGN.RSA.key.rsa.pub", data: "sig" }],
        terminate: false,
      }),
    );
    const control = gzipSync(
      tar({
        items: [{ name: ".PKGINFO", data: "pkgname = x" }],
        terminate: false,
      }),
    );
    const data = gzipSync(
      tar({ items: [{ name: "usr/bin/hello", data: "hi", mode: 0o755 }] }),
    );
    const archive = new Uint8Array([...signature, ...control, ...data]);
    await extractArchive({ archive, kind: "apk", destination: dest });
    expect(await readFile(path.join(dest, "usr/bin/hello"), "utf8")).toBe("hi");
    expect(
      await lstat(path.join(dest, ".PKGINFO")).then(
        () => true,
        () => false,
      ),
    ).toBe(false);
  });

  it("refuses path traversal and absolute paths", async () => {
    const dest = path.join(await tmp(), "out");
    for (const name of ["../evil", "a/../../evil", "/etc/passwd"]) {
      const archive = gzipSync(tar({ items: [{ name, data: "x" }] }));
      await expect(
        extractArchive({ archive, kind: "tar.gz", destination: dest }),
      ).rejects.toThrow(/unsafe|outside/i);
    }
  });

  it("refuses a symlink that leaves the destination and a device node", async () => {
    const dest = path.join(await tmp(), "out");
    const escape = gzipSync(
      tar({
        items: [{ name: "link", type: "2", linkName: "../../etc/passwd" }],
      }),
    );
    await expect(
      extractArchive({ archive: escape, kind: "tar.gz", destination: dest }),
    ).rejects.toThrow(/leaves the destination/);
    const absolute = gzipSync(
      tar({ items: [{ name: "link", type: "2", linkName: "/etc/passwd" }] }),
    );
    await expect(
      extractArchive({ archive: absolute, kind: "tar.gz", destination: dest }),
    ).rejects.toThrow(/leaves the destination/);
    const device = gzipSync(tar({ items: [{ name: "dev", type: "3" }] }));
    await expect(
      extractArchive({ archive: device, kind: "tar.gz", destination: dest }),
    ).rejects.toThrow(/Unsupported/);
  });

  it("strips leading path segments", () => {
    expect(safeRelative({ name: "pkg-1.0/bin/x", strip: 1 })).toBe("bin/x");
    expect(safeRelative({ name: "pkg-1.0/", strip: 1 })).toBeUndefined();
  });
});

describe("installDirectory", () => {
  it("replaces a previous copy atomically", async () => {
    const root = await tmp();
    const final = path.join(root, "engine");
    const first = path.join(root, "s1");
    await extractArchive({
      archive: gzipSync(tar({ items: [{ name: "v", data: "1" }] })),
      kind: "tar.gz",
      destination: first,
    });
    await installDirectory({ staged: first, final });
    const second = path.join(root, "s2");
    await extractArchive({
      archive: gzipSync(tar({ items: [{ name: "v", data: "2" }] })),
      kind: "tar.gz",
      destination: second,
    });
    await installDirectory({ staged: second, final });
    expect(await readFile(path.join(final, "v"), "utf8")).toBe("2");
  });
});
