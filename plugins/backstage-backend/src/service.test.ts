import { describe, expect, it } from "bun:test";

import {
  buildEntityLinkResolution,
  canonicalEntityRef,
  suggestFor,
  toClaim,
  type BackstageLinkRow,
} from "./service";

const boundIds = (r: { subjects: Array<{ id: string; bound: boolean }> }) =>
  r.subjects.filter((s) => s.bound).map((s) => s.id);
const readableIds = (r: { subjects: Array<{ id: string; readable: boolean }> }) =>
  r.subjects.filter((s) => s.readable).map((s) => s.id);
const namesOf = (r: { subjects: Array<{ id: string; name?: string }> }) =>
  Object.fromEntries(
    r.subjects.flatMap((s) => (s.name === undefined ? [] : [[s.id, s.name]])),
  );


function row(overrides: Partial<BackstageLinkRow>): BackstageLinkRow {
  return {
    entityRef: "component:default/payments-api",
    systemId: "sys_1",
    location: "url:https://github.com/acme/payments/catalog-info.yaml",
    provenance: "annotation",
    ignored: false,
    ignoredBy: null,
    ignoredAt: null,
    reason: null,
    reportedAt: new Date("2026-01-01T00:00:00.000Z"),
    ...overrides,
  };
}

describe("canonicalEntityRef", () => {
  it("keeps a well-formed ref and returns a malformed one unchanged", () => {
    expect(canonicalEntityRef({ entityRef: "component:default/x" })).toBe("component:default/x");
    expect(canonicalEntityRef({ entityRef: "nope" })).toBe("nope");
  });

  it("is one key for every case, as Backstage compares refs", () => {
    expect(canonicalEntityRef({ entityRef: "Component:Default/PaymentsAPI" })).toBe(
      "component:default/paymentsapi",
    );
  });
});

describe("suggestFor", () => {
  const systems = [
    { id: "sys_1", name: "Payments API" },
    { id: "sys_2", name: "Search" },
  ];

  it("suggests a readable system whose normalized name matches", () => {
    const suggestions = suggestFor({
      entityRef: "component:default/payments-api",
      systems,
      linkedSystemIds: new Set(),
    });
    expect(suggestions.map((s) => s.systemId)).toEqual(["sys_1"]);
    expect(suggestions[0]!.reason).toBe("similar-name");
  });

  it("never suggests a system the entity already links to", () => {
    const suggestions = suggestFor({
      entityRef: "component:default/payments-api",
      systems,
      linkedSystemIds: new Set(["sys_1"]),
    });
    expect(suggestions).toEqual([]);
  });
});

describe("buildEntityLinkResolution", () => {
  it("returns readable annotation links and the bound vs readable split", () => {
    const resolution = buildEntityLinkResolution({
      entityRefs: ["component:default/payments-api"],
      storedLinks: [row({})],
      systems: [{ id: "sys_1", name: "Payments API" }],
    });
    expect(boundIds(resolution)).toEqual(["sys_1"]);
    expect(readableIds(resolution)).toEqual(["sys_1"]);
    const annotation = resolution.links.find((l) => l.provenance === "annotation");
    expect(annotation).toMatchObject({
      entityRef: "component:default/payments-api",
      systemId: "sys_1",
      verified: true,
    });
  });

  it("keeps a bound but unreadable system out of the links but in boundSystemIds", () => {
    const resolution = buildEntityLinkResolution({
      entityRefs: [],
      storedLinks: [row({})],
      systems: [],
    });
    expect(boundIds(resolution)).toEqual(["sys_1"]);
    expect(readableIds(resolution)).toEqual([]);
    expect(resolution.links).toEqual([]);
  });

  it("omits an ignored annotation link", () => {
    const resolution = buildEntityLinkResolution({
      entityRefs: [],
      storedLinks: [row({ ignored: true, ignoredBy: "u1", ignoredAt: new Date() })],
      systems: [{ id: "sys_1", name: "Payments API" }],
    });
    expect(resolution.links.filter((l) => l.provenance === "annotation")).toEqual([]);
    // Nor may the rejected system feed the widgets of the component's page.
    expect(resolution.subjects).toEqual([]);
  });

  it("adds a suggestion for a readable system that matches the entity name", () => {
    const resolution = buildEntityLinkResolution({
      entityRefs: ["component:default/search"],
      storedLinks: [],
      systems: [{ id: "sys_2", name: "Search" }],
    });
    expect(resolution.links).toEqual([
      {
        entityRef: "component:default/search",
        systemId: "sys_2",
        systemName: "Search",
        provenance: "suggestion",
        verified: false,
        environment: "production",
      },
    ]);
  });

  it("emits the imported provenance for an import-created link", () => {
    const resolution = buildEntityLinkResolution({
      entityRefs: [],
      storedLinks: [row({ provenance: "imported" })],
      systems: [{ id: "sys_1", name: "Payments API" }],
    });
    expect(resolution.links[0]).toMatchObject({
      entityRef: "component:default/payments-api",
      systemId: "sys_1",
      provenance: "imported",
      verified: true,
    });
  });
});

describe("toClaim", () => {
  it("renders the provenance as a readable source with its link", () => {
    const claim = toClaim({ row: row({}), systemName: "Payments API" });
    expect(claim.location).toBe("catalog-info.yaml in acme/payments");
    expect(claim.sourceUrl).toBe(
      "https://github.com/acme/payments/catalog-info.yaml",
    );
    expect(claim.ignored).toBe(false);
  });

  it("carries the audit fields of an ignored link", () => {
    const claim = toClaim({
      row: row({ ignored: true, ignoredBy: "u1", ignoredAt: new Date("2026-02-01T00:00:00.000Z") }),
      systemName: "Payments API",
    });
    expect(claim.ignoredBy).toBe("u1");
    expect(claim.ignoredAt).toBe("2026-02-01T00:00:00.000Z");
  });
});
