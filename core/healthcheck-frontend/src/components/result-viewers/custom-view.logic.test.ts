import { describe, expect, it } from "bun:test";
import { customViewTargets } from "./custom-view.logic";

describe("customViewTargets", () => {
  it("targets only value sections whose collector names a viewer kind", () => {
    const targets = customViewTargets({
      sections: [
        { kind: "value", id: "e1", label: "Certificate", value: { daysRemaining: 3 } },
        { kind: "value", id: "e2", label: "HTTP", value: { statusCode: 200 } },
        { kind: "body", id: "e1:body", label: "Body", text: "{}", byteLength: 2 },
        { kind: "value", id: "e3", label: "Odd", value: [1, 2] },
      ],
      viewerKinds: new Map([
        ["e1", "healthcheck.tlsCertificateChain"],
        ["e1:body", "healthcheck.tlsCertificateChain"],
        ["e3", "healthcheck.dnsRecords"],
      ]),
    });
    expect(targets).toEqual([
      { sectionId: "e1", label: "Certificate", viewerKind: "healthcheck.tlsCertificateChain", value: { daysRemaining: 3 } },
    ]);
  });
});
