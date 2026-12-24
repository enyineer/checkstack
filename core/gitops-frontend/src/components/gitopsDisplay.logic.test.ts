import { describe, expect, it } from "bun:test";
import {
  deletionPolicyLabel,
  entityDisplayName,
  kindLabel,
  provenanceStatusLabel,
} from "./gitopsDisplay.logic";

describe("gitops display", () => {
  it("never shows the raw deletion policy enum", () => {
    expect(deletionPolicyLabel({ policy: "orphan" })).toBe("Keep removed items");
    expect(deletionPolicyLabel({ policy: "auto" })).toBe("Delete removed items");
  });

  it("capitalizes statuses like the summary tiles", () => {
    expect(provenanceStatusLabel({ status: "synced" })).toBe("Synced");
    expect(provenanceStatusLabel({ status: "orphaned" })).toBe("No longer in Git");
  });

  it("splits a camel-case kind into words", () => {
    expect(kindLabel({ kind: "HealthCheck" })).toBe("Health check");
    expect(kindLabel({ kind: "Healthcheck" })).toBe("Health check");
    expect(kindLabel({ kind: "System" })).toBe("System");
  });

  it("prefers the manifest title to the manifest name", () => {
    expect(entityDisplayName({ entityName: "ledger-1a2b", entityTitle: "Ledger service" })).toBe(
      "Ledger service",
    );
    expect(entityDisplayName({ entityName: "ledger-1a2b" })).toBe("ledger-1a2b");
  });
});
