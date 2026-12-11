import { describe, expect, it } from "bun:test";
import {
  buildDnsRecordsModel,
  buildSqlGridModel,
  buildTlsChainModel,
  expiryTone,
  sqlCellText,
} from "./result-viewers.logic";

describe("TLS chain model", () => {
  it("builds a one-entry chain from a leaf-only result", () => {
    const model = buildTlsChainModel({
      subject: "example.com",
      issuer: "R3",
      validTo: "2026-03-01",
      daysRemaining: 10,
      valid: true,
    });
    expect(model?.entries).toEqual([
      { role: "Leaf", subject: "example.com", issuer: "R3", validFrom: undefined, validTo: "2026-03-01" },
    ]);
    expect(model?.tone).toBe("warning");
  });

  it("labels leaf, intermediates and root", () => {
    const model = buildTlsChainModel({
      chain: [{ subject: "a" }, { subject: "b" }, { subject: "c" }],
    });
    expect(model?.entries.map((entry) => entry.role)).toEqual(["Leaf", "Intermediate", "Root"]);
  });

  it("rejects non-certificate results", () => {
    expect(buildTlsChainModel({ daysRemaining: 3 })).toBeUndefined();
    expect(buildTlsChainModel({ subject: 42 })).toBeUndefined();
  });

  it("grades expiry", () => {
    expect(expiryTone({ daysRemaining: -1 })).toBe("expired");
    expect(expiryTone({ daysRemaining: 14 })).toBe("warning");
    expect(expiryTone({ daysRemaining: 90 })).toBe("ok");
    expect(expiryTone({})).toBe("unknown");
  });
});

describe("DNS records model", () => {
  it("counts values when no count is reported", () => {
    expect(buildDnsRecordsModel({ values: ["1.1.1.1", "1.0.0.1"] })).toEqual({
      values: ["1.1.1.1", "1.0.0.1"],
      recordCount: 2,
    });
  });

  it("needs values", () => {
    expect(buildDnsRecordsModel({ recordCount: 2 })).toBeUndefined();
  });
});

describe("SQL grid model", () => {
  it("derives columns from rows in first-seen order and caps rows", () => {
    const model = buildSqlGridModel({
      value: { rows: [{ id: 1, name: "a" }, { id: 2, extra: true }, { id: 3 }], rowCount: 10 },
      maxRows: 2,
    });
    expect(model?.columns).toEqual(["id", "name", "extra"]);
    expect(model?.rows).toHaveLength(2);
    expect(model?.hiddenRows).toBe(8);
  });

  it("keeps declared columns and needs rows", () => {
    expect(buildSqlGridModel({ value: { columns: ["b", "a"], rows: [] } })?.columns).toEqual(["b", "a"]);
    expect(buildSqlGridModel({ value: { rowCount: 3 } })).toBeUndefined();
  });

  it("renders cells honestly", () => {
    expect(sqlCellText(null)).toBe("NULL");
    expect(sqlCellText({ a: 1 })).toBe('{"a":1}');
    expect(sqlCellText("x")).toBe("x");
  });
});
