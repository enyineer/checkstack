import { describe, expect, it } from "bun:test";
import { pickResultViewerFiller } from "./slots";

describe("pickResultViewerFiller", () => {
  const fillers = [
    { id: "a", metadata: { viewerKind: "dnsRecords" } },
    { id: "b", metadata: { viewerKind: "tlsCertificateChain", precedence: 1 } },
    { id: "c", metadata: { viewerKind: "tlsCertificateChain", precedence: 5 } },
    { id: "d", metadata: { viewerKind: "tlsCertificateChain", precedence: 5 } },
    { id: "e" },
  ];

  it("picks the highest rank; the first registered wins a tie", () => {
    expect(pickResultViewerFiller({ fillers, viewerKind: "tlsCertificateChain" })?.id).toBe("c");
  });

  it("defaults rank to 0", () => {
    expect(pickResultViewerFiller({ fillers, viewerKind: "dnsRecords" })?.id).toBe("a");
  });

  it("returns undefined without a kind or a match (generic viewer fallback)", () => {
    expect(pickResultViewerFiller({ fillers, viewerKind: undefined })).toBeUndefined();
    expect(pickResultViewerFiller({ fillers, viewerKind: "sqlResultGrid" })).toBeUndefined();
  });
});
