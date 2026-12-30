import { describe, expect, test } from "bun:test";
import {
  catalogDraftIssues,
  catalogDraftPayload,
  catalogUpdatePayload,
  catalogFieldAnchors,
  customFieldReferences,
  customFieldsSummary,
  draftFromSource,
  isCreateMode,
  isDraftDirty,
  saveSummaryLine,
  EMPTY_CATALOG_DRAFT,
} from "./catalog-editor-page.logic";

const anchors = catalogFieldAnchors({ prefix: "system" });
const sections = { name: "basics", fields: "fields" } as const;

describe("isCreateMode", () => {
  test("create and clone save through the create path, edit does not", () => {
    expect(isCreateMode({ mode: "create" })).toBe(true);
    expect(isCreateMode({ mode: "clone" })).toBe(true);
    expect(isCreateMode({ mode: "edit" })).toBe(false);
  });
});

describe("draftFromSource", () => {
  const source = {
    name: "Payments",
    description: "Edge",
    metadata: { baseUrl: "https://x", port: 8080 },
  };

  test("an edit seeds the stored values", () => {
    expect(draftFromSource({ source, mode: "edit" })).toEqual({
      name: "Payments",
      description: "Edge",
      fields: [
        { key: "baseUrl", value: "https://x" },
        { key: "port", value: "8080" },
      ],
    });
  });

  test("a clone suffixes the name so it cannot be saved over its source", () => {
    expect(draftFromSource({ source, mode: "clone" }).name).toBe("Payments (copy)");
  });

  test("no source is an empty draft", () => {
    expect(draftFromSource({ source: undefined, mode: "create" })).toEqual(
      EMPTY_CATALOG_DRAFT,
    );
  });
});

describe("isDraftDirty", () => {
  const baseline = { name: "A", description: "", fields: [] };
  test("unchanged is clean", () => {
    expect(isDraftDirty({ draft: { ...baseline }, baseline })).toBe(false);
  });
  test("a changed name or a new field is dirty", () => {
    expect(isDraftDirty({ draft: { ...baseline, name: "B" }, baseline })).toBe(true);
    expect(
      isDraftDirty({
        draft: { ...baseline, fields: [{ key: "k", value: "v" }] },
        baseline,
      }),
    ).toBe(true);
  });
});

describe("catalogDraftIssues", () => {
  test("a missing name blocks the save and points at the name field", () => {
    expect(
      catalogDraftIssues({
        draft: { ...EMPTY_CATALOG_DRAFT, name: "  " },
        anchors,
        sections,
      }),
    ).toEqual([{ section: "basics", anchor: "system-name", message: "Enter a name." }]);
  });

  test("a repeated custom field key blocks the save in the fields section", () => {
    const issues = catalogDraftIssues({
      draft: {
        name: "Payments",
        description: "",
        fields: [
          { key: "region", value: "eu" },
          { key: "region", value: "us" },
        ],
      },
      anchors,
      sections,
    });
    expect(issues.map((issue) => [issue.section, issue.anchor])).toEqual([
      ["fields", "system-fields"],
    ]);
  });

  test("a valid draft has no issues", () => {
    expect(
      catalogDraftIssues({
        draft: { name: "Payments", description: "", fields: [] },
        anchors,
        sections,
      }),
    ).toEqual([]);
  });
});

describe("catalogDraftPayload", () => {
  test("trims the name, omits an empty description and drops blank keys", () => {
    expect(
      catalogDraftPayload({
        draft: {
          name: "  Payments ",
          description: "   ",
          fields: [
            { key: " region ", value: "eu" },
            { key: "", value: "x" },
          ],
        },
      }),
    ).toEqual({ name: "Payments", metadata: { region: "eu" } });
  });
});

describe("catalogUpdatePayload", () => {
  test("clears an emptied description instead of leaving the stored one", () => {
    const draft = { name: "Payments", description: "  ", fields: [] };
    const source = { name: "Payments", metadata: null };
    expect(catalogUpdatePayload({ draft, source })).toEqual({ name: "Payments", description: null });
    expect(
      catalogUpdatePayload({ draft: { ...draft, description: " Cards " }, source }).description,
    ).toBe("Cards");
  });
});

describe("customFieldReferences", () => {
  const fields = [
    { key: "baseUrl", value: "x" },
    { key: "", value: "y" },
    { key: "baseUrl", value: "z" },
  ];
  test("systems read fields through system.metadata", () => {
    expect(customFieldReferences({ fields, scope: "system" })).toEqual([
      "{{ system.metadata.baseUrl }}",
    ]);
  });
  test("environments read fields through environment", () => {
    expect(customFieldReferences({ fields, scope: "environment" })).toEqual([
      "{{ environment.baseUrl }}",
    ]);
  });
});

describe("customFieldsSummary", () => {
  test("counts the distinct non-blank keys", () => {
    expect(customFieldsSummary({ fields: [] })).toBe("No custom fields");
    expect(customFieldsSummary({ fields: [{ key: "a", value: "" }] })).toBe("1 custom field");
    expect(
      customFieldsSummary({
        fields: [
          { key: "a", value: "" },
          { key: "b", value: "" },
        ],
      }),
    ).toBe("2 custom fields");
  });
});

describe("saveSummaryLine", () => {
  test("never quotes a placeholder when the name is empty", () => {
    const line = saveSummaryLine({
      mode: "create",
      noun: "system",
      name: "  ",
      fields: [],
    });
    expect(line).toBe("Creates a new system.");
    expect(line.toLowerCase()).not.toContain("untitled");
  });

  test("quotes the typed name", () => {
    expect(
      saveSummaryLine({ mode: "update", noun: "environment", name: "Canary", fields: [] }),
    ).toBe('Updates "Canary".');
  });

  test("names the custom fields only when there are some", () => {
    expect(
      saveSummaryLine({
        mode: "create",
        noun: "system",
        name: "Shop",
        fields: [{ key: "region", value: "eu" }],
      }),
    ).toBe('Creates "Shop" with 1 custom field.');
  });

  test("an empty name on update speaks of this item", () => {
    expect(
      saveSummaryLine({ mode: "update", noun: "environment", name: "", fields: [] }),
    ).toBe("Updates this environment.");
  });
});

describe("custom field types", () => {
  const source = {
    name: "Payments",
    metadata: { port: 8080, critical: true, owner: { team: "a" }, region: "eu" },
  };
  const draft = draftFromSource({ source, mode: "edit" });

  test("leaves untouched fields out of the update", () => {
    expect(catalogUpdatePayload({ draft, source })).not.toHaveProperty("metadata");
  });

  test("keeps the type of every field that was not edited", () => {
    const fields = draft.fields.map((row) =>
      row.key === "region" ? { ...row, value: "us" } : row,
    );
    expect(
      catalogUpdatePayload({ draft: { ...draft, fields }, source }).metadata,
    ).toEqual({ ...source.metadata, region: "us" });
    expect(catalogDraftPayload({ draft, source }).metadata).toEqual(source.metadata);
  });
});
