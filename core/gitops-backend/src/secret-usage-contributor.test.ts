import { describe, expect, it } from "bun:test";
import { provenanceRowsToCandidates } from "./secret-usage-contributor";

const rows = [
  {
    id: "p1",
    namespace: "checkstack.dev",
    kind: "HealthCheck",
    entityName: "orders",
    repository: "infra",
    filePath: "checks/orders.yaml",
    secretRefs: ["DB_PASS", "DB_PASS", "API_KEY"],
  },
  {
    id: "p2",
    namespace: "checkstack.dev",
    kind: "Automation",
    entityName: "nightly",
    repository: "infra",
    filePath: "automations/nightly.yaml",
    secretRefs: null,
  },
];

describe("provenanceRowsToCandidates", () => {
  it("emits one candidate per distinct secret per entry", () => {
    const candidates = provenanceRowsToCandidates({ rows });
    expect(candidates.map((c) => c.secretName).toSorted()).toEqual([
      "API_KEY",
      "DB_PASS",
    ]);
    expect(candidates[0]).toMatchObject({
      objectType: "gitops.provenance",
      objectId: "p1",
      objectName: "HealthCheck orders",
      fieldPath: "infra:checks/orders.yaml",
    });
  });

  it("narrows to requested names", () => {
    expect(
      provenanceRowsToCandidates({ rows, secretNames: ["API_KEY"] }).map(
        (c) => c.secretName,
      ),
    ).toEqual(["API_KEY"]);
  });
});
