import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { defineCollectorResult } from "@checkstack/common";
import {
  BUILT_IN_RESULT_VIEWER_IDS,
  dnsRecordsViewer,
  serializeSqlRows,
  sqlResultGridViewer,
  tlsCertificateChainViewer,
} from "./result-viewers";

describe("result viewer kinds", () => {
  it("declares the built-in viewer ids", () => {
    expect([...BUILT_IN_RESULT_VIEWER_IDS]).toEqual([
      "healthcheck.tlsCertificateChain",
      "healthcheck.dnsRecords",
      "healthcheck.sqlResultGrid",
    ]);
  });

  it("lets a result with the needed fields pick the viewer", () => {
    const contract = defineCollectorResult({
      schema: z.object({ values: z.array(z.string()), recordCount: z.number() }),
      assertable: { recordCount: { label: "Record count", symptom: "had an unexpected value", kind: "number" } },
      viewer: dnsRecordsViewer,
    });
    expect(contract.toDto().viewer).toBe("healthcheck.dnsRecords");
  });

  it("rejects a viewer whose fields the result lacks (compile error)", () => {
    const contract = defineCollectorResult({
      schema: z.object({ statusCode: z.number() }),
      assertable: { statusCode: { label: "Status code", symptom: "had an unexpected value", kind: "number" } },
      // @ts-expect-error - the result has no `rowCount`, so it cannot use the SQL grid.
      viewer: sqlResultGridViewer,
    });
    expect(contract.toDto().viewer).toBe("healthcheck.sqlResultGrid");

    defineCollectorResult({
      schema: z.object({ subject: z.string() }),
      assertable: { subject: { label: "Subject", symptom: "had an unexpected value", kind: "string" } },
      // @ts-expect-error - no `issuer` / `validTo` / `daysRemaining`.
      viewer: tlsCertificateChainViewer,
    });
  });
});

describe("serializeSqlRows", () => {
  it("keeps at most maxRows rows", () => {
    const rows = Array.from({ length: 80 }, (_, i) => ({ id: i }));
    const parsed: unknown = JSON.parse(serializeSqlRows({ rows, maxRows: 50 }));
    expect(Array.isArray(parsed) && parsed.length).toBe(50);
  });

  it("encodes bigint values as strings instead of throwing", () => {
    expect(serializeSqlRows({ rows: [{ n: 12n }] })).toBe('[{"n":"12"}]');
  });
});
