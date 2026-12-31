import { describe, expect, it } from "bun:test";
import { deflateRawSync } from "node:zlib";
import { readNpyFloat32, readNpz, readZip } from "./npz";

function npy({ values }: { values: number[] }): Uint8Array {
  const header = `{'descr': '<f4', 'fortran_order': False, 'shape': (${values.length},), }`;
  const padded =
    header +
    " ".repeat(((10 + header.length + 1 + 63) & ~63) - 10 - header.length - 1) +
    "\n";
  const out = new Uint8Array(10 + padded.length + values.length * 4);
  out.set([0x93, ...new TextEncoder().encode("NUMPY"), 1, 0]);
  new DataView(out.buffer).setUint16(8, padded.length, true);
  out.set(new TextEncoder().encode(padded), 10);
  new Float32Array(out.buffer.slice(10 + padded.length)).forEach((_, i) => i);
  const view = new DataView(out.buffer);
  for (const [i, value] of values.entries())
    view.setFloat32(10 + padded.length + i * 4, value, true);
  return out;
}

/** A ZIP with one stored and one deflated entry (local headers + central directory + end record). */
function zip({
  files,
}: {
  files: Array<{ name: string; data: Uint8Array; deflate: boolean }>;
}): Uint8Array {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    const body = file.deflate
      ? new Uint8Array(deflateRawSync(file.data))
      : file.data;
    const name = new TextEncoder().encode(file.name);
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04_03_4b_50, true);
    lv.setUint16(8, file.deflate ? 8 : 0, true);
    lv.setUint32(18, body.length, true);
    lv.setUint32(22, file.data.length, true);
    lv.setUint16(26, name.length, true);
    local.set(name, 30);
    const entry = new Uint8Array(46 + name.length);
    const cv = new DataView(entry.buffer);
    cv.setUint32(0, 0x02_01_4b_50, true);
    cv.setUint16(10, file.deflate ? 8 : 0, true);
    cv.setUint32(20, body.length, true);
    cv.setUint32(24, file.data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    entry.set(name, 46);
    central.push(entry);
    parts.push(local, body);
    offset += local.length + body.length;
  }
  const directory = new Uint8Array(
    central.reduce((sum, c) => sum + c.length, 0),
  );
  let at = 0;
  for (const c of central) {
    directory.set(c, at);
    at += c.length;
  }
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06_05_4b_50, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, directory.length, true);
  ev.setUint32(16, offset, true);
  const all = [...parts, directory, end];
  const out = new Uint8Array(all.reduce((sum, p) => sum + p.length, 0));
  let pos = 0;
  for (const p of all) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

describe("npz voice packs", () => {
  it("reads float32 arrays from a stored and a deflated entry", () => {
    const bytes = zip({
      files: [
        {
          name: "eleanor.npy",
          data: npy({ values: [1, 2.5, -3] }),
          deflate: false,
        },
        {
          name: "grace.npy",
          data: npy({ values: [0.25, 0.5] }),
          deflate: true,
        },
        {
          name: "notes.txt",
          data: new TextEncoder().encode("x"),
          deflate: false,
        },
      ],
    });
    const arrays = readNpz({ bytes });
    expect([...arrays.keys()].toSorted()).toEqual(["eleanor", "grace"]);
    expect([...arrays.get("eleanor")!]).toEqual([1, 2.5, -3]);
    expect([...arrays.get("grace")!]).toEqual([0.25, 0.5]);
    expect(readZip({ bytes }).size).toBe(3);
  });

  it("refuses what it cannot read safely", () => {
    expect(() => readZip({ bytes: new Uint8Array(10) })).toThrow("Not a ZIP");
    expect(() => readNpyFloat32({ bytes: new Uint8Array(20) })).toThrow(
      "Not an NPY",
    );
    const wrongType = npy({ values: [1] });
    const text = new TextDecoder().decode(wrongType).replace("<f4", "<f8");
    expect(() =>
      readNpyFloat32({ bytes: new TextEncoder().encode(text) }),
    ).toThrow();
  });
});
