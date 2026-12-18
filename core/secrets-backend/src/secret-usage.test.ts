import { describe, expect, it } from "bun:test";
import type { SecretUsage } from "@checkstack/secrets-common";
import {
  collectSecretReferenceCandidates,
  findSecretReferencePaths,
  type SecretReferenceContributor,
} from "@checkstack/secrets-backend-api";
import {
  aggregateSecretUsage,
  type FilterReadableIds,
} from "./secret-reference";
import { decideSecretDeletion, toSecretListItems } from "./router";

const checks: SecretReferenceContributor = {
  sourceId: "healthcheck",
  kindLabel: "Health check",
  access: {
    pluginMetadata: { pluginId: "healthcheck" },
    rule: { qualifiedId: "healthcheck.configuration.read", resource: "configuration", level: "read" },
  },
  async listReferences() {
    return [
      { secretName: "DB_PASS", objectType: "healthcheck.healthcheck", objectId: "c1", objectName: "Orders DB" },
      { secretName: "DB_PASS", objectType: "healthcheck.healthcheck", objectId: "c2", objectName: "Billing DB" },
      { secretName: "API_KEY", objectType: "healthcheck.healthcheck", objectId: "c2", objectName: "Billing DB" },
    ];
  },
};

const failing: SecretReferenceContributor = {
  ...checks,
  sourceId: "telemetry",
  kindLabel: "Telemetry source",
  async listReferences() {
    throw new Error("db down");
  },
};

/** Principal kinds as a FilterReadableIds: global rule, team grant, neither. */
const globalReader: FilterReadableIds = async ({ ids }) => new Set(ids);
const teamReader: FilterReadableIds = async ({ ids }) =>
  new Set(ids.filter((id) => id === "c1"));
const noAccess: FilterReadableIds = async () => new Set();

describe("aggregateSecretUsage", () => {
  it("shows every reference to a global reader", async () => {
    const usage = await aggregateSecretUsage({
      contributors: [checks],
      filterReadableIds: globalReader,
    });
    expect(usage.references).toHaveLength(3);
    expect(usage.hiddenCounts).toEqual({});
    expect(usage.references[0].sourceId).toBe("healthcheck");
  });

  it("shows only granted objects to a team reader and counts the rest", async () => {
    const usage = await aggregateSecretUsage({
      contributors: [checks],
      filterReadableIds: teamReader,
    });
    expect(usage.references.map((r) => r.objectId)).toEqual(["c1"]);
    expect(usage.hiddenCounts).toEqual({ DB_PASS: 1, API_KEY: 1 });
  });

  it("never leaks names to a caller without access, only counts", async () => {
    const usage = await aggregateSecretUsage({
      contributors: [checks],
      filterReadableIds: noAccess,
    });
    expect(usage.references).toEqual([]);
    expect(usage.hiddenCounts).toEqual({ DB_PASS: 2, API_KEY: 1 });
  });

  it("narrows to the requested secret names", async () => {
    const usage = await aggregateSecretUsage({
      contributors: [checks],
      filterReadableIds: globalReader,
      secretNames: ["API_KEY"],
    });
    expect(usage.references.map((r) => r.secretName)).toEqual(["API_KEY"]);
  });

  it("isolates a failing contributor as an inaccessible source", async () => {
    const errors: string[] = [];
    const usage = await aggregateSecretUsage({
      contributors: [checks, failing],
      filterReadableIds: globalReader,
      onError: ({ sourceId }) => errors.push(sourceId),
    });
    expect(usage.references).toHaveLength(3);
    expect(usage.inaccessibleSources).toEqual(["telemetry"]);
    expect(errors).toEqual(["telemetry"]);
  });
});

describe("decideSecretDeletion", () => {
  const empty: SecretUsage = { references: [], hiddenCounts: {}, inaccessibleSources: [] };

  it("allows deleting an unused secret", () => {
    expect(decideSecretDeletion({ usage: empty, name: "X", force: false })).toEqual({ allowed: true });
  });

  it("blocks on visible references and names them", () => {
    const result = decideSecretDeletion({
      usage: {
        ...empty,
        references: [
          { secretName: "X", sourceId: "automation", kindLabel: "Automation", objectType: "automation.automation", objectId: "a", objectName: "Nightly" },
        ],
      },
      name: "X",
      force: false,
    });
    expect(result.allowed).toBe(false);
    expect(!result.allowed && result.message).toContain('Automation "Nightly"');
  });

  it("blocks on hidden references without naming them", () => {
    const result = decideSecretDeletion({
      usage: { ...empty, hiddenCounts: { X: 2 } },
      name: "X",
      force: false,
    });
    expect(result.allowed).toBe(false);
    expect(!result.allowed && result.message).toContain("2 item(s) you cannot see");
  });

  it("blocks when a source could not be checked", () => {
    expect(
      decideSecretDeletion({
        usage: { ...empty, inaccessibleSources: ["gitops"] },
        name: "X",
        force: false,
      }).allowed,
    ).toBe(false);
  });

  it("force overrides every block", () => {
    expect(
      decideSecretDeletion({
        usage: { ...empty, hiddenCounts: { X: 1 }, inaccessibleSources: ["gitops"] },
        name: "X",
        force: true,
      }).allowed,
    ).toBe(true);
  });
});

describe("toSecretListItems", () => {
  const meta = {
    id: "1",
    name: "DB_PASS",
    description: null,
    hasValue: true,
    backend: "local",
    createdBy: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
  };
  const now = new Date("2026-03-15T00:00:00Z");

  it("prefers Checkstack's own rotation record", () => {
    const rotatedAt = new Date("2026-03-01T00:00:00Z");
    const [item] = toSecretListItems({
      metadata: [meta],
      policies: [{ name: "DB_PASS", rotateEveryDays: 30, rotatedAt }],
      backendWritable: false,
      now,
    });
    expect(item.rotatedAt).toEqual(rotatedAt);
    expect(item.rotationStatus).toBe("ok");
  });

  it("falls back to updatedAt only for a writable backend", () => {
    const [writable] = toSecretListItems({
      metadata: [meta],
      policies: [{ name: "DB_PASS", rotateEveryDays: 30, rotatedAt: null }],
      backendWritable: true,
      now,
    });
    expect(writable.rotationStatus).toBe("overdue");
    const [readThrough] = toSecretListItems({
      metadata: [meta],
      policies: [{ name: "DB_PASS", rotateEveryDays: 30, rotatedAt: null }],
      backendWritable: false,
      now,
    });
    expect(readThrough.rotationStatus).toBe("unknown");
  });

  it("reports 'none' without a policy", () => {
    const [item] = toSecretListItems({ metadata: [meta], policies: [], backendWritable: true, now });
    expect(item.rotationStatus).toBe("none");
    expect(item.rotateEveryDays).toBeNull();
  });
});

describe("findSecretReferencePaths", () => {
  it("finds templates with field paths and bare secretEnv names", () => {
    const found = findSecretReferencePaths({
      value: {
        url: "https://x/${{ secrets.API_KEY }}",
        headers: [{ value: "Bearer ${{ secrets.TOKEN }}" }],
        secretEnv: { DB: "DB_PASS" },
        other: "__connref__abc",
      },
    });
    expect(found).toEqual(
      expect.arrayContaining([
        { secretName: "API_KEY", fieldPath: "url" },
        { secretName: "TOKEN", fieldPath: "headers[0].value" },
        { secretName: "DB_PASS", fieldPath: "secretEnv.DB" },
      ]),
    );
    expect(found).toHaveLength(3);
  });

  it("builds narrowed candidates per object", () => {
    const candidates = collectSecretReferenceCandidates({
      objects: [
        { id: "a", name: "A", value: { x: "${{ secrets.ONE }}", y: "${{ secrets.TWO }}" } },
      ],
      objectType: "demo.thing",
      secretNames: ["TWO"],
    });
    expect(candidates).toEqual([
      { secretName: "TWO", objectType: "demo.thing", objectId: "a", objectName: "A", href: undefined, fieldPath: "y" },
    ]);
  });
});
