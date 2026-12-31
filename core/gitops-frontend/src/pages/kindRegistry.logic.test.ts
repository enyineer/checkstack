import { describe, expect, it } from "bun:test";
import type { KindDescription } from "@checkstack/gitops-common";
import {
  exampleFileName,
  groupKinds,
  kindMatches,
  parseSelection,
  selectionToSearch,
} from "./kindRegistry.logic";

const make = ({
  kind,
  plugin,
  summary,
  namespaces = [],
  apiVersion = "checkstack.dev/v1",
}: {
  apiVersion?: string;
  kind: string;
  plugin?: string;
  summary?: string;
  namespaces?: string[];
}) =>
  ({
    apiVersion,
    kind,
    plugin: plugin ? { id: plugin.toLowerCase(), title: plugin } : undefined,
    docs: summary ? { summary } : undefined,
    extensions: namespaces.map((namespace) => ({ namespace })),
  }) as unknown as KindDescription;

const kinds = [
  make({ kind: "SLO", plugin: "SLOs", summary: "A reliability target", namespaces: [] }),
  make({ kind: "System", plugin: "Systems", summary: "Something you monitor", namespaces: ["healthchecks"] }),
  make({ kind: "Group", plugin: "Systems" }),
  make({ kind: "Mystery" }),
];

describe("groupKinds", () => {
  it("groups by plugin title, sorted, with Other last", () => {
    const groups = groupKinds({ kinds, query: "" });
    expect(groups.map((g) => g.title)).toEqual(["SLOs", "Systems", "Other"]);
    expect(groups[1]?.kinds.map((k) => k.kind)).toEqual(["Group", "System"]);
  });

  it("finds a kind by the name on the screen", () => {
    expect(kindMatches({ kind: make({ kind: "HealthCheck" }), query: "health check" })).toBe(true);
  });

  it("searches name, summary, plugin and extension namespace", () => {
    expect(groupKinds({ kinds, query: "reliability" })[0]?.kinds[0]?.kind).toBe("SLO");
    expect(kindMatches({ kind: kinds[1]!, query: "healthchecks" })).toBe(true);
    expect(groupKinds({ kinds, query: "zzz" })).toEqual([]);
  });
});

describe("selection", () => {
  it("parses and round-trips deep links", () => {
    const sel = parseSelection({ search: new URLSearchParams("kind=System&tab=fields"), kinds });
    expect(sel).toEqual({ view: "kind", kind: "System", tab: "fields" });
    expect(selectionToSearch({ selection: sel })).toBe("kind=System&tab=fields");
    expect(parseSelection({ search: new URLSearchParams("kind=Nope"), kinds }).view).toBe("overview");
    expect(parseSelection({ search: new URLSearchParams("view=validate"), kinds }).view).toBe("validate");
    expect(selectionToSearch({ selection: { view: "overview", tab: "about" } })).toBe("");
  });
});

describe("helpers", () => {
  it("builds a file name", () => {
    expect(exampleFileName({ kind: "SLO" })).toBe("slo.yaml");
    expect(exampleFileName({ kind: "HealthCheck" })).toBe("health-check.yaml");
  });
});

describe("kinds of another namespace", () => {
  const both = [make({ kind: "System" }), make({ kind: "System", apiVersion: "acme.com/v1" })];

  it("keeps our URL and names the namespace of the other", () => {
    for (const query of ["kind=System", "kind=System&namespace=acme.com"]) {
      const selection = parseSelection({ search: new URLSearchParams(query), kinds: both });
      expect(selectionToSearch({ selection })).toBe(query);
    }
    expect(
      parseSelection({ search: new URLSearchParams("kind=System&namespace=other.com"), kinds: both }).view,
    ).toBe("overview");
  });

  it("is found by the name on the screen, namespace included", () => {
    expect(kindMatches({ kind: both[1]!, query: "system (acme.com)" })).toBe(true);
    expect(kindMatches({ kind: both[0]!, query: "acme" })).toBe(false);
  });
});
