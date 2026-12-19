import { describe, expect, it } from "bun:test";
import {
  auditPreviewSpec,
  extractPreviewPlaceholders,
  readPreviewPath,
  renderPreviewSummary,
} from "./ai-preview";

describe("readPreviewPath", () => {
  it("reads nested paths and array lengths", () => {
    const root = { data: { name: "api" }, ids: ["a", "b"] };
    expect(readPreviewPath({ root, path: "data.name" })).toBe("api");
    expect(readPreviewPath({ root, path: "ids.length" })).toBe(2);
  });

  it("is undefined for anything missing", () => {
    expect(readPreviewPath({ root: undefined, path: "a" })).toBeUndefined();
    expect(readPreviewPath({ root: { a: null }, path: "a.b" })).toBeUndefined();
    expect(readPreviewPath({ root: { a: 1 }, path: "a.b" })).toBeUndefined();
  });
});

describe("renderPreviewSummary", () => {
  it("fills input and current placeholders", () => {
    expect(
      renderPreviewSummary({
        template: 'Update "{current.title}" to {input.severity}.',
        input: { severity: "major" },
        current: { title: "DB down" },
      }),
    ).toBe('Update "DB down" to major.');
  });

  it("renders a missing value as ? and never throws", () => {
    expect(
      renderPreviewSummary({ template: "Delete {current.name}.", input: {} }),
    ).toBe("Delete ?.");
  });

  it("drops an optional group when a placeholder inside is empty", () => {
    const template = 'Create "{input.name}"[ ({input.description})].';
    expect(
      renderPreviewSummary({ template, input: { name: "api" } }),
    ).toBe('Create "api".');
    expect(
      renderPreviewSummary({
        template,
        input: { name: "api", description: "payments" },
      }),
    ).toBe('Create "api" (payments).');
  });

  it("prints a flag's text only when it is set", () => {
    const template = "Create{input.quiet? (notifications suppressed)}.";
    expect(renderPreviewSummary({ template, input: { quiet: true } })).toBe(
      "Create (notifications suppressed).",
    );
    expect(renderPreviewSummary({ template, input: { quiet: false } })).toBe(
      "Create.",
    );
    expect(renderPreviewSummary({ template, input: {} })).toBe("Create.");
  });

  it("formats dates as ISO strings and counts arrays", () => {
    expect(
      renderPreviewSummary({
        template: "From {input.at} for {input.ids.length} system(s).",
        input: { at: new Date("2026-01-02T03:04:05.000Z"), ids: ["a", "b"] },
      }),
    ).toBe("From 2026-01-02T03:04:05.000Z for 2 system(s).");
  });
});

describe("extractPreviewPlaceholders", () => {
  it("lists scope and path, including the flag form", () => {
    expect(
      extractPreviewPlaceholders({
        template: "{input.a} {current.b.c}{input.d? x}",
      }),
    ).toEqual([
      { scope: "input", path: "a" },
      { scope: "current", path: "b.c" },
      { scope: "input", path: "d" },
    ]);
  });
});

describe("auditPreviewSpec", () => {
  it("accepts a complete spec", () => {
    expect(
      auditPreviewSpec({
        preview: {
          summary: 'Update "{current.name}".',
          current: {
            procedure: "getThing",
            args: { id: "id" },
            notFound: "No thing with that id. List things first.",
          },
          diff: { name: "name" },
        },
      }),
    ).toEqual([]);
  });

  it("reports every issue at once", () => {
    const problems = auditPreviewSpec({
      preview: {
        summary: 'Update "{current.name}".',
        diff: {},
      },
    });
    expect(problems).toHaveLength(3);
    expect(problems.join(" ")).toContain("{current.*}");
    expect(problems.join(" ")).toContain("needs `ai.preview.current`");
    expect(problems.join(" ")).toContain("at least one field");
  });

  it("requires a summary", () => {
    expect(auditPreviewSpec({ preview: { summary: " " } })).toHaveLength(1);
  });
});
