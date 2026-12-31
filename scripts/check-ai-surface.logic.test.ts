import { describe, expect, test } from "bun:test";
import { z } from "zod";
import {
  buildToolNameSnapshot,
  checkToolNameStability,
  checkAliases,
  checkApprovalClaims,
  checkBareToolReferences,
  checkCoveredSources,
  checkDefaultAliases,
  checkPlaceholders,
  checkProviderSafeNames,
  checkReservedNames,
  checkSettingsAiTools,
  checkInstructionsLength,
  checkSchemaDescriptions,
  collectSchemaDescriptions,
  checkToolSchemas,
  formatProblems,
  problemsFromSyncReport,
  checkToolTitles,
  checkCardIdFields,
} from "./check-ai-surface.logic";

const known = new Map([
  ["incident.list", "incident_list"],
  ["incident_list", "incident_list"],
  ["healthcheck.getConfigurations", "healthcheck_status"],
]);
const resolveName = (name: string) => known.get(name);

describe("checkInstructionsLength", () => {
  test("flags instructions over the client cutoff", () => {
    const problems = checkInstructionsLength({
      source: "MCP instructions",
      text: "x".repeat(11),
      maxChars: 10,
    });
    expect(problems).toHaveLength(1);
    expect(problems[0]?.kind).toBe("instructions-length");
  });

  test("passes at or under the cutoff", () => {
    expect(
      checkInstructionsLength({ source: "s", text: "x".repeat(10), maxChars: 10 }),
    ).toEqual([]);
  });
});

describe("checkReservedNames", () => {
  test("flags a tool or alias that takes a reserved MCP meta-tool name", () => {
    const problems = checkReservedNames({
      names: ["incident_list", "ai_callTool"],
      reserved: ["ai_callTool", "ai_getGuidance"],
    });
    expect(problems.map((p) => p.subject)).toEqual(["ai_callTool"]);
    expect(problems[0]?.kind).toBe("tool-name");
  });

  test("passes when no name is reserved", () => {
    expect(
      checkReservedNames({ names: ["incident_list"], reserved: ["ai_callTool"] }),
    ).toEqual([]);
  });
});

describe("checkProviderSafeNames", () => {
  test("accepts safe unique names", () => {
    expect(checkProviderSafeNames({ names: ["incident_list", "a-b_1"] })).toEqual(
      [],
    );
  });

  test("flags unsafe characters and duplicates", () => {
    const problems = checkProviderSafeNames({
      names: ["incident.list", "x_y", "x_y"],
    });
    expect(problems.map((p) => p.subject)).toEqual(["incident.list", "x_y"]);
  });
});

describe("checkAliases", () => {
  test("accepts an alias spelled like another real tool (the real name wins)", () => {
    expect(
      checkAliases({
        aliases: new Map([["a.b", "c_d"]]),
        toolNames: new Set(["a_b", "c_d"]),
      }),
    ).toEqual([]);
  });

  test("accepts an alias to its own tool and flags a dangling target", () => {
    expect(
      checkAliases({
        aliases: new Map([["a.b", "a_b"]]),
        toolNames: new Set(["a_b"]),
      }),
    ).toEqual([]);
    expect(
      checkAliases({
        aliases: new Map([["a.b", "gone"]]),
        toolNames: new Set(["a_b"]),
      }),
    ).toHaveLength(1);
  });
});

describe("checkDefaultAliases", () => {
  test("flags a missing or mis-targeted alias", () => {
    const problems = checkDefaultAliases({
      expectations: [
        { alias: "healthcheck.getConfigurations", expectedTarget: "healthcheck_status" },
        { alias: "incident.list", expectedTarget: "other" },
        { alias: "ghost.proc" },
      ],
      resolveName,
    });
    expect(problems.map((p) => p.subject)).toEqual(["incident.list", "ghost.proc"]);
  });
});

describe("checkCoveredSources", () => {
  test("flags a package the guard does not instantiate", () => {
    const problems = checkCoveredSources({
      found: ["catalog-backend", "new-backend"],
      covered: new Set(["catalog-backend"]),
    });
    expect(problems).toHaveLength(1);
    expect(problems[0]?.subject).toBe("new-backend");
  });
});

describe("checkPlaceholders", () => {
  test("accepts dotted names, provider-safe names and aliases", () => {
    const problems = checkPlaceholders({
      texts: [
        {
          source: "tool x",
          text: "{{tool:incident.list}} {{tool:incident_list}} {{tool:healthcheck.getConfigurations}}",
        },
      ],
      resolveName,
    });
    expect(problems).toEqual([]);
  });

  test("reports each unresolved reference once", () => {
    const problems = checkPlaceholders({
      texts: [
        { source: "tool x", text: "{{tool:ghost.tool}} and {{tool:ghost.tool}}" },
      ],
      resolveName,
    });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({
      kind: "unresolved-placeholder",
      subject: "tool x",
    });
  });
});

describe("checkBareToolReferences", () => {
  test("flags a hand-typed dotted tool name", () => {
    const problems = checkBareToolReferences({
      texts: [{ source: "tool x", text: "Find ids with incident.list first." }],
      resolveName,
    });
    expect(problems).toHaveLength(1);
    expect(problems[0]?.message).toContain("{{tool:incident.list}}");
  });

  test("ignores placeholders, resolved names and non-tool dotted text", () => {
    const problems = checkBareToolReferences({
      texts: [
        {
          source: "tool x",
          text: "Use {{tool:incident.list}} then incident_list; see artifacts.foo and e.g. v1.2.",
        },
      ],
      resolveName,
    });
    expect(problems).toEqual([]);
  });
});

describe("checkSchemaDescriptions", () => {
  const toJsonSchema = (schema: z.ZodType) =>
    z.toJSONSchema(schema, { unrepresentable: "any" });
  const toInputJsonSchema = (schema: z.ZodType) =>
    z.toJSONSchema(schema, { io: "input", unrepresentable: "any" });

  test("collects descriptions with their property path", () => {
    const found = collectSchemaDescriptions({
      schema: toJsonSchema(
        z.object({
          id: z.string().describe("The id."),
          nested: z.object({ n: z.number().describe("A count.") }),
        }),
      ),
    });
    expect(found).toEqual([
      { path: "properties.id", text: "The id." },
      { path: "properties.nested.properties.n", text: "A count." },
    ]);
  });

  test("flags a placeholder and a bare tool name in a field description", () => {
    const problems = checkSchemaDescriptions({
      tools: [
        {
          name: "a",
          input: z.object({
            x: z.string().describe("see incident.list"),
            y: z.string().describe("see {{tool:incident.list}}"),
            z: z.string().describe("a plain description"),
          }),
        },
      ],
      toInputJsonSchema,
      toJsonSchema,
      resolveName,
    });
    expect(problems.map((p) => p.kind).toSorted()).toEqual([
      "bare-tool-reference",
      "unresolved-placeholder",
    ]);
  });
});

describe("checkToolSchemas", () => {
  const toJsonSchema = (schema: z.ZodType) =>
    z.toJSONSchema(schema, { unrepresentable: "any" });
  const toInputJsonSchema = (schema: z.ZodType) =>
    z.toJSONSchema(schema, { io: "input", unrepresentable: "any" });

  test("accepts object inputs and any convertible output", () => {
    expect(
      checkToolSchemas({
        tools: [
          {
            name: "a",
            input: z.object({ id: z.string() }),
            output: z.array(z.string()),
          },
        ],
        toInputJsonSchema,
        toJsonSchema,
      }),
    ).toEqual([]);
  });

  test("flags a non-object input schema", () => {
    const problems = checkToolSchemas({
      tools: [{ name: "a", input: z.string() }],
      toInputJsonSchema,
      toJsonSchema,
    });
    expect(problems).toHaveLength(1);
    expect(problems[0]?.kind).toBe("input-schema");
  });

  test("flags a converter that throws, for input and output", () => {
    const problems = checkToolSchemas({
      tools: [{ name: "a", input: z.object({}), output: z.object({}) }],
      toInputJsonSchema: () => {
        throw new Error("boom");
      },
      toJsonSchema: () => {
        throw new Error("boom");
      },
    });
    expect(problems.map((p) => p.kind)).toEqual([
      "input-schema",
      "output-schema",
    ]);
    const outputOnly = checkToolSchemas({
      tools: [{ name: "a", input: z.object({}), output: z.date() }],
      toInputJsonSchema,
      toJsonSchema: (schema) => {
        if (schema instanceof z.ZodDate) throw new Error("date");
        return { type: "object" };
      },
    });
    expect(outputOnly.map((p) => p.kind)).toEqual(["output-schema"]);
  });
});

describe("problemsFromSyncReport / formatProblems", () => {
  test("maps every report section and groups by kind", () => {
    const problems = problemsFromSyncReport({
      report: {
        invalid: [{ pluginId: "p", procedureKey: "k", reason: "clash" }],
        danglingHandTools: [
          { pluginId: "p", procedureKey: "c", handTool: "p.ghost" },
        ],
        unresolvedPlaceholders: [{ toolName: "p_k", reference: "x.y" }],
      },
    });
    expect(problems.map((p) => p.kind).toSorted()).toEqual([
      "dangling-hand-tool",
      "invalid-exposure",
      "unresolved-placeholder",
    ]);
    const text = formatProblems({ problems });
    expect(text).toContain("dangling-hand-tool (1)");
    expect(text).toContain("p.c:");
  });
});

describe("checkApprovalClaims", () => {
  test("flags chat-only approval wording in a tool description", () => {
    const problems = checkApprovalClaims({
      texts: [
        {
          source: "tool a",
          text: "Delete a group. Never deletes directly; a person must approve the confirmation.",
        },
        { source: "tool b", text: "Notify subscribers. Requires confirmation." },
        { source: "tool c", text: "Shows a Confirmation Card to the operator." },
      ],
    });
    expect(problems.every((p) => p.kind === "approval-claim")).toBe(true);
    expect(new Set(problems.map((p) => p.subject))).toEqual(
      new Set(["tool a", "tool b", "tool c"]),
    );
  });

  test("accepts a plain statement of the effect", () => {
    expect(
      checkApprovalClaims({
        texts: [
          {
            source: "tool a",
            text: "Deletes the group and its system memberships; this cannot be undone.",
          },
        ],
      }),
    ).toEqual([]);
  });
});

describe("checkSettingsAiTools", () => {
  const pages = [
    {
      id: "incidents",
      sections: [
        { id: "list", aiTools: ["incident.list", "incident.nope"] },
        { id: "other" },
      ],
    },
  ];

  test("flags an aiTools entry that resolves to no tool", () => {
    const problems = checkSettingsAiTools({ pages, resolveName });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({
      kind: "settings-ai-tool",
      subject: "settings incidents/list",
    });
    expect(problems[0]?.message).toContain("incident.nope");
  });

  test("passes when every entry resolves, and for sections without aiTools", () => {
    expect(
      checkSettingsAiTools({
        pages: [{ id: "p", sections: [{ id: "s", aiTools: ["incident_list"] }, { id: "t" }] }],
        resolveName,
      }),
    ).toEqual([]);
  });
});

describe("checkToolNameStability", () => {
  const baseline = buildToolNameSnapshot({
    tools: [
      { id: "incident_create", effect: "mutate" },
      { id: "incident_list", effect: "read" },
    ],
    aliases: new Map([["incident.createIncident", "incident_create"]]),
  });

  test("accepts additions", () => {
    const current = buildToolNameSnapshot({
      tools: [
        { id: "incident_create", effect: "mutate" },
        { id: "incident_list", effect: "read" },
        { id: "incident_new", effect: "read" },
      ],
      aliases: new Map([
        ["incident.createIncident", "incident_create"],
        ["incident.newThing", "incident_new"],
      ]),
    });
    expect(checkToolNameStability({ baseline, current })).toEqual([]);
  });

  test("flags a removed tool, a changed effect and a re-pointed alias", () => {
    const current = buildToolNameSnapshot({
      tools: [{ id: "incident_create", effect: "destructive" }],
      aliases: new Map([["incident.createIncident", "incident_other"]]),
    });
    const problems = checkToolNameStability({ baseline, current });
    expect(problems.map((problem) => problem.subject).toSorted()).toEqual([
      "incident.createIncident",
      "incident_create",
      "incident_list",
    ]);
    expect(problems.every((p) => p.kind === "tool-name-stability")).toBe(true);
  });
});

describe("checkToolTitles", () => {
  test("accepts distinct human titles", () => {
    expect(
      checkToolTitles({
        tools: [
          { name: "catalog_listSystems", title: "List systems" },
          { name: "ai_searchDocs", title: "Search documentation" },
        ],
      }),
    ).toEqual([]);
  });

  test("rejects an empty title", () => {
    const problems = checkToolTitles({
      tools: [{ name: "catalog_listSystems", title: "  " }],
    });
    expect(problems).toHaveLength(1);
    expect(problems[0]?.kind).toBe("tool-title");
  });

  test("rejects a title that is the id or the id read as words", () => {
    const problems = checkToolTitles({
      tools: [
        { name: "catalog_listSystems", title: "Catalog list systems" },
        { name: "ai_searchDocs", title: "ai_searchDocs" },
        { name: "ai.searchDocs", title: "Ai search docs" },
      ],
    });
    expect(problems.map((p) => p.subject)).toEqual([
      "catalog_listSystems",
      "ai_searchDocs",
      "ai.searchDocs",
    ]);
  });

  test("rejects an identifier-looking title and a duplicate title", () => {
    const problems = checkToolTitles({
      tools: [
        { name: "a_one", title: "listSystems" },
        { name: "a_two", title: "List things" },
        { name: "b_two", title: "list things" },
      ],
    });
    expect(problems.map((p) => p.subject)).toEqual(["a_one", "b_two"]);
  });
});

describe("checkCardIdFields", () => {
  test("reports each input field the card cannot name", () => {
    const problems = checkCardIdFields({
      tools: [
        {
          name: "demo.act",
          inputSchema: {
            type: "object",
            properties: { title: {}, items: { items: { properties: { widgetId: {} } } } },
          },
          isUnnamed: (path) => path === "items.widgetId",
        },
      ],
    });
    expect(problems).toEqual([
      {
        kind: "card-id",
        subject: "demo.act",
        message: 'the confirm card cannot name "items.widgetId"; declare it in the tool\'s `names`',
      },
    ]);
  });
});
