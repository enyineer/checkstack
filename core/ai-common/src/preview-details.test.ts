import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { field, foreignResourceType, secret, toJsonSchema } from "@checkstack/common";
import {
  buildChangeRows,
  buildPreviewDetails,
  collectDiffResourceIds,
  collectResourceIds,
  humanizeKey,
  type JsonSchemaNode,
} from "./preview-details";

const InputSchema = z.object({
  name: z.string().meta({ title: "Name" }),
  systemId: field.resource({
    label: "System",
    type: foreignResourceType({ qualified: "catalog.system" }),
    action: "manage",
  }),
  severity: field.enum(["minor", "major"] as const, {
    label: "Severity",
    labels: { minor: "Informational", major: "Major" },
  }),
  token: z.string().meta({ "x-secret": true }).optional(),
  tags: z.array(z.string()).optional(),
  notify: z.boolean().optional(),
  config: z.object({ url: z.string() }).optional(),
});

const schema = toJsonSchema(InputSchema, { io: "input" }) as JsonSchemaNode;

describe("humanizeKey", () => {
  it("splits camelCase and drops a trailing id", () => {
    expect(humanizeKey({ key: "intervalSeconds" })).toBe("Interval seconds");
    expect(humanizeKey({ key: "assignToSystemId" })).toBe("Assign to system");
    expect(humanizeKey({ key: "systemIds" })).toBe("System");
    expect(humanizeKey({ key: "id" })).toBe("ID");
  });
});

describe("buildPreviewDetails", () => {
  const value = {
    name: "Checkout API",
    systemId: "0b1c",
    severity: "minor",
    token: "s3cret",
    tags: ["prod", "eu"],
    notify: true,
    config: { url: "https://checkout.example.test" },
    yaml: "name: Checkout API\n",
    empty: {},
  };

  it("uses schema labels, enum labels, resolved names and masks secrets", () => {
    const rows = buildPreviewDetails({
      value,
      schema,
      names: new Map([["0b1c", "Checkout"]]),
    });
    expect(rows).toEqual([
      { label: "Name", value: "Checkout API" },
      { label: "System", value: "Checkout" },
      { label: "Severity", value: "Informational" },
      { label: "Token", value: "(secret, hidden)" },
      { label: "Tags", value: "prod, eu" },
      { label: "Notify", value: "Yes" },
      { label: "Config > URL", value: "https://checkout.example.test" },
      { label: "Empty", value: "None" },
    ]);
  });

  it("still reads without a schema (humanized keys, no yaml copy)", () => {
    const rows = buildPreviewDetails({ value: { strategyId: "x", config: {} } });
    expect(rows).toEqual([
      { label: "Strategy", value: "x" },
      { label: "Config", value: "None" },
    ]);
  });

  it("shows a field the call clears, and leaves out one it does not send", () => {
    expect(
      buildPreviewDetails({
        value: { userId: "u1", roles: [], note: null, title: "", extra: undefined },
      }),
    ).toEqual([
      { label: "User", value: "u1" },
      { label: "Roles", value: "None" },
      { label: "Note", value: "None" },
      { label: "Title", value: "None" },
    ]);
  });

  it("has nothing to say about a call without arguments", () => {
    expect(buildPreviewDetails({ value: {} })).toEqual([]);
  });

  it("marks long or multi-line text as a block", () => {
    const rows = buildPreviewDetails({ value: { script: "a\nb" } });
    expect(rows[0]?.multiline).toBe(true);
  });
});

describe("collectResourceIds", () => {
  it("finds the ids of x-resource fields by type", () => {
    const ids = collectResourceIds({ value: { systemId: "0b1c", name: "x" }, schema });
    expect([...(ids.get("catalog.system") ?? [])]).toEqual(["0b1c"]);
  });
});

describe("a secret that refers to a stored one", () => {
  const value = "x${{ secrets.PROD_DB }}";
  const shown = "(secret, hidden)${{ secrets.PROD_DB }}";

  it("names the stored secret and hides the rest", () => {
    expect(buildPreviewDetails({ value: { token: value }, schema })).toEqual([
      { label: "Token", value: shown },
    ]);
    expect(
      buildChangeRows({ diff: [{ path: "token", before: "old", after: value }], schema }),
    ).toEqual([{ label: "Token", before: "(secret, hidden)", after: shown }]);
  });
});

describe("a secret in a union", () => {
  it("is hidden whichever branch declares it", () => {
    const union = toJsonSchema(
      z.object({
        auth: z.union([
          z.object({ user: z.string() }),
          z.object({ key: secret() }),
        ]),
        headers: z.record(z.string(), secret()),
      }),
      { io: "input" },
    ) as JsonSchemaNode;
    const rows = buildPreviewDetails({
      value: { auth: { key: "s3cret" }, headers: { Token: "s3cret" } },
      schema: union,
    });
    expect(rows.length).toBe(2);
    expect(JSON.stringify(rows)).not.toContain("s3cret");
  });
});

describe("buildChangeRows", () => {
  const updateSchema = toJsonSchema(
    z.object({
      id: z.string(),
      body: z.object({
        intervalSeconds: field.duration({ label: "Runs every", storedAs: "s" }).optional(),
        severity: InputSchema.shape.severity.optional(),
        enabled: z.boolean().optional(),
        systemIds: z.array(InputSchema.shape.systemId).optional(),
        token: secret().optional(),
        collectors: z.array(z.object({ config: z.record(z.string(), z.unknown()) })).optional(),
      }),
    }),
    { io: "input" },
  ) as JsonSchemaNode;
  const rows = (diff: Parameters<typeof buildChangeRows>[0]["diff"]) =>
    buildChangeRows({ diff, schema: updateSchema, names: new Map([["0b1c", "Checkout"]]) });

  it("writes labels, durations, choices and yes / no as the form does", () => {
    expect(
      rows([
        { path: "intervalSeconds", before: 60, after: 120 },
        { path: "severity", before: "minor", after: "major" },
        { path: "enabled", before: false, after: true },
      ]),
    ).toEqual([
      { label: "Runs every", before: "1 minute", after: "2 minutes" },
      { label: "Severity", before: "Informational", after: "Major" },
      { label: "Enabled", before: "No", after: "Yes" },
    ]);
  });

  it("shows names for ids and never a secret", () => {
    expect(rows([{ path: "systemIds[0]", before: undefined, after: "0b1c" }])[0]?.after).toBe(
      "Checkout",
    );
    const secretRow = rows([{ path: "token", before: "old-s3cret", after: "new-s3cret" }]);
    expect(JSON.stringify(secretRow)).not.toContain("s3cret");
  });

  it("reads a path the schema does not describe, without brackets or dots", () => {
    expect(
      rows([{ path: "collectors[1].config.url", before: "https://a", after: "https://b" }]),
    ).toEqual([{ label: "Collectors 2 > URL", before: "https://a", after: "https://b" }]);
    expect(buildChangeRows({ diff: [{ path: "(root)", before: "a", after: "b" }] })[0]?.label).toBe(
      "Value",
    );
  });

  it("keeps the label a tool set, and marks long text", () => {
    expect(
      rows([{ path: "panels.7f3a", label: "Panel CPU load", before: undefined, after: "a\nb" }]),
    ).toEqual([{ label: "Panel CPU load", after: "a\nb", multiline: true }]);
  });

  it("collects the ids of both sides, so the old name is shown too", () => {
    const ids = collectDiffResourceIds({
      diff: [{ path: "systemIds[0]", before: "old-id", after: "0b1c" }],
      schema: updateSchema,
    });
    expect([...(ids.get("catalog.system") ?? [])]).toEqual(["old-id", "0b1c"]);
  });
});

describe("durations in a preview", () => {
  it("are written with their unit", () => {
    const node = toJsonSchema(
      z.object({ intervalSeconds: field.duration({ label: "Runs every", storedAs: "s" }) }),
      { io: "input" },
    ) as JsonSchemaNode;
    expect(buildPreviewDetails({ value: { intervalSeconds: 60 }, schema: node })).toEqual([
      { label: "Runs every", value: "1 minute" },
    ]);
  });
});
