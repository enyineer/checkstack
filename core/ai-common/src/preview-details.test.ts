import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { field, foreignResourceType, secret, toJsonSchema } from "@checkstack/common";
import {
  buildPreviewDetails,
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
      { label: "Config > Url", value: "https://checkout.example.test" },
    ]);
  });

  it("still reads without a schema (humanized keys, no yaml copy, no empties)", () => {
    const rows = buildPreviewDetails({ value: { strategyId: "x", config: {} } });
    expect(rows).toEqual([{ label: "Strategy", value: "x" }]);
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
