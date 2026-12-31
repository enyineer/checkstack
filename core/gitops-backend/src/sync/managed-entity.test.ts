import { describe, expect, it } from "bun:test";
import { parseEntityDocuments } from "./document-parser";
import { managedEntityOf } from "./managed-entity";

const manifest = (title: string) =>
  JSON.stringify({
    apiVersion: "checkstack.dev/v1",
    kind: "System",
    metadata: { name: "payments-api", title },
    spec: {},
  });
const hashOf = (content: string) => parseEntityDocuments({ content }).entities[0]!.contentHash;

const row = {
  entityName: "payments-api",
  entityTitle: "Payments API",
  lastSyncHash: hashOf(manifest("Payments API")),
  status: "synced",
};

describe("managedEntityOf", () => {
  it("carries the name people know", () => {
    expect(managedEntityOf(row)).toMatchObject({ name: "payments-api", title: "Payments API" });
    expect(managedEntityOf({ ...row, entityTitle: null }).title).toBeUndefined();
  });

  it("calls a manifest unchanged exactly when a sync would skip it", () => {
    expect(managedEntityOf(row).isUnchanged({ content: manifest("Payments API") })).toBe(true);
    expect(managedEntityOf(row).isUnchanged({ content: manifest("Payments") })).toBe(false);
    // An object whose last sync failed is applied again.
    expect(
      managedEntityOf({ ...row, status: "error" }).isUnchanged({ content: manifest("Payments API") }),
    ).toBe(false);
  });
});
