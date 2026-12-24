import { describe, expect, it } from "bun:test";
import { provenanceOrigin } from "./provenance-origin.logic";

describe("provenanceOrigin", () => {
  it("names Backstage for an import, whatever the host is called", () => {
    for (const repository of ["backstage.example.com", "portal.example.com", "127.0.0.1:3220"]) {
      expect(
        provenanceOrigin({
          provenance: { repository, filePath: "component:default/ledger-service" },
        }),
      ).toEqual({
        fromBackstage: true,
        title: "Imported from Backstage: ledger-service",
        hint: "Change it in Backstage.",
        linkText: "Open in Backstage",
        location: undefined,
      });
    }
  });

  it("names the file for Git, also in a repository called backstage", () => {
    const origin = provenanceOrigin({
      provenance: { repository: "backstage/config", filePath: ".checkstack/payments.yaml" },
    });
    expect(origin.title).toBe("Managed in Git");
    expect(origin.linkText).toBe("Open the file");
    expect(origin.location).toBe("backstage/config/.checkstack/payments.yaml");
  });
});
