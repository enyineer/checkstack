import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { defineAccessRule, proc } from "@checkstack/common";
import {
  buildDetail,
  buildOverview,
  collectEntries,
  deriveSchemaNotes,
  summarizeEntry,
} from "./catalog";
import { createApiDocsService } from "./router";

const listRule = defineAccessRule({ plugin: { pluginId: "demo" }, label: "Thing", labelPlural: "Things", resource: "thing", level: "read", description: "Read things" });
const manageRule = defineAccessRule({ plugin: { pluginId: "demo" }, label: "Thing", labelPlural: "Things", resource: "thing", level: "manage", description: "Manage things" });

const contract = {
  listThings: proc({
    userType: "authenticated",
    docs: { summary: "List the things" },
    access: [listRule],
    ai: { title: "Test tool", effect: "read", description: "List the things. Use {{tool:demo.getThing}} for one." },
  })
    .input(z.object({ limit: z.number().int().min(1).max(100).default(20), offset: z.number().int().min(0).default(0) }))
    .output(z.object({ items: z.array(z.object({ id: z.string().uuid() })), total: z.number(), limit: z.number(), offset: z.number() })),
  createThing: proc({
    operationType: "mutation",
    userType: "authenticated",
    ai: { exclude: "Test fixture." },
    access: [manageRule],
    instanceAccess: { by: "create", teamIdParam: "teamId", idField: "id" },
    docs: {
      summary: "Create a thing",
      sideEffects: ["Notifies the owning team."],
      idempotent: false,
      errors: [{ code: "CONFLICT", when: "The name exists." }],
    },
    deprecated: { since: "1.2.0", use: "demo.createThingV2" },
  })
    .input(z.object({ name: z.string().min(1), at: z.date().optional() }))
    .output(z.object({ id: z.string().uuid() })),
  internalPing: proc({
    operationType: "query",
    userType: "service",
    access: [],
    docs: { summary: "Backend-only liveness ping" },
  }).output(z.object({ ok: z.boolean() })),
};

const contracts = new Map<string, unknown>([["demo", contract]]);
const registry = {
  getContracts: () => contracts as never,
  getVersion: () => 2,
  getPluginTitle: (id: string) => (id === "demo" ? "Demo things" : undefined),
  onChange: () => () => {},
};
const service = createApiDocsService({
  registry,
  getBaseUrl: () => "http://localhost:5173/",
  keyPageUrl: "/settings/access/applications",
});

describe("summarize and detail", () => {
  const entries = collectEntries({ contracts, getVersion: () => 2 });
  it("lists every procedure sorted, with versioned REST paths", () => {
    expect(entries.map((e) => e.procedure)).toEqual(["createThing", "internalPing", "listThings"]);
    const summary = summarizeEntry({ entry: entries[2]!, pluginTitle: "Demo things" });
    expect(summary).toMatchObject({
      id: "demo.listThings",
      method: "GET",
      path: "/rest/demo/v2/listThings",
      summary: "List the things",
      effect: "read",
      externallyAccessible: true,
      accessRules: ["demo.thing.read"],
    });
  });

  it("derives pagination notes and examples for a paginated read", () => {
    const detail = buildDetail({ entry: entries[2]!, pluginTitle: "Demo things", baseUrl: "http://x" });
    expect(detail.notes.join(" ")).toContain("Paginated");
    expect(detail.notes.join(" ")).toContain("1 to 100, default 20");
    expect(detail.description).toContain("`demo.getThing`");
    expect(detail.requests.curl).toContain("limit=20&offset=0");
    expect(detail.exampleOutput).toMatchObject({ total: 0 });
    expect(detail.idempotent).toBe(true);
  });

  it("documents a write: side effects, errors, deprecation, team scoping, body encoding", () => {
    const detail = buildDetail({ entry: entries[0]!, pluginTitle: "Demo things", baseUrl: "http://x" });
    expect(detail.sideEffects).toEqual(["Notifies the owning team."]);
    expect(detail.idempotent).toBe(false);
    expect(detail.errors.map((e) => e.code)).toEqual(["CONFLICT", "BAD_REQUEST", "UNAUTHORIZED", "FORBIDDEN"]);
    expect(detail.deprecated?.use).toBe("demo.createThingV2");
    expect(detail.notes[0]).toContain("Deprecated since 1.2.0");
    expect(detail.inputEncoding).toBe("body");
    expect(detail.authorization.globalRules).toEqual(["demo.thing.manage"]);
    // A team-scoped caller is explained, not excluded.
    expect(detail.authorization.instance.join(" ")).toMatch(/team|grant/i);
    expect(detail.requests.sdk).toContain("client.demo.createThing(");
    // Dates are documented as date-time strings.
    expect(JSON.stringify(detail.inputSchema)).toContain("date-time");
  });

  it("handles an endpoint with no input", () => {
    const detail = buildDetail({ entry: entries[1]!, pluginTitle: "Demo things", baseUrl: "http://x" });
    expect(detail.inputSchema).toBeNull();
    expect(detail.requests.sdk).toContain("internalPing()");
    expect(detail.externallyAccessible).toBe(false);
  });
});

describe("gateOf", () => {
  const entries = collectEntries({ contracts });
  it("serializes the derived gate with qualified ids", () => {
    const create = summarizeEntry({ entry: entries[0]!, pluginTitle: "x" });
    expect(create.gate).toMatchObject({ kind: "create", ruleId: "demo.thing.manage", objectType: "demo.thing" });
    expect(summarizeEntry({ entry: entries[1]!, pluginTitle: "x" }).gate).toEqual({ kind: "none" });
    expect(summarizeEntry({ entry: entries[2]!, pluginTitle: "x" }).gate.kind).toBe("global");
  });
});

describe("deriveSchemaNotes", () => {
  it("notes an optional-input endpoint and a bare limit", () => {
    const notes = deriveSchemaNotes({
      input: { type: "object", properties: { limit: { type: "integer", maximum: 500 } } },
      output: null,
    });
    expect(notes[0]).toContain("at most 500");
    expect(notes[1]).toContain("optional");
  });
});

describe("overview", () => {
  it("counts plugins and external endpoints and fills the key page url", () => {
    const overview = buildOverview({
      entries: collectEntries({ contracts }),
      titleOf: () => "Demo things",
      baseUrl: "http://localhost:5173/",
      keyPageUrl: "/settings/access/applications",
    });
    expect(overview.restBase).toBe("http://localhost:5173/rest");
    expect(overview.plugins).toEqual([
      { id: "demo", title: "Demo things", version: 1, endpointCount: 3, externalEndpointCount: 2 },
    ]);
    expect(overview.totals).toEqual({ endpoints: 3, external: 2, deprecated: 1 });
    expect(overview.authentication.createKeyAt).toBe("http://localhost:5173/settings/access/applications");
    expect(overview.sections.find((s) => s.id === "versioning")?.body).toContain("http://localhost:5173/rest/<plugin>");
  });
});

describe("service", () => {
  it("searches externally accessible endpoints by default and ranks by name", () => {
    expect(service.search({}).endpoints.map((e) => e.id)).toEqual(["demo.createThing", "demo.listThings"]);
    expect(service.search({ query: "create" }).endpoints[0]?.id).toBe("demo.createThing");
    expect(service.search({ includeInternal: true }).total).toBe(3);
    expect(service.search({ effect: "read" }).endpoints.map((e) => e.id)).toEqual(["demo.listThings"]);
    expect(service.search({ plugin: "other" }).total).toBe(0);
    expect(service.search({ limit: 1, offset: 1 }).endpoints).toHaveLength(1);
  });
  it("returns undefined for an unknown endpoint", () => {
    expect(service.getEndpoint({ plugin: "demo", procedure: "nope" })).toBeUndefined();
    expect(service.getEndpoint({ plugin: "demo", procedure: "listThings" })?.pluginTitle).toBe("Demo things");
  });
});
