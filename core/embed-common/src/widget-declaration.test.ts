import { describe, expect, it } from "bun:test";

import {
  widgetDeclarationSchema,
  widgetDescriptorSchema,
} from "./index";

const declaration = {
  id: "healthcheck.health",
  surface: "entity-card" as const,
  title: "Health",
  appliesTo: { entityKinds: ["component"] },
  dataSource: { procedure: "healthcheck.getBulkSystemHealthStatus", inputMapping: { systemIds: "systemIds" } },
  layout: {
    version: 1 as const,
    root: { type: "badge" as const, text: "Degraded", tone: "warning" as const },
  },
};

describe("widgetDeclarationSchema", () => {
  it("accepts a valid declaration", () => {
    expect(widgetDeclarationSchema.safeParse(declaration).success).toBe(true);
  });

  it("accepts an instance scope and rejects an unknown one", () => {
    expect(
      widgetDeclarationSchema.safeParse({ ...declaration, scope: "instance" }).success,
    ).toBe(true);
    expect(
      widgetDeclarationSchema.safeParse({ ...declaration, scope: "global" }).success,
    ).toBe(false);
  });

  it("rejects an unknown surface", () => {
    expect(
      widgetDeclarationSchema.safeParse({ ...declaration, surface: "sidebar" }).success,
    ).toBe(false);
  });

  it("rejects a declaration whose layout is invalid", () => {
    expect(
      widgetDeclarationSchema.safeParse({
        ...declaration,
        layout: { version: 1, root: { type: "link", text: "x", href: "javascript:1" } },
      }).success,
    ).toBe(false);
  });
});

describe("widgetDescriptorSchema", () => {
  it("drops the internal dataSource wiring", () => {
    const { dataSource: _dropped, ...descriptor } = declaration;
    const parsed = widgetDescriptorSchema.safeParse({
      ...descriptor,
      environment: "production",
    });
    expect(parsed.success).toBe(true);
    expect("dataSource" in (parsed.success ? parsed.data : {})).toBe(false);
  });

  it("strips the internal dataSource wiring from a descriptor", () => {
    const parsed = widgetDescriptorSchema.safeParse({
      ...declaration,
      environment: "production",
    });
    expect(parsed.success).toBe(true);
    expect(parsed.success && "dataSource" in parsed.data).toBe(false);
  });
});
