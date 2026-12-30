import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { testDeleteProcedure } from "../test-delete-procedure";
import { CHECKSTACK_API_VERSION, entityRefTo } from "@checkstack/gitops-common";
import { createEntityKindRegistry } from "../kind-registry";
import { validateManifest } from "./validate-manifest";
import { validateKindDocs } from "./validate-kind-docs";
import { findUnknownFields, closestMatch } from "./unknown-fields";
import { formatIssuePath, describeIssue, fixForIssue } from "./zod-issues";
import { runKindValidation } from "./kind-validation";
import { parseDocumentsDetailed } from "../sync/document-parser";
import { createSchemasHandler } from "../schemas-handler";
import { buildGitopsGuidance } from "../ai/guidance";
import {
  projectKindForAi,
  projectKindListForAi,
} from "@checkstack/gitops-common";

const pluginMetadata = { pluginId: "demo", title: "Demo" } as never;

const widgetDocs = {
  summary: "A widget.",
  description: "Widgets are demo objects.",
  examples: [
    {
      title: "Widget",
      yaml: `apiVersion: ${CHECKSTACK_API_VERSION}
kind: Widget
metadata:
  name: w1
spec:
  size: 3
  color: red
  ownerRef:
    apiVersion: ${CHECKSTACK_API_VERSION}
    kind: Owner
    name: o1
`,
    },
  ],
  minimalExample: `apiVersion: ${CHECKSTACK_API_VERSION}
kind: Widget
metadata:
  name: w1
spec:
  size: 3
`,
  dependsOn: ["Owner"],
};

function buildRegistry({ badDocs = false }: { badDocs?: boolean } = {}) {
  const registry = createEntityKindRegistry();
  const noop = async () => ({ entityId: "x" });
  registry.register(
    {
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "Owner", label: "Owner",
      specSchema: z.object({}),
      reconcile: noop,
      delete: async () => {},
      deleteProcedure: testDeleteProcedure(),
      docs: {
        ...widgetDocs,
        examples: [
          {
            title: "Owner",
            yaml: `apiVersion: ${CHECKSTACK_API_VERSION}\nkind: Owner\nmetadata:\n  name: o1\nspec: {}\n`,
          },
        ],
        minimalExample: `apiVersion: ${CHECKSTACK_API_VERSION}\nkind: Owner\nmetadata:\n  name: o1\nspec: {}\n`,
        dependsOn: [],
      },
    },
    pluginMetadata,
  );
  registry.register(
    {
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "Widget", label: "Widget",
      specSchema: z.object({
        size: z.number().int().min(1),
        color: z.enum(["red", "blue"]).optional(),
        ownerRef: entityRefTo({ kind: "Owner" }).optional(),
      }),
      reconcile: noop,
      delete: async () => {},
      deleteProcedure: testDeleteProcedure(),
      validate: ({ entity }) =>
        entity.spec?.size === 13
          ? [{ path: "size", message: "Unlucky size.", fix: "Pick another." }]
          : [],
      docs: badDocs
        ? { ...widgetDocs, minimalExample: widgetDocs.minimalExample.replace("size: 3", "size: 0") }
        : widgetDocs,
    },
    pluginMetadata,
  );
  return registry;
}

const widget = ({ name = "w1", spec = "size: 3" }: { name?: string; spec?: string } = {}) =>
  `apiVersion: ${CHECKSTACK_API_VERSION}\nkind: Widget\nmetadata:\n  name: ${name}\nspec:\n  ${spec}\n`;

async function validate({
  content,
  synced = [],
  detached = [],
}: {
  content: string;
  synced?: Array<{
    kind: string;
    entityName: string;
    hash?: string;
    /** Whether the object may still use the deprecated spelling. */
    existed?: boolean;
  }>;
  detached?: Array<{ kind: string; entityName: string; existed: boolean }>;
}) {
  return validateManifest({
    content,
    kindRegistry: buildRegistry(),
    lookupProvenance: async () =>
      synced.map((row) => ({
        namespace: "checkstack.dev",
        deprecatedSpellingAllowed: row.existed ?? false,
        kind: row.kind,
        entityId: "id-1",
        entityName: row.entityName,
        status: "synced" as const,
        lastSyncHash: row.hash ?? "",
        providerId: "p",
        repository: "r",
        filePath: "f.yaml",
      })),
    lookupDetached: async () =>
      detached.map((row) => ({
        namespace: "checkstack.dev",
        kind: row.kind,
        entityName: row.entityName,
        deprecatedSpellingAllowed: row.existed,
      })),
    secretExists: async ({ name }) => name === "KNOWN",
  });
}

describe("validateManifest", () => {
  it("accepts a valid document and plans a create", async () => {
    const result = await validate({ content: widget() });
    expect(result.valid).toBe(true);
    expect(result.documents[0]?.action).toBe("create");
    expect(result.summary.create).toBe(1);
  });

  describe("deprecated spelling", () => {
    const oldForm = `apiVersion: checkstack.io/v1alpha1
kind: Widget
metadata:
  name: w1
spec:
  size: 0
  ownerRef:
    kind: Owner
    name: o1
`;

    it("rejects it for a new object, every place at once with the other problems", async () => {
      const result = await validate({
        content: oldForm,
        synced: [{ kind: "Owner", entityName: "o1" }],
      });
      expect(result.valid).toBe(false);
      const issues = result.documents[0]?.issues ?? [];
      expect(
        issues
          .filter((i) => i.code === "deprecated-spelling")
          .map((i) => [i.severity, i.path, i.fix]),
      ).toEqual([
        ["error", "apiVersion", "Write checkstack.dev/v1 instead of checkstack.io/v1alpha1."],
        ["error", "spec.ownerRef", "Add apiVersion: checkstack.dev/v1."],
      ]);
      // The kind's schema saw the current form: only the real problem is left.
      expect(issues.filter((i) => i.code !== "deprecated-spelling").map((i) => i.path)).toEqual([
        "spec.size",
      ]);
    });

    it("warns for an object that existed before, synced or detached", async () => {
      const content = oldForm.replace("size: 0", "size: 3");
      for (const facts of [
        { synced: [{ kind: "Widget", entityName: "w1", existed: true }, { kind: "Owner", entityName: "o1" }] },
        {
          synced: [{ kind: "Owner", entityName: "o1" }],
          detached: [{ kind: "Widget", entityName: "w1", existed: true }],
        },
      ]) {
        const result = await validate({ content, ...facts });
        expect(result.valid).toBe(true);
        const codes = result.documents[0]?.issues.map((i) => [i.code, i.severity]);
        expect(codes).toEqual([
          ["deprecated-spelling", "warning"],
          ["deprecated-spelling", "warning"],
        ]);
      }
    });

    it("rejects it again once the object moved to the current form", async () => {
      const result = await validate({
        content: oldForm.replace("size: 0", "size: 3"),
        synced: [
          { kind: "Widget", entityName: "w1", existed: false },
          { kind: "Owner", entityName: "o1" },
        ],
      });
      expect(result.valid).toBe(false);
    });
  });

  it("still rejects an unknown apiVersion for a known kind", async () => {
    const result = await validate({
      content: widget().replace("checkstack.dev/v1", "checkstack.dev/v2"),
    });
    expect(result.valid).toBe(false);
    const issue = result.documents[0]?.issues.find(
      (i) => i.code === "unsupported-api-version",
    );
    expect(issue?.path).toBe("apiVersion");
    expect(issue?.fix).toContain(CHECKSTACK_API_VERSION);
  });

  it("reports every issue at once, each with a path", async () => {
    const result = await validate({
      content: widget({ spec: "size: 0\n  color: green" }),
    });
    expect(result.valid).toBe(false);
    const paths = result.documents[0]?.issues.map((i) => i.path) ?? [];
    expect(paths).toContain("spec.size");
    expect(paths).toContain("spec.color");
    for (const issue of result.documents[0]?.issues ?? []) {
      expect(issue.message.length).toBeGreaterThan(0);
    }
  });

  it("reports yaml syntax errors", async () => {
    const result = await validate({ content: "a: [unclosed" });
    expect(result.valid).toBe(false);
    const codes = [...result.issues, ...result.documents.flatMap((d) => d.issues)].map((i) => i.code);
    expect(codes).toContain("yaml-syntax");
  });

  it("reports unknown kinds with the registered list", async () => {
    const result = await validate({
      content: `apiVersion: ${CHECKSTACK_API_VERSION}\nkind: Wdget\nmetadata:\n  name: a\nspec: {}\n`,
    });
    const issue = result.documents[0]?.issues.find((i) => i.code === "unknown-kind");
    expect(issue?.message).toContain("Wdget");
    expect(issue?.fix).toContain("Widget");
  });

  it("flags duplicates and a missing spec", async () => {
    const result = await validate({
      content: `${widget()}---\n${widget()}---\napiVersion: ${CHECKSTACK_API_VERSION}\nkind: Widget\nmetadata:\n  name: z\n`,
    });
    const codes = result.documents.flatMap((d) => d.issues.map((i) => i.code));
    expect(codes).toContain("duplicate-document");
    expect(result.valid).toBe(false);
  });

  it("warns about unknown fields with a suggestion", async () => {
    const result = await validate({ content: widget({ spec: "size: 3\n  colr: red" }) });
    const issue = result.documents[0]?.issues.find((i) => i.code === "unknown-field");
    expect(issue?.severity).toBe("warning");
    expect(issue?.fix).toContain("color");
  });

  it("runs the kind's semantic validation", async () => {
    const result = await validate({ content: widget({ spec: "size: 13" }) });
    const issue = result.documents[0]?.issues.find((i) => i.code === "spec-semantic");
    expect(issue?.path).toBe("spec.size");
    expect(issue?.fix).toBe("Pick another.");
  });

  it("flags secret templates in metadata and missing secrets", async () => {
    const result = await validate({
      content: `apiVersion: ${CHECKSTACK_API_VERSION}\nkind: Widget\nmetadata:\n  name: w\n  title: "\${{ secrets.KNOWN }}"\nspec:\n  size: 1\n`,
    });
    expect(result.documents[0]?.issues.some((i) => i.code === "secret-in-metadata")).toBe(true);
  });

  it("resolves references from the manifest, from synced rows, or reports them missing", async () => {
    const ref = `${widget({ spec: "size: 3\n  ownerRef:\n    apiVersion: checkstack.dev/v1\n    kind: Owner\n    name: o1" })}`;
    const missing = await validate({ content: ref });
    expect(missing.documents[0]?.references[0]?.resolution).toBe("missing");
    expect(missing.valid).toBe(false);

    const synced = await validate({
      content: ref,
      synced: [{ kind: "Owner", entityName: "o1" }],
    });
    expect(synced.documents[0]?.references[0]?.resolution).toBe("synced");
    expect(synced.valid).toBe(true);

    const owner = `apiVersion: ${CHECKSTACK_API_VERSION}\nkind: Owner\nmetadata:\n  name: o1\nspec: {}\n`;
    const inManifest = await validate({ content: `${ref}---\n${owner}` });
    expect(inManifest.documents[0]?.references[0]?.resolution).toBe("manifest");
    expect(inManifest.applyOrder.map((e) => e.kind)).toEqual(["Owner", "Widget"]);
  });

  it("reports unchanged when the synced hash equals the text hash", async () => {
    const content = widget();
    const first = await validate({ content });
    const hash = parseDocumentsDetailed({ content }).documents[0]?.contentHash;
    expect(first.documents[0]?.action).toBe("create");
    const same = await validate({
      content,
      synced: [{ kind: "Widget", entityName: "w1", hash }],
    });
    expect(same.documents[0]?.action).toBe("unchanged");
    const changed = await validate({
      content,
      synced: [{ kind: "Widget", entityName: "w1", hash: "other" }],
    });
    expect(changed.documents[0]?.action).toBe("update");
  });

  it("reports an empty input", async () => {
    const result = await validate({ content: "   " });
    expect(result.valid).toBe(false);
    expect(result.summary.documents).toBe(0);
  });
});

describe("validateKindDocs", () => {
  it("passes for valid docs", async () => {
    expect(await validateKindDocs({ kindRegistry: buildRegistry() })).toEqual([]);
  });

  it("reports an example that does not validate", async () => {
    const problems = await validateKindDocs({
      kindRegistry: buildRegistry({ badDocs: true }),
    });
    expect(problems.some((p) => p.kind === "Widget" && p.source === "minimal")).toBe(true);
  });
});

describe("kind registry description", () => {
  it("describes kinds with plugin, docs, schema path and document schema", () => {
    const [owner] = buildRegistry().describeKinds().filter((d) => d.kind === "Widget");
    expect(owner?.plugin?.title).toBe("Demo");
    expect(owner?.documented).toBe(true);
    expect(owner?.schemaPath).toContain("Widget.json");
    expect(JSON.stringify(owner?.documentSchema)).toContain("Widget");
  });
});

describe("findUnknownFields", () => {
  const schema = {
    type: "object",
    properties: { a: { type: "object", properties: { bb: { type: "string" } }, additionalProperties: false } },
    additionalProperties: false,
  };
  it("finds nested unknown keys with a suggestion", () => {
    const found = findUnknownFields({ schema, value: { a: { b: "x" }, z: 1 }, basePath: "spec" });
    expect(found.map((f) => f.path).toSorted()).toEqual(["spec.a.b", "spec.z"]);
    expect(found.find((f) => f.path === "spec.a.b")?.suggestion).toBe("bb");
  });
  it("ignores open objects", () => {
    expect(findUnknownFields({ schema: { type: "object" }, value: { q: 1 }, basePath: "spec" })).toEqual([]);
  });
  it("closestMatch gives nothing for far words", () => {
    expect(closestMatch({ word: "zzzzzz", candidates: ["alpha", "beta"] })).toBeUndefined();
  });
});

describe("zod issue formatting", () => {
  it("formats paths and explains issues", () => {
    expect(formatIssuePath(["spec", "items", 2, "name"])).toBe("spec.items[2].name");
    const result = z.object({ n: z.number(), e: z.enum(["a", "b"]) }).safeParse({ e: "c" });
    expect(result.success).toBe(false);
    if (!result.success) {
      const [missing, enumIssue] = result.error.issues;
      expect(describeIssue(missing!)).toBe("Required field is missing.");
      expect(fixForIssue(missing!)).toContain("number");
      expect(fixForIssue(enumIssue!)).toContain('"a"');
    }
  });
});

describe("runKindValidation", () => {
  it("turns a throwing hook into an issue", async () => {
    const registry = createEntityKindRegistry();
    registry.register({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "Boom", label: "Boom",
      specSchema: z.object({}),
      reconcile: async () => ({ entityId: "x" }),
      delete: async () => {},
      deleteProcedure: testDeleteProcedure(),
      validate: () => {
        throw new Error("exploded");
      },
    });
    const issues = await runKindValidation({
      kindRegistry: registry,
      entity: {
        apiVersion: CHECKSTACK_API_VERSION,
        kind: "Boom",
        metadata: { name: "b" },
        spec: {},
      } as never,
    });
    expect(issues[0]?.message).toContain("exploded");
  });
});

describe("parseDocumentsDetailed", () => {
  it("reports line numbers and hashes per document", () => {
    const { documents } = parseDocumentsDetailed({ content: `${widget()}---\n${widget({ name: "w2" })}` });
    expect(documents).toHaveLength(2);
    expect(documents[0]?.contentHash).not.toBe(documents[1]?.contentHash);
    expect(documents[0]?.lineOfPath(["spec", "size"])).toBeGreaterThan(1);
  });
});

describe("schemas handler", () => {
  const handler = createSchemasHandler({ kindRegistry: buildRegistry() });
  const get = (path: string, method = "GET") =>
    handler(new Request(`http://x/api/gitops/v1/schemas/${path}`, { method }));

  it("serves the index, any-kind and per-kind schemas publicly with CORS", async () => {
    const index = (await (await get("index.json")).json()) as { schemas: Array<{ kind: string }> };
    expect(index.schemas.map((s) => s.kind)).toContain("Widget");
    const any = await get("checkstack.json");
    expect(any.headers.get("access-control-allow-origin")).toBe("*");
    expect(any.headers.get("content-type")).toContain("schema+json");
    const one = (await (await get("Widget.json")).json()) as { properties: Record<string, unknown> };
    expect(Object.keys(one.properties)).toContain("spec");
  });

  it("404s unknown schemas and rejects other methods", async () => {
    expect((await get("Nope.json")).status).toBe(404);
    expect((await get("index.json", "POST")).status).toBe(405);
    expect((await get("index.json", "OPTIONS")).status).toBe(204);
  });
});

describe("AI projections and guidance", () => {
  it("lists kinds leanly and drops bulky schemas from getKind", () => {
    const [widgetKind] = buildRegistry().describeKinds().filter((d) => d.kind === "Widget");
    const list = projectKindListForAi([widgetKind]) as Array<Record<string, unknown>>;
    expect(list[0]?.kind).toBe("Widget");
    expect(list[0]).not.toHaveProperty("documentSchema");
    const one = projectKindForAi(widgetKind) as Record<string, unknown>;
    expect(one).not.toHaveProperty("documentSchema");
    expect(one).not.toHaveProperty("mergedSpecSchema");
    expect(one).toHaveProperty("specSchema");
  });

  it("contributes a writing-files guidance section naming the tools", () => {
    const [section] = buildGitopsGuidance();
    expect(section?.id).toBe("writing-files");
    expect(section?.body).toContain("{{tool:gitops.validateManifest}}");
  });
});

describe("validateManifest completeness and lines", () => {
  const probeRegistry = () => {
    const registry = createEntityKindRegistry();
    registry.register({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "Probe", label: "Probe",
      specSchema: z.object({
        strategy: z.string(),
        interval: z.number().int(),
        config: z.record(z.string(), z.unknown()),
      }),
      reconcile: async () => ({ entityId: "x" }),
      delete: async () => {},
      deleteProcedure: testDeleteProcedure(),
      validate: ({ entity }) =>
        entity.spec?.strategy === "nope"
          ? [{ path: "strategy", message: 'Unknown strategy "nope".', fix: "Use a listed strategy." }]
          : [],
    });
    return registry;
  };
  const run = (content: string) =>
    validateManifest({
      content,
      kindRegistry: probeRegistry(),
      lookupProvenance: async () => [],
      lookupDetached: async () => [],
      secretExists: async () => true,
    });
  const doc = `apiVersion: ${CHECKSTACK_API_VERSION}
kind: Probe
metadata:
  name: p
spec:
  strategy: nope
`;

  it("reports the semantic problem together with the missing fields", async () => {
    const result = await run(doc);
    const paths = result.documents[0]?.issues.map((i) => i.path) ?? [];
    expect(paths).toContain("spec.interval");
    expect(paths).toContain("spec.config");
    expect(paths).toContain("spec.strategy");
  });

  it("does not repeat what the schema already reported", async () => {
    const result = await run(doc.replace("nope", "nope\n  interval: x"));
    const paths = (result.documents[0]?.issues ?? []).map((i) => i.path);
    expect(paths.filter((path) => path === "spec.interval")).toHaveLength(1);
  });

  it("points a missing field at the parent key line, inside the document", async () => {
    const result = await run(`${doc}---\n${doc.replace("name: p", "name: q")}`);
    for (const [index, expectedSpecLine] of [[0, 5], [1, 12]] as const) {
      const missing = result.documents[index]?.issues.find((i) => i.path === "spec.interval");
      expect(missing?.line).toBe(expectedSpecLine);
    }
  });
});
