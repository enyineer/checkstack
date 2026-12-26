import { describe, expect, it } from "bun:test";
import { pickResultViewerFiller } from "./slots";

describe("pickResultViewerFiller", () => {
  const fillers = [
    { id: "a", metadata: { viewerKind: "healthcheck.dnsRecords" } },
    { id: "b", metadata: { viewerKind: "healthcheck.tlsCertificateChain", precedence: 1 } },
    { id: "c", metadata: { viewerKind: "healthcheck.tlsCertificateChain", precedence: 5 } },
    { id: "d", metadata: { viewerKind: "healthcheck.tlsCertificateChain", precedence: 5 } },
    { id: "e" },
  ];

  it("picks the highest rank; the first registered wins a tie", () => {
    expect(pickResultViewerFiller({ fillers, viewerKind: "healthcheck.tlsCertificateChain" })?.id).toBe("c");
  });

  it("defaults rank to 0", () => {
    expect(pickResultViewerFiller({ fillers, viewerKind: "healthcheck.dnsRecords" })?.id).toBe("a");
  });

  it("returns undefined without a kind or a match (generic viewer fallback)", () => {
    expect(pickResultViewerFiller({ fillers, viewerKind: undefined })).toBeUndefined();
    expect(pickResultViewerFiller({ fillers, viewerKind: "healthcheck.sqlResultGrid" })).toBeUndefined();
  });
});
