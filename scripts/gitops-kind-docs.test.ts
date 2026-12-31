import { describe, expect, it } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { validateKindDocs } from "../core/gitops-backend/src";
import { validateManifest } from "../core/gitops-backend/src/manifest/validate-manifest";
import { CHECKSTACK_API_VERSION, projectKindForAi } from "../core/gitops-common/src";
import { qualifyResourceType } from "../core/common/src";
import { buildKindRegistry, type KindRegistry } from "./gitops-kind-registry.logic";

/**
 * Every kind and extension in the platform documents itself, and every example
 * it documents is a valid manifest under the real schemas and validators. The
 * registry is assembled from each plugin's real kind builders with stubbed
 * services (nothing here reconciles anything).
 */
const DOCS_ROOT = join(import.meta.dir, "../docs/src/content/docs/user-guide");

/** The kinds named in the concept page's "Which kinds are supported" table. */
function kindsInConceptTable(): string[] {
  const page = readFileSync(join(DOCS_ROOT, "concepts/gitops.md"), "utf8");
  const section = page.split("## Which kinds are supported")[1]?.split("\n## ")[0] ?? "";
  return [...section.matchAll(/^\| `([A-Za-z]+)` \|/gm)].map((match) => match[1]);
}

/** The `### \`kind: X\`` and `### \`Kind.namespace\`` headings of the reference page. */
function headingsInReference(): { kinds: string[]; extensions: string[] } {
  const page = readFileSync(join(DOCS_ROOT, "reference/gitops-kinds.md"), "utf8");
  return {
    kinds: [...page.matchAll(/^### `kind: ([A-Za-z]+)`/gm)].map((match) => match[1]),
    extensions: [...page.matchAll(/^### `([A-Za-z]+\.[A-Za-z]+)`/gm)].map(
      (match) => match[1],
    ),
  };
}

describe("GitOps docs list exactly the registered kinds", () => {
  const descriptions = buildKindRegistry().describeKinds();
  const registered = descriptions.map((d) => d.kind).toSorted();

  it("the concept page's kind table matches the registry", () => {
    expect(kindsInConceptTable().toSorted()).toEqual(registered);
  });

  it("the reference page documents every kind and extension, and nothing else", () => {
    const { kinds, extensions } = headingsInReference();
    expect(kinds.toSorted()).toEqual(registered);
    expect(extensions.toSorted()).toEqual(
      descriptions
        .flatMap((d) => d.extensions.map((e) => `${d.kind}.${e.namespace}`))
        .toSorted(),
    );
  });
});

describe("GitOps kind documentation", () => {
  const kindRegistry = buildKindRegistry();

  it("documents every kind and every extension", () => {
    const descriptions = kindRegistry.describeKinds();
    expect(descriptions.map((d) => d.kind).toSorted()).toEqual([
      "Automation",
      "Environment",
      "Group",
      "Healthcheck",
      "SLO",
      "Satellite",
      "System",
    ]);
    // Every kind names the read rule of its object, so the provenance
    // procedures can show a row only to callers who can read the object (M2).
    for (const definition of kindRegistry.getKinds()) {
      expect({ kind: definition.kind, readAccess: definition.readAccess?.level }).toEqual({
        kind: definition.kind,
        readAccess: "read",
      });
    }
    for (const description of descriptions) {
      expect(description.documented).toBe(true);
      expect(description.plugin?.title).toBeTruthy();
      for (const extension of description.extensions) {
        expect(extension.docs).toBeDefined();
      }
    }
    const system = descriptions.find((d) => d.kind === "System");
    expect(system?.extensions.map((e) => e.namespace).toSorted()).toEqual([
      "anomaly",
      "dependencies",
      "environments",
      "groups",
      "healthchecks",
    ]);
  });

  it("every deletable kind releases the team grants its API delete releases (N4)", () => {
    const checked: string[] = [];
    for (const definition of kindRegistry.getKinds()) {
      if (!definition.delete) continue;
      const meta = definition.deleteProcedure["~orpc"].meta;
      const rule = definition.readAccess;
      // The named procedure really is the API delete of this kind's object.
      expect({ kind: definition.kind, effect: "ai" in meta ? meta.ai : undefined }).toMatchObject({
        kind: definition.kind,
        effect: { effect: "destructive" },
      });
      if (!rule?.teamScopable) continue;
      // A team-scopable object's API delete declares the grant release, on the
      // object's own resource type; the registry runs it after a GitOps delete.
      expect({ kind: definition.kind, releases: meta.deletes ? String(meta.deletes.resourceType) : undefined }).toEqual({
        kind: definition.kind,
        releases: qualifyResourceType({ pluginId: rule.pluginId, resource: rule.resource }),
      });
      checked.push(definition.kind);
    }
    expect(checked.toSorted()).toEqual([
      "Automation",
      "Environment",
      "Group",
      "Healthcheck",
      "SLO",
      "System",
    ]);
  });

  it("validates every documented example against the real schemas", async () => {
    const problems = await validateKindDocs({
      kindRegistry,
      requireDocs: true,
    });
    expect(problems).toEqual([]);
  });

  it("reports an unknown strategy together with the missing fields", async () => {
    const result = await validateManifest({
      content: `apiVersion: ${CHECKSTACK_API_VERSION}
kind: Healthcheck
metadata:
  name: broken
spec:
  strategy: nope
`,
      kindRegistry,
      lookupProvenance: async () => [],
      lookupDetached: async () => [],
      secretExists: async () => true,
    });
    const paths = result.documents[0]?.issues.map((issue) => issue.path) ?? [];
    expect(paths).toContain("spec.intervalSeconds");
    expect(paths).toContain("spec.config");
    expect(paths).toContain("spec.strategy");
  });
});

/**
 * Backward-compatibility guard for the kinds whose spec is DERIVED from a form
 * or contract schema (`toGitOpsSpec`). Every example those kinds documented
 * when the derivation landed is frozen in `fixtures/gitops-kind-examples.json`
 * and must keep validating (no error, no unknown-field warning), so a form
 * change can never silently stop accepting YAML that users already committed.
 * Add new examples with `UPDATE_GITOPS_KIND_EXAMPLES=1 bun run test
 * scripts/gitops-kind-docs.test.ts` (it only appends); never delete one to make
 * the guard pass.
 */
const FROZEN_EXAMPLES_FILE = join(import.meta.dir, "fixtures", "gitops-kind-examples.json");
const FROZEN_KINDS = new Set([
  "SLO",
  "Healthcheck",
  "Automation",
  "Satellite",
  "System",
  "Group",
  "Environment",
]);

interface FrozenExample {
  kind: string;
  source: string;
  yaml: string;
}

function currentExamples(kindRegistry: KindRegistry): FrozenExample[] {
  return kindRegistry.describeKinds().flatMap((description): FrozenExample[] => {
    if (!FROZEN_KINDS.has(description.kind) || !description.docs) return [];
    const { kind, docs } = description;
    return [
      ...docs.examples.map((example, index) => ({
        kind,
        source: `example[${index}]`,
        yaml: example.yaml,
      })),
      { kind, source: "minimal", yaml: docs.minimalExample },
      ...description.extensions.flatMap((extension) =>
        extension.docs
          ? [{ kind, source: `extension:${extension.namespace}`, yaml: extension.docs.example }]
          : [],
      ),
    ];
  });
}

describe("GitOps YAML accepted before the form-derived specs", () => {
  const kindRegistry = buildKindRegistry();

  it("still validates every frozen example", async () => {
    if (process.env.UPDATE_GITOPS_KIND_EXAMPLES === "1") {
      const known = existsSync(FROZEN_EXAMPLES_FILE)
        ? (JSON.parse(readFileSync(FROZEN_EXAMPLES_FILE, "utf8")) as FrozenExample[])
        : [];
      const seen = new Set(known.map((example) => example.yaml));
      const merged = [
        ...known,
        ...currentExamples(kindRegistry).filter((example) => !seen.has(example.yaml)),
      ];
      writeFileSync(FROZEN_EXAMPLES_FILE, `${JSON.stringify(merged, null, 2)}\n`);
    }
    const frozen = JSON.parse(readFileSync(FROZEN_EXAMPLES_FILE, "utf8")) as FrozenExample[];
    expect(frozen.length).toBeGreaterThan(10);
    // These are the manifests of objects that already exist: written the old
    // way, they are accepted with a warning.
    const failures: string[] = [];
    const rejectedAsNew: string[] = [];
    for (const example of frozen) {
      const check = (existing: boolean) =>
        validateManifest({
          content: example.yaml,
          kindRegistry,
          lookupProvenance: async ({ keys }) =>
            existing
              ? keys.map(({ namespace, kind, name }) => ({
                  namespace,
                  kind,
                  entityName: name,
                  entityId: "existing",
                  status: "synced" as const,
                  lastSyncHash: "",
                  providerId: "p",
                  repository: "r",
                  filePath: "f.yaml",
                  deprecatedSpellingAllowed: true,
                }))
              : [],
          lookupDetached: async () => [],
          secretExists: async () => true,
        });
      const issuesOf = (result: Awaited<ReturnType<typeof check>>) => [
        ...result.issues,
        ...result.documents.flatMap((document) => document.issues),
      ];
      // As an existing object it is accepted: no error. The kind's own check of
      // a stored object needs a running service, which this test has not.
      const spelling = issuesOf(await check(true)).filter(
        (issue) => issue.code === "deprecated-spelling",
      );
      expect(spelling.filter((issue) => issue.severity === "error")).toEqual([]);
      expect(spelling.length).toBeGreaterThan(0);
      // Everything but the spelling is checked as for a new object.
      const asNew = issuesOf(await check(false));
      const issues = asNew.filter(
        (issue) =>
          issue.code !== "deprecated-spelling" &&
          // References to documents outside the example resolve at sync time.
          issue.code !== "reference-unresolved" &&
          (issue.severity === "error" || issue.code === "unknown-field"),
      );
      for (const issue of issues) {
        failures.push(`${example.kind} ${example.source}: ${issue.code} at ${issue.path}: ${issue.message}`);
      }
      if (asNew.some((i) => i.code === "deprecated-spelling" && i.severity === "error")) {
        rejectedAsNew.push(example.yaml);
      }
    }
    // Every frozen example predates the current spelling, so none of them is
    // accepted for a new object.
    expect(rejectedAsNew).toHaveLength(frozen.length);
    // The one manifest 1.0 refuses on purpose: a NEW check that sends a
    // credential to an address the environment decides must list its hosts. A
    // check that is already stored keeps syncing.
    expect(failures).toEqual([
      expect.stringMatching(/^Healthcheck example\[0\]: spec-semantic at spec\.config\.allowedHosts: /),
    ]);
  });
});

describe("Emitted GitOps manifests use the current apiVersion", () => {
  const kindRegistry = buildKindRegistry();
  const descriptions = kindRegistry.describeKinds();

  it("every kind's document schema pins the current version", () => {
    expect(CHECKSTACK_API_VERSION).toBe("checkstack.dev/v1");
    expect(descriptions.length).toBeGreaterThan(0);
    for (const description of descriptions) {
      const properties = description.documentSchema["properties"] as Record<
        string,
        { const?: unknown }
      >;
      expect({
        kind: description.kind,
        const: properties.apiVersion?.const,
      }).toEqual({ kind: description.kind, const: CHECKSTACK_API_VERSION });
    }
  });

  it("every documented example (and the AI projection) writes the current version", () => {
    const offenders: string[] = [];
    for (const description of descriptions) {
      const examples = [
        ...(description.docs?.examples.map((e) => e.yaml) ?? []),
        ...(description.docs ? [description.docs.minimalExample] : []),
        ...description.extensions.flatMap((e) =>
          e.docs ? [e.docs.example] : [],
        ),
      ];
      for (const yaml of examples) {
        if (!yaml.includes(`apiVersion: ${CHECKSTACK_API_VERSION}`)) {
          offenders.push(`${description.kind}: example does not write the current version`);
        }
      }
      const projected = projectKindForAi(description);
      const projectedVersion =
        projected !== null &&
        typeof projected === "object" &&
        "apiVersion" in projected
          ? projected.apiVersion
          : undefined;
      if (projectedVersion !== CHECKSTACK_API_VERSION) {
        offenders.push(`${description.kind}: AI projection apiVersion is not v1`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
