import { describe, expect, it } from "bun:test";
import { formatBytes, formatMegabytes, sizeText } from "./speech-format";

describe("formatBytes", () => {
  it("prints real sizes in the unit that fits", () => {
    expect(formatBytes({ bytes: 480_000 })).toBe("480 KB");
    expect(formatBytes({ bytes: 4_700_000 })).toBe("5 MB");
    expect(formatBytes({ bytes: 148_000_000 })).toBe("148 MB");
    expect(formatBytes({ bytes: 1_200_000_000 })).toBe("1.2 GB");
    expect(formatBytes({ bytes: 2_000_000_000 })).toBe("2 GB");
  });
  it("never rounds a small size up to 1 MB and says nothing for an unknown one", () => {
    expect(formatBytes({ bytes: 200_000 })).toBe("200 KB");
    expect(formatBytes({ bytes: 0 })).toBeUndefined();
    expect(formatBytes({ bytes: -5 })).toBeUndefined();
    expect(formatBytes({ bytes: Number.NaN })).toBeUndefined();
    expect(sizeText({ bytes: 0 })).toBe("Size unknown");
    for (const bytes of [0, 1, 1000, 999_999, 1_000_000]) {
      const text = sizeText({ bytes });
      if (bytes < 1_000_000) expect(text).not.toBe("1 MB");
    }
  });
});

describe("formatMegabytes", () => {
  it("switches to GB at 1000 MB so one amount has one unit", () => {
    expect(formatMegabytes({ mb: 512 })).toBe("512 MB");
    expect(formatMegabytes({ mb: 1000 })).toBe("1 GB");
    expect(formatMegabytes({ mb: 1200 })).toBe("1.2 GB");
    expect(formatMegabytes({ mb: 1024 })).toBe("1 GB");
  });
});
