import { describe, expect, it } from "bun:test";
import {
  displayNumber,
  base64ToBytes,
  formatBytes,
  hexPreview,
  sectionTabLabel,
  sniffBodyFormat,
  stripAnsi,
  toLines,
  truncateInline,
  truncationNotice,
} from "./format.logic";

describe("formatBytes", () => {
  it("formats bytes, KB and MB", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(184 * 1024)).toBe("184 KB");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(18.2 * 1024 * 1024)).toBe("18.2 MB");
    expect(formatBytes(-1)).toBe("0 B");
  });
});

describe("stripAnsi", () => {
  it("removes color and cursor sequences", () => {
    expect(stripAnsi("\u001B[31mred\u001B[0m plain \u001B[2K")).toBe("red plain ");
  });
  it("removes OSC hyperlinks", () => {
    expect(stripAnsi("\u001B]8;;https://x\u0007link\u001B]8;;\u0007")).toBe("link");
  });
});

describe("hexPreview", () => {
  it("renders offset, hex and printable ascii", () => {
    const bytes = base64ToBytes(btoa("Hello\u0000World!"));
    const rows = hexPreview({ bytes });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.offset).toBe("00000000");
    expect(rows[0]!.hex.startsWith("48 65 6c 6c 6f 00")).toBe(true);
    expect(rows[0]!.ascii).toBe("Hello.World!");
  });
  it("caps at the limit", () => {
    const rows = hexPreview({ bytes: new Uint8Array(1000), limit: 256 });
    expect(rows).toHaveLength(16);
  });
  it("returns no bytes for invalid base64", () => {
    expect(base64ToBytes("***")).toHaveLength(0);
  });
});

describe("truncateInline", () => {
  it("keeps short strings and cuts long ones", () => {
    expect(truncateInline({ text: "abc" }).truncated).toBe(false);
    const cut = truncateInline({ text: "x".repeat(600) });
    expect(cut.truncated).toBe(true);
    expect(cut.text).toHaveLength(500);
    expect(cut.hiddenChars).toBe(100);
  });
});

describe("sniffBodyFormat", () => {
  it("trusts the content type, then the first character", () => {
    expect(sniffBodyFormat({ contentType: "application/json", text: "x" })).toBe("json");
    expect(sniffBodyFormat({ contentType: "application/soap+xml", text: "" })).toBe("xml");
    expect(sniffBodyFormat({ contentType: "text/html", text: "<html>" })).toBe("text");
    expect(sniffBodyFormat({ text: '  {"a":1}' })).toBe("json");
    expect(sniffBodyFormat({ text: "<a/>" })).toBe("xml");
    expect(sniffBodyFormat({ text: "hello" })).toBe("text");
  });
});

describe("sectionTabLabel", () => {
  it("labels each section kind with its size or count", () => {
    expect(
      sectionTabLabel({ kind: "body", id: "b", label: "Body", text: "{}", byteLength: 184 * 1024, contentType: "application/json" }),
    ).toBe("Body · JSON · 184 KB");
    expect(
      sectionTabLabel({ kind: "body", id: "b", label: "Body", text: "", byteLength: 10, binary: true }),
    ).toBe("Body · Binary · 10 B");
    expect(
      sectionTabLabel({ kind: "headers", id: "h", label: "Headers", entries: [["a", "1"], ["b", "2"]] }),
    ).toBe("Headers · 2");
    expect(sectionTabLabel({ kind: "stream", id: "s", label: "stdout", stream: "stdout", text: "a\nb" })).toBe(
      "stdout · 2 lines",
    );
    expect(sectionTabLabel({ kind: "value", id: "v", label: "Result", value: 1 })).toBe("Result");
  });
});

describe("truncationNotice", () => {
  it("names the shown and total size", () => {
    expect(truncationNotice({})).toBeUndefined();
    expect(truncationNotice({ truncatedAt: 64 * 1024, byteLength: 18.2 * 1024 * 1024 })).toBe(
      "Showing the first 64 KB of 18.2 MB",
    );
    expect(truncationNotice({ truncatedAt: 1024 })).toBe("Showing the first 1 KB");
  });
});

describe("toLines", () => {
  it("splits CRLF and LF", () => {
    expect(toLines("a\r\nb\nc")).toEqual(["a", "b", "c"]);
  });
});

describe("displayNumber", () => {
  it("drops floating-point noise but keeps real digits", () => {
    expect(displayNumber(407.3999999999995)).toBe("407.4");
    expect(displayNumber(0.1 + 0.2)).toBe("0.3");
    expect(displayNumber(74.07)).toBe("74.07");
    expect(displayNumber(1234567)).toBe("1234567");
    expect(displayNumber(0.000123456)).toBe("0.000123456");
  });
});
