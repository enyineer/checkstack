import { describe, expect, it } from "bun:test";
import { decodeHealthResponse, encodeHealthRequest } from "./health-wire";

describe("health protobuf wire format", () => {
  it("encodes an empty service as the empty message", () => {
    expect(encodeHealthRequest({ service: "" })).toEqual(Buffer.alloc(0));
  });

  it("encodes the service as field 1, length-delimited", () => {
    expect([...encodeHealthRequest({ service: "abc" })]).toEqual([0x0a, 3, 97, 98, 99]);
  });

  it("encodes lengths over 127 as a multi-byte varint", () => {
    const encoded = encodeHealthRequest({ service: "x".repeat(200) });
    expect([...encoded.subarray(0, 3)]).toEqual([0x0a, 0xc8, 0x01]);
    expect(encoded).toHaveLength(203);
  });

  it("decodes status from field 1 and treats the empty message as UNKNOWN (0)", () => {
    expect(decodeHealthResponse({ data: Buffer.from([0x08, 0x01]) })).toEqual({ status: 1 });
    expect(decodeHealthResponse({ data: Buffer.from([0x08, 0x03]) })).toEqual({ status: 3 });
    expect(decodeHealthResponse({ data: Buffer.alloc(0) })).toEqual({ status: 0 });
  });

  it("skips unknown fields", () => {
    const data = Buffer.from([0x12, 0x02, 0xaa, 0xbb, 0x08, 0x02]);
    expect(decodeHealthResponse({ data })).toEqual({ status: 2 });
  });

  it("rejects a truncated varint", () => {
    expect(() => decodeHealthResponse({ data: Buffer.from([0x08, 0x80]) })).toThrow(/truncated/);
  });
});
