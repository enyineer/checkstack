import { describe, expect, it } from "bun:test";
import type {
  ArtifactTypeInfo,
  ListedArtifact,
} from "@checkstack/automation-common";
import {
  ARTIFACTS_PAGE_SIZE,
  artifactDataEntries,
  artifactFiltersToParams,
  artifactTypeLabel,
  artifactTypeOptions,
  artifactsPageInput,
  distinctArtifactKeys,
  humanizeFieldName,
  mergeArtifactPages,
  nextArtifactsCursor,
  parseArtifactFilters,
  toArtifactRow,
} from "./artifacts.logic";

const TYPES: ArtifactTypeInfo[] = [
  {
    qualifiedId: "incident.incident",
    displayName: "Incident",
    ownerPluginId: "incident",
    schema: {
      type: "object",
      properties: { incidentId: { type: "string", title: "Incident" } },
    },
  },
  {
    qualifiedId: "integration-jira.issue",
    displayName: "Jira issue",
    ownerPluginId: "integration-jira",
    schema: { type: "object" },
  },
];

function artifact(overrides: Partial<ListedArtifact> = {}): ListedArtifact {
  return {
    id: "art-1",
    automationId: "auto-1",
    automationName: "Open incidents",
    runId: "run-1",
    stepId: "step-1",
    actionId: "open_incident",
    artifactType: "incident.incident",
    data: { incidentId: "inc-1" },
    contextKey: null,
    key: "sys-1",
    createdAt: new Date("2026-12-01T10:00:00Z"),
    ...overrides,
  };
}

describe("artifact filters in the URL", () => {
  it("defaults to open with no type or key", () => {
    expect(parseArtifactFilters({ params: new URLSearchParams() })).toEqual({
      state: "open",
      type: undefined,
      key: undefined,
    });
  });

  it("reads state, type and key", () => {
    const params = new URLSearchParams("state=closed&type=incident.incident&key=sys-1");
    expect(parseArtifactFilters({ params })).toEqual({
      state: "closed",
      type: "incident.incident",
      key: "sys-1",
    });
  });

  it("falls back on an unknown state and drops empty values", () => {
    const params = new URLSearchParams("state=bogus&type=%20&key=");
    expect(parseArtifactFilters({ params })).toEqual({
      state: "open",
      type: undefined,
      key: undefined,
    });
  });

  it("round-trips and leaves the default state out of the URL", () => {
    expect(
      artifactFiltersToParams({ filters: { state: "open" } }).toString(),
    ).toBe("");
    const params = artifactFiltersToParams({
      filters: { state: "any", type: "incident.incident", key: "sys-1" },
    });
    expect(parseArtifactFilters({ params })).toEqual({
      state: "any",
      type: "incident.incident",
      key: "sys-1",
    });
  });
});

describe("cursor paging", () => {
  it("builds the page input with the cursor only after the first page", () => {
    expect(
      artifactsPageInput({
        automationId: "auto-1",
        filters: { state: "open" },
        cursor: undefined,
      }),
    ).toEqual({ automationId: "auto-1", state: "open", limit: ARTIFACTS_PAGE_SIZE });
    expect(
      artifactsPageInput({
        automationId: "auto-1",
        filters: { state: "closed", type: "incident.incident", key: "sys-1" },
        cursor: "c2",
      }),
    ).toEqual({
      automationId: "auto-1",
      state: "closed",
      limit: ARTIFACTS_PAGE_SIZE,
      type: "incident.incident",
      key: "sys-1",
      cursor: "c2",
    });
  });

  it("stops on the last page", () => {
    expect(nextArtifactsCursor({ lastPage: { nextCursor: "c2" } })).toBe("c2");
    expect(nextArtifactsCursor({ lastPage: { nextCursor: null } })).toBeUndefined();
    expect(nextArtifactsCursor({ lastPage: undefined })).toBeUndefined();
  });

  it("merges pages in order and shows an artifact once", () => {
    const merged = mergeArtifactPages({
      pages: [
        { items: [artifact({ id: "a" }), artifact({ id: "b" })] },
        { items: [artifact({ id: "b" }), artifact({ id: "c" })] },
      ],
    });
    expect(merged.map((item) => item.id)).toEqual(["a", "b", "c"]);
    expect(mergeArtifactPages({ pages: undefined })).toEqual([]);
  });
});

describe("type labels", () => {
  it("uses the registered display name", () => {
    expect(artifactTypeLabel({ type: "integration-jira.issue", types: TYPES })).toBe(
      "Jira issue",
    );
  });

  it("falls back to the humanized last segment for an unknown type", () => {
    expect(artifactTypeLabel({ type: "gone-plugin.change_request", types: TYPES })).toBe(
      "Change request",
    );
  });

  it("offers every registered type sorted by label", () => {
    expect(artifactTypeOptions({ types: TYPES })).toEqual([
      { value: "incident.incident", label: "Incident" },
      { value: "integration-jira.issue", label: "Jira issue" },
    ]);
  });
});

describe("row mapping", () => {
  it("links a key that resolves to an entity", () => {
    const row = toArtifactRow({
      artifact: artifact(),
      types: TYPES,
      entityLinks: { "sys-1": { label: "checkout-api", href: "/systems/sys-1" } },
    });
    expect(row.key).toEqual({ kind: "link", label: "checkout-api", href: "/systems/sys-1" });
    expect(row.typeLabel).toBe("Incident");
    expect(row.state).toBe("open");
    expect(row.runHref).toBe("/automations/auto-1/runs/run-1");
    expect(row.schema).toEqual(TYPES[0].schema);
  });

  it("shows a key that is no entity as text, and no key as none", () => {
    expect(
      toArtifactRow({ artifact: artifact({ key: "OPS-12" }), types: TYPES, entityLinks: {} })
        .key,
    ).toEqual({ kind: "text", text: "OPS-12" });
    expect(
      toArtifactRow({ artifact: artifact({ key: null }), types: TYPES, entityLinks: {} }).key,
    ).toEqual({ kind: "none" });
  });

  it("marks a closed artifact with its closed time", () => {
    const closedAt = new Date("2026-12-02T10:00:00Z");
    const row = toArtifactRow({
      artifact: artifact({ closedAt }),
      types: TYPES,
      entityLinks: {},
    });
    expect(row.state).toBe("closed");
    expect(row.closedAt).toEqual(closedAt);
  });

  it("collects the distinct keys, sorted", () => {
    expect(
      distinctArtifactKeys({
        artifacts: [{ key: "b" }, { key: null }, { key: "a" }, { key: "b" }],
      }),
    ).toEqual(["a", "b"]);
  });
});

describe("artifact data", () => {
  it("humanizes field names", () => {
    expect(humanizeFieldName({ name: "incidentId" })).toBe("Incident");
    expect(humanizeFieldName({ name: "issue_key" })).toBe("Issue key");
    expect(humanizeFieldName({ name: "" })).toBe("");
  });

  it("flattens nested data with schema titles and readable values", () => {
    const entries = artifactDataEntries({
      data: {
        incidentId: "inc-1",
        issue: { key: "OPS-1", labels: ["a", "b"] },
        systemIds: [],
        resolved: false,
        note: null,
        parts: [{ id: 1 }],
      },
      schema: TYPES[0].schema,
    });
    expect(entries).toEqual([
      { path: "incidentId", label: "Incident", value: "inc-1" },
      { path: "issue.key", label: "Issue · Key", value: "OPS-1" },
      { path: "issue.labels", label: "Issue · Labels", value: "a, b" },
      { path: "systemIds", label: "Systems", value: "-" },
      { path: "resolved", label: "Resolved", value: "No" },
      { path: "note", label: "Note", value: "-" },
      { path: "parts", label: "Parts", value: '[{"id":1}]' },
    ]);
  });

  it("marks entity references (single and array) so they can show by name", () => {
    const entries = artifactDataEntries({
      data: { systemIds: ["sys-1", "sys-2"], groupId: "grp-1", note: "x" },
      schema: {
        type: "object",
        properties: {
          systemIds: {
            type: "array",
            items: { type: "string", "x-entity": "catalog.system" },
          },
          groupId: { type: "string", "x-entity": "catalog.group" },
          note: { type: "string", "x-entity": "not-a-kind" },
        },
      },
    });
    expect(entries.map((entry) => entry.entity)).toEqual([
      { kind: "catalog.system", ids: ["sys-1", "sys-2"] },
      { kind: "catalog.group", ids: ["grp-1"] },
      undefined,
    ]);
  });

  it("shows data nested deeper than the limit as JSON", () => {
    const entries = artifactDataEntries({
      data: { a: { b: { c: { d: { e: 1 } } } } },
      schema: undefined,
    });
    expect(entries).toEqual([{ path: "a.b.c.d", label: "A · B · C · D", value: '{"e":1}' }]);
  });
});

describe("ids and yes/no values", () => {
  const uuid = "0f8fad5b-d9cb-469f-a165-70867728950e";

  it("writes Yes for true and leaves out an id without a name", () => {
    const entries = artifactDataEntries({
      data: { configurationId: uuid, enqueued: true, enabled: false },
      schema: undefined,
    });
    expect(entries.map((entry) => [entry.label, entry.value])).toEqual([
      ["Enqueued", "Yes"],
      ["Enabled", "No"],
    ]);
  });

  it("keeps an id the schema can name", () => {
    const [entry] = artifactDataEntries({
      data: { configurationId: uuid },
      schema: {
        properties: { configurationId: { title: "Health check", "x-entity": "healthcheck.healthcheck" } },
      },
    });
    expect(entry).toMatchObject({
      label: "Health check",
      entity: { kind: "healthcheck.healthcheck", ids: [uuid] },
    });
  });
});
