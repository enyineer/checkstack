import { describe, expect, it } from "bun:test";
import type { EntityEnvelope } from "./entity-envelope";
import {
  allowsDeprecatedSpelling,
  formatDeprecationWarning,
  isDeprecationWarning,
  upgradeDeprecatedSpelling,
} from "./deprecated-spelling";

const isCheckstackKind = (kind: string) => ["System", "Group"].includes(kind);

const upgrade = (entity: EntityEnvelope) =>
  upgradeDeprecatedSpelling({ entity, isCheckstackKind });

const system = (spec: Record<string, unknown>, apiVersion = "checkstack.dev/v1"): EntityEnvelope => ({
  apiVersion,
  kind: "System",
  metadata: { name: "shop" },
  spec,
});

describe("upgradeDeprecatedSpelling", () => {
  it("leaves the current form alone", () => {
    const entity = system({
      groups: [{ apiVersion: "checkstack.dev/v1", kind: "Group", name: "payments" }],
    });
    expect(upgrade(entity)).toEqual({ entity, deprecations: [] });
  });

  for (const alias of ["checkstack.io/v1", "checkstack.io/v1alpha1"]) {
    it(`rewrites ${alias} on a document and in a reference`, () => {
      const result = upgrade(
        system({ groups: [{ apiVersion: alias, kind: "Group", name: "payments" }] }, alias),
      );
      expect(result.entity.apiVersion).toBe("checkstack.dev/v1");
      expect(result.entity.spec).toEqual({
        groups: [{ apiVersion: "checkstack.dev/v1", kind: "Group", name: "payments" }],
      });
      expect(result.deprecations).toEqual([
        { path: "apiVersion", fix: `write checkstack.dev/v1 instead of ${alias}` },
        { path: "spec.groups[0].apiVersion", fix: `write checkstack.dev/v1 instead of ${alias}` },
      ]);
    });
  }

  it("fills in a reference without apiVersion and names the place", () => {
    const result = upgrade(system({ systemRef: { kind: "System", name: "db" } }));
    expect(result.entity.spec).toEqual({
      systemRef: { apiVersion: "checkstack.dev/v1", kind: "System", name: "db" },
    });
    expect(result.deprecations.map((d) => formatDeprecationWarning(d))).toEqual([
      "Deprecated spelling, spec.systemRef: add apiVersion: checkstack.dev/v1",
    ]);
    expect(isDeprecationWarning(formatDeprecationWarning(result.deprecations[0]))).toBe(true);
  });

  it("does not touch data that merely has a kind and a name", () => {
    const entity = system({ config: { kind: "job", name: "build" } });
    expect(upgrade(entity)).toEqual({ entity, deprecations: [] });
  });
});

describe("allowsDeprecatedSpelling", () => {
  const yes = { deprecatedSpellingAllowed: true, tracksObject: true };
  const no = { deprecatedSpellingAllowed: false, tracksObject: true };

  it("is false for a new object", () => {
    expect(allowsDeprecatedSpelling({ row: undefined, detached: undefined })).toBe(false);
  });

  it("is not hidden by a row that tracks no object yet", () => {
    const failed = { deprecatedSpellingAllowed: false, tracksObject: false };
    expect(allowsDeprecatedSpelling({ row: failed, detached: yes })).toBe(true);
  });

  it("lets the row decide, then the detached object", () => {
    expect(allowsDeprecatedSpelling({ row: yes, detached: undefined })).toBe(true);
    expect(allowsDeprecatedSpelling({ row: no, detached: yes })).toBe(false);
    expect(allowsDeprecatedSpelling({ row: undefined, detached: yes })).toBe(true);
  });
});
