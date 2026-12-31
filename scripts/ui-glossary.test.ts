import { describe, expect, test } from "bun:test";
import pending from "./ui-glossary.pending.json";
import { GREEN_ON, glossaryHits, greenOnIn } from "./ui-glossary.logic";
import { docsHeadingsIn, uiTextsIn } from "./ui-text.logic";

/**
 * Guard: one word for one thing (`GLOSSARY` in `core/common/src/glossary.ts`).
 *
 * Reads labels, titles, help texts, messages, AI tool titles and the headings
 * of the user guide. To fix a failure, write the word the glossary gives. A
 * place where the word is right goes into EXCEPTIONS with its reason.
 *
 * `ui-glossary.pending.json` lists the places that a later batch of the 1.0
 * text work owns, per batch, file and word. It can only shrink: a place that is
 * fixed must be taken out, and nothing may be added.
 */

interface Exception {
  file: string;
  words: readonly string[];
  reason: string;
}

const EXCEPTIONS: readonly Exception[] = [
  {
    file: "core/healthcheck-backend/src/ai/assignment-options-validation.ts",
    words: ["unhealthy"],
    reason: "An error for the AI model about a field that is called `unhealthy` in the API.",
  },
  {
    file: "core/backend-api/src/contract-validation.ts",
    words: ["access rule", "resource", "schema"],
    reason: "Errors for the author of a plugin at start; they name the parts of the plugin API.",
  },
  {
    file: "plugins/secrets-backend-vault/src/vault-config-form.ts",
    words: ["namespace"],
    reason: "Vault Enterprise calls it that in its own pages; another word would not be found there.",
  },
  {
    file: "core/backend-api/src/script-sandbox/wrapper.ts",
    words: ["namespace", "confinement"],
    reason: "Linux namespaces and what they confine, in the report for the person who sets up the server.",
  },
  {
    file: "core/common/src/capabilities.ts",
    words: ["capability", "capabilities"],
    reason: "Errors for the author of a plugin; they name the plugin API.",
  },
  {
    file: "core/common/src/gate-audit.ts",
    words: ["capability"],
    reason: "A finding of a developer check in the test run.",
  },
  {
    file: "core/common/src/assertions/collector-result.ts",
    words: ["object", "schema"],
    reason: "Errors for the author of a plugin about the zod schema of a result.",
  },
  {
    file: "plugins/backstage-common/src/import-provider.ts",
    words: ["namespace"],
    reason: "The namespace of a Backstage component: the name of the field in Backstage, which the admin copies.",
  },
  {
    file: "plugins/backstage-frontend/src/components/ImportPreview.tsx",
    words: ["namespace"],
    reason: "The provider's Namespaces field, named as on its form and in Backstage.",
  },
  {
    file: "core/ui/src/components/SchemaViewer/SchemaTree.tsx",
    words: ["object"],
    reason: "The type name in a JSON schema, which this component shows.",
  },
  {
    file: "core/ui/src/components/SchemaViewer/SchemaViewer.tsx",
    words: ["schema"],
    reason: "This component shows a JSON schema, under that name.",
  },
  {
    file: "core/ui/src/components/CodeEditor/scriptContext.ts",
    words: ["login"],
    reason: "The login shell of a Unix user ($SHELL), in the help of the script editor.",
  },
  {
    file: "core/telemetry-frontend/src/lib/push-snippets.logic.ts",
    words: ["collector"],
    reason: "OpenTelemetry Collector is the name of a product.",
  },
  {
    file: "docs/src/content/docs/user-guide/guides/ship-logs.md",
    words: ["collector"],
    reason: "OpenTelemetry Collector is the name of a product.",
  },
  {
    file: "docs/src/content/docs/user-guide/concepts/gitops.md",
    words: ["namespace"],
    reason: "The part of `apiVersion` the reader writes in every file; the page explains the word.",
  },
  {
    file: "plugins/healthcheck-kubernetes-backend/src/cronjob-collector.ts",
    words: ["namespace"],
    reason: "The names Kubernetes itself uses; the reader looks for them.",
  },
  {
    file: "plugins/healthcheck-kubernetes-backend/src/pods-collector.ts",
    words: ["namespace", "pod"],
    reason: "The names Kubernetes itself uses; the reader looks for them.",
  },
  {
    file: "plugins/healthcheck-kubernetes-backend/src/strategy.ts",
    words: ["pod"],
    reason: "The names Kubernetes itself uses; the reader looks for them.",
  },
  {
    file: "plugins/healthcheck-kubernetes-backend/src/workload-collector.ts",
    words: ["namespace", "pod", "replica"],
    reason: "The names Kubernetes itself uses; the reader looks for them.",
  },
  {
    file: "plugins/auth-saml-backend/src/index.ts",
    words: ["entity"],
    reason: "Entity ID is the name of the field in the SAML standard and in every identity provider.",
  },
  {
    file: "plugins/auth-saml-backend/src/test-connection.ts",
    words: ["entity"],
    reason: "Entity ID is the name of the field in the SAML standard and in every identity provider.",
  },
];

type Counts = Record<string, number>;

const hits = glossaryHits();
const excepted = new Set(EXCEPTIONS.flatMap(({ file, words }) => words.map((word) => `${file} [${word}]`)));
const keyOf = ({ file, word }: { file: string; word: string }) => `${file} [${word}]`;

function pendingCounts(): Counts {
  const counts: Counts = {};
  for (const files of Object.values(pending as Record<string, Record<string, Counts>>)) {
    for (const [file, words] of Object.entries(files)) {
      for (const [word, count] of Object.entries(words)) counts[keyOf({ file, word })] = count;
    }
  }
  return counts;
}

describe("UI glossary", () => {
  const allowed = pendingCounts();
  const open = hits.filter((hit) => !excepted.has(keyOf(hit)));
  const found = Map.groupBy(open, keyOf);

  test("no text uses a word the glossary forbids", () => {
    const fresh = [...found].flatMap(([key, places]) =>
      places.length > (allowed[key] ?? 0)
        ? places.map(({ file, line, word, use, text }) => `${file}:${line} "${word}" -> ${use} | ${text}`)
        : [],
    );
    expect(fresh).toEqual([]);
  });

  test("the pending list holds nothing that is already fixed", () => {
    const stale = Object.entries(allowed)
      .filter(([key, count]) => (found.get(key)?.length ?? 0) < count)
      .map(([key, count]) => `${key}: listed ${count}, found ${found.get(key)?.length ?? 0}`);
    expect(stale).toEqual([]);
  });

  test("every exception is still needed", () => {
    const seen = new Set(hits.map(keyOf));
    expect([...excepted].filter((key) => !seen.has(key))).toEqual([]);
  });
});

describe("what the guard reads", () => {
  const texts = (source: string) => uiTextsIn({ file: "x.tsx", source }).map(({ text }) => text);

  test("labels, messages, toasts, JSX text and tool titles", () => {
    expect(texts(`const a = { label: "Name", description: on ? "First" : \`Second \${x}\` };`)).toEqual([
      "Name",
      "First",
      "Second …",
    ]);
    expect(texts(`toast.success("Changes saved.")`)).toEqual(["Changes saved."]);
    expect(texts(`const a = <Button title="Open it">Save all</Button>;`)).toEqual(["Open it", "Save all"]);
    expect(texts(`const m = { ai: { label: "List systems", description: "for the model" } };`)).toEqual([
      "List systems",
    ]);
  });

  test("every message of a catalog, whatever its key", () => {
    expect(texts(`defineMessages({ plugin, messages: { drop: "Traffic dropped" } })`)).toEqual([
      "Traffic dropped",
    ]);
  });

  test("not comments, log lines, thrown errors or descriptions for a model", () => {
    expect(texts(`// a signal\nlogger.info("signal sent"); throw new Error("signal");`)).toEqual([]);
    expect(texts(`const t = { id: "x.y", effect: "read", description: "Reads a signal" };`)).toEqual([]);
    expect(texts(`z.string().describe("a signal")`)).toEqual([]);
  });

  test("the title and headings of a docs page, not its code", () => {
    expect(
      docsHeadingsIn({ source: "---\ntitle: Setup\n---\n## First step\n```sh\n# comment\n```\ntext" }).map(
        ({ text }) => text,
      ),
    ).toEqual(["Setup", "First step"]);
  });

  test(`${GREEN_ON}: a green mark that says Enabled, On or Active`, () => {
    expect(greenOnIn({ source: `return { status: "up", label: "Enabled" };` })).toHaveLength(1);
    expect(greenOnIn({ source: `<StatusBadge status="up" label="Active" />` })).toHaveLength(1);
    expect(greenOnIn({ source: `return { status: "up", label: "Working" };` })).toEqual([]);
    expect(greenOnIn({ source: `return { status: "nodata", label: "Off" };` })).toEqual([]);
  });
});
