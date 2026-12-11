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

describe("captured JSON fields", () => {
  it("reads the TLS chain from its JSON text, dropping entries that do not parse", () => {
    const model = buildTlsChainModel({
      subject: "CN=a",
      daysRemaining: 40,
      chain: JSON.stringify([
        { subject: "CN=a", issuer: "CN=ca", validFrom: "x", validTo: "y", selfSigned: false, altNames: "DNS:a" },
        42,
        { subject: "CN=ca", issuer: "CN=ca", validFrom: "x", validTo: "y", selfSigned: true },
      ]),
    });
    expect(model?.entries.map((entry) => entry.role)).toEqual(["Leaf", "Root"]);
    expect(model?.entries[0]?.altNames).toBe("DNS:a");
    expect(model?.isSelfSigned).toBe(false);
  });

  it("falls back to the leaf when the chain text is not JSON", () => {
    expect(buildTlsChainModel({ subject: "CN=a", chain: "{oops" })?.entries).toHaveLength(1);
  });

  it("reads SQL rows from their JSON text", () => {
    const model = buildSqlGridModel({ value: { rowCount: 3, rows: '[{"id":1},{"id":2}]' } });
    expect(model?.columns).toEqual(["id"]);
    expect(model?.rows).toHaveLength(2);
    expect(model?.hiddenRows).toBe(1);
  });
});
