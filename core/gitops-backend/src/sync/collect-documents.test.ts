import { describe, expect, it } from "bun:test";
import { collectDocuments, describeSyncProblems } from "./collect-documents";

const MANY_KEYS = Array.from(
  { length: 60_000 },
  (_, i) => `  /resource-${i}:\n    get:\n      summary: Reads resource ${i}\n`,
).join("");
const LARGE_API = `openapi: 3.0.0\npaths:\n${MANY_KEYS}`;
const system = (name: string) =>
  `apiVersion: checkstack.io/v1alpha1\nkind: System\nmetadata:\n  name: ${name}\nspec: {}\n`;

type Provenance = Awaited<
  ReturnType<Parameters<typeof collectDocuments>[0]["loadProvenance"]>
>;

const collect = ({
  files,
  provenance = [],
}: {
  files: Record<string, string>;
  provenance?: Provenance;
}) =>
  collectDocuments({
    discovery: {
      files: Object.entries(files).map(([filePath, content]) => ({
        repository: "org/repo",
        filePath,
        content,
        branch: "main",
      })),
      unread: [],
    },
    loadProvenance: async () => provenance,
    isCheckstackKind: () => true,
  });

describe("collectDocuments with large files", () => {
  it("skips a large file that is not about Checkstack without parsing it", async () => {
    expect(LARGE_API.length).toBeGreaterThan(3_000_000);
    const start = performance.now();
    const result = await collect({ files: { "api.yaml": LARGE_API, "a.yaml": system("a") } });

    // Parsing it takes many seconds.
    expect(performance.now() - start).toBeLessThan(1500);
    expect(result.entities.map(({ entity }) => entity.metadata.name)).toEqual(["a"]);
    expect(result.foreign.map(({ filePath }) => filePath)).toEqual(["api.yaml"]);
    expect(describeSyncProblems(result)).toBeUndefined();
  });

  it("reports a large file with Checkstack documents instead of parsing it", async () => {
    const start = performance.now();
    const result = await collect({
      files: { "all.yaml": `${system("a")}---\n${LARGE_API}` },
    });

    expect(performance.now() - start).toBeLessThan(1500);
    expect(result.entities).toEqual([]);
    expect(result.broken.map(({ filePath }) => filePath)).toEqual(["all.yaml"]);
    expect(describeSyncProblems(result)).toContain("Split it into smaller files");
  });

  it("reports a large file an object came from, whatever it says now", async () => {
    const now = new Date();
    const row: Provenance[number] = {
      id: "row",
      apiVersion: "checkstack.dev/v1",
      namespace: "checkstack.dev",
      deprecatedSpellingAllowed: true,
      kind: "System",
      entityName: "a",
      entityTitle: null,
      entityId: "id",
      providerId: "provider",
      repository: "org/repo",
      filePath: "api.yaml",
      lastSyncHash: "hash",
      secretRefs: [],
      resolvedRefs: null,
      appliedSections: null,
      status: "synced",
      errorMessage: null,
      warnings: [],
      lastSyncedAt: now,
      createdAt: now,
    };
    const result = await collect({ files: { "api.yaml": LARGE_API }, provenance: [row] });
    expect(result.broken.map(({ filePath }) => filePath)).toEqual(["api.yaml"]);
  });

  it("looks for Checkstack in one very long line quickly", async () => {
    const line = `{"items":[${'{"apiVersion":"v1"},'.repeat(150_000)}{}]}`;
    const start = performance.now();
    const result = await collect({
      files: { "list.json": line, "ours.json": `${line}\n{"apiVersion":"checkstack.io/v1"}` },
    });
    expect(performance.now() - start).toBeLessThan(1500);
    expect(result.foreign.map(({ filePath }) => filePath)).toEqual(["list.json"]);
    expect(result.broken.map(({ filePath }) => filePath)).toEqual(["ours.json"]);
  });
});
