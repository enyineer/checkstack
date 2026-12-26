import { describe, expect, test } from "bun:test";

import { formatBytes, formatNumber, formatPercent, formatShare } from "./number";

describe("formatNumber", () => {
  test("adds thousands separators for large numbers", () => {
    // Strip locale-specific grouping chars to assert digit grouping happened.
    const result = formatNumber(1234567);
    const digitsOnly = result.replace(/\D/g, "");
    expect(digitsOnly).toBe("1234567");
    // There must be a non-digit grouping separator somewhere.
    expect(result).not.toBe("1234567");
  });

  test("defaults to no fraction digits", () => {
    expect(formatNumber(1234.987).replace(/\D/g, "")).toBe("1235");
  });

  test("respects maximumFractionDigits", () => {
    const result = formatNumber(1.23456, { maximumFractionDigits: 2 });
    expect(result).toMatch(/^1\D?23$|^1.23$/);
  });

  test("formats zero", () => {
    expect(formatNumber(0)).toBe("0");
  });

  test("returns empty string for NaN", () => {
    expect(formatNumber(Number.NaN)).toBe("");
  });

  test("returns empty string for Infinity", () => {
    expect(formatNumber(Number.POSITIVE_INFINITY)).toBe("");
  });
});

describe("formatBytes", () => {
  test("formats 0 bytes", () => {
    expect(formatBytes(0)).toBe("0 B");
  });

  test("writes plain bytes without a fraction", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1023)).toBe("1,023 B");
  });

  test("uses the units people know, in steps of 1024", () => {
    expect(formatBytes(1024)).toBe("1 KB");
    expect(formatBytes(24 * 1024)).toBe("24 KB");
    expect(formatBytes(1024 ** 2)).toBe("1 MB");
    expect(formatBytes(1024 ** 3)).toBe("1 GB");
    expect(formatBytes(1024 ** 4)).toBe("1 TB");
  });

  test("keeps one decimal, or as many as asked", () => {
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(1500, { fractionDigits: 2 })).toBe("1.46 KB");
  });

  test("keeps the sign for negative byte counts", () => {
    expect(formatBytes(-1024)).toBe("-1 KB");
    expect(formatBytes(-512)).toBe("-512 B");
  });

  test("returns empty string for non-finite input", () => {
    expect(formatBytes(Number.NaN)).toBe("");
    expect(formatBytes(Number.POSITIVE_INFINITY)).toBe("");
  });
});

describe("formatPercent", () => {
  test("treats input as a 0-1 ratio by default", () => {
    expect(formatPercent(0.42)).toBe("42%");
    expect(formatPercent(1)).toBe("100%");
    expect(formatPercent(0)).toBe("0%");
  });

  test("treats input as already-scaled with { alreadyPercent: true }", () => {
    expect(formatPercent(42, { alreadyPercent: true })).toBe("42%");
  });

  test("respects fractionDigits", () => {
    expect(formatPercent(0.12345, { fractionDigits: 1 })).toBe("12.3%");
    expect(formatPercent(99.987, { alreadyPercent: true, fractionDigits: 2 })).toBe(
      "99.99%",
    );
  });

  test("returns empty string for non-finite input", () => {
    expect(formatPercent(Number.NaN)).toBe("");
    expect(formatPercent(Number.POSITIVE_INFINITY)).toBe("");
  });
});

describe("formatShare", () => {
  test("never shows 0% for a non-zero share", () => {
    expect(formatShare({ fraction: 132 / 262_000 })).toBe("<0.1%");
    expect(formatShare({ fraction: 0.00001 })).toBe("<0.1%");
    expect(formatShare({ fraction: 0 })).toBe("0%");
  });

  test("keeps one decimal for small shares and whole numbers above 10%", () => {
    expect(formatShare({ fraction: 0.004 })).toBe("0.4%");
    expect(formatShare({ fraction: 0.053 })).toBe("5.3%");
    expect(formatShare({ fraction: 0.05 })).toBe("5%");
    expect(formatShare({ fraction: 0.5 })).toBe("50%");
    expect(formatShare({ fraction: 0.987 })).toBe("99%");
  });

  test("never rounds a partial share up to 100%", () => {
    expect(formatShare({ fraction: 0.99996 })).toBe(">99.9%");
    expect(formatShare({ fraction: 1 })).toBe("100%");
  });

  test("clamps and handles non-finite input", () => {
    expect(formatShare({ fraction: 1.4 })).toBe("100%");
    expect(formatShare({ fraction: -1 })).toBe("0%");
    expect(formatShare({ fraction: Number.NaN })).toBe("");
  });
});
