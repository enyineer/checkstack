import { inflateRawSync } from "node:zlib";

/**
 * A minimal reader for the `.npz` voice packs of Kitten TTS: a ZIP archive
 * (stored or deflated entries) of NumPy `.npy` arrays. Only float32 arrays are
 * read. Everything is parsed in-process from bytes that were verified against
 * a pinned SHA-256; nothing is executed or written.
 */

const EOCD_SIGNATURE = 0x06_05_4B_50;
const CENTRAL_SIGNATURE = 0x02_01_4B_50;
const LOCAL_SIGNATURE = 0x04_03_4B_50;
/** Refuse a pack that claims to unpack to more than this (a zip bomb). */
const MAX_ENTRY_BYTES = 64 * 1024 * 1024;

/** The bytes of every file in a ZIP archive, by file name. */
export function readZip({
  bytes,
}: {
  bytes: Uint8Array;
}): Map<string, Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (
    let i = bytes.byteLength - 22;
    i >= Math.max(0, bytes.byteLength - 22 - 65_535);
    i--
  ) {
    if (view.getUint32(i, true) === EOCD_SIGNATURE) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("Not a ZIP archive");
  const count = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  const files = new Map<string, Uint8Array>();
  for (let n = 0; n < count; n++) {
    if (view.getUint32(offset, true) !== CENTRAL_SIGNATURE)
      throw new Error("Corrupt ZIP directory");
    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const size = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = new TextDecoder().decode(
      bytes.subarray(offset + 46, offset + 46 + nameLength),
    );
    offset += 46 + nameLength + extraLength + commentLength;
    if (size > MAX_ENTRY_BYTES)
      throw new Error(`ZIP entry "${name}" is too large`);
    if (view.getUint32(localOffset, true) !== LOCAL_SIGNATURE)
      throw new Error("Corrupt ZIP entry");
    const start =
      localOffset +
      30 +
      view.getUint16(localOffset + 26, true) +
      view.getUint16(localOffset + 28, true);
    const raw = bytes.subarray(start, start + compressedSize);
    if (method === 0) files.set(name, raw);
    else if (method === 8)
      files.set(
        name,
        new Uint8Array(
          inflateRawSync(raw, { maxOutputLength: MAX_ENTRY_BYTES }),
        ),
      );
    else
      throw new Error(
        `ZIP entry "${name}" uses an unsupported compression (${method})`,
      );
  }
  return files;
}

/** The float32 data of a `.npy` file (versions 1 to 3, little endian, C order). */
export function readNpyFloat32({ bytes }: { bytes: Uint8Array }): Float32Array {
  if (
    bytes[0] !== 0x93 ||
    String.fromCodePoint(...bytes.subarray(1, 6)) !== "NUMPY"
  )
    throw new Error("Not an NPY array");
  const major = bytes[6]!;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerLength =
    major === 1 ? view.getUint16(8, true) : view.getUint32(8, true);
  const start = (major === 1 ? 10 : 12) + headerLength;
  const header = new TextDecoder().decode(
    bytes.subarray(major === 1 ? 10 : 12, start),
  );
  if (
    !/'descr':\s*'<f4'/.test(header) ||
    /'fortran_order':\s*True/.test(header)
  ) {
    throw new Error(
      "Only little-endian float32 arrays in C order are supported",
    );
  }
  const body = bytes.slice(start);
  return new Float32Array(body.buffer, 0, Math.floor(body.byteLength / 4));
}

/** Every float32 array of an `.npz`, by name (without the `.npy` extension). */
export function readNpz({
  bytes,
}: {
  bytes: Uint8Array;
}): Map<string, Float32Array> {
  const arrays = new Map<string, Float32Array>();
  for (const [name, content] of readZip({ bytes })) {
    if (name.endsWith(".npy"))
      arrays.set(name.slice(0, -4), readNpyFloat32({ bytes: content }));
  }
  return arrays;
}
