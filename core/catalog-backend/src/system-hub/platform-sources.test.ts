import { describe, expect, test } from "bun:test";
import { gitopsEventTitle, gitopsSourceLabel } from "./platform-sources";

describe("gitopsSourceLabel", () => {
  test("an imported catalog entity reads as its own name, never host and reference", () => {
    expect(
      gitopsSourceLabel({
        repository: "127.0.0.1:3220",
        filePath: "component:default/ledger-service",
      }),
    ).toBe("ledger-service");
  });

  test("a manifest file reads as file and repository", () => {
    expect(
      gitopsSourceLabel({
        repository: "acme/infra",
        filePath: "systems/checkout.yaml",
      }),
    ).toBe("systems/checkout.yaml (acme/infra)");
  });
});

describe("gitopsEventTitle", () => {
  test("does not leak the host of an imported entity", () => {
    const title = gitopsEventTitle({
      id: "1",
      namespace: "checkstack.dev",
      kind: "System",
      entityId: "s",
      entityName: "ledger-service",
      providerId: "p",
      repository: "127.0.0.1:3220",
      filePath: "component:default/ledger-service",
      at: new Date(),
      hash: "",
      previousHash: null,
      outcome: "created",
      errorMessage: null,
    });
    expect(title).toBe("Created from ledger-service");
    expect(title).not.toContain("127.0.0.1");
  });

  test("never names a commit: a hash says nothing to a reader", () => {
    for (const outcome of ["created", "updated", "deleted", "failed"] as const) {
      const title = gitopsEventTitle({
        id: "1",
        namespace: "checkstack.dev",
        kind: "System",
        entityId: "s",
        entityName: "ledger-service",
        providerId: "p",
        repository: "acme/infra",
        filePath: "systems/ledger.yaml",
        at: new Date(),
        hash: "50a788b1f0c3",
        previousHash: null,
        outcome,
        errorMessage: null,
      });
      expect(title).not.toMatch(/[0-9a-f]{7}/);
    }
  });
});
