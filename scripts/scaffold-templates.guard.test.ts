/**
 * Guard: a freshly scaffolded plugin meets the rules our own code meets.
 *
 * Every plugin author starts from these templates, so a toast, an icon or an
 * error text that is wrong here is copied into every plugin. The full proof
 * (create, typecheck, lint, all guards, pack, run) is the scaffold matrix, which
 * takes a quarter of an hour. This test only renders every scaffold and reads the
 * result, so the ordinary test job says it within seconds.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ts from "typescript";
import { forbiddenWordsIn } from "../core/common/src/glossary";
import { PLUGIN_FAMILIES } from "../core/scripts/src/scaffold/families";
import { scaffoldFamily } from "../core/scripts/src/scaffold/scaffold-family";
import {
  scaffoldPluginSet,
  scaffoldSinglePackage,
  type ScaffoldMode,
} from "../core/scripts/src/scaffold/scaffold-plugin";
import { loadsPageWithSpinner, printsRawText, withoutComments } from "./load-errors.logic";
import { sentenceHitsIn, SENTENCE_ADVICE } from "./shared-sentences.logic";
import { greenOnIn } from "./ui-glossary.logic";
import { rulesFor } from "./ui-kit-consistency";
import { scanSource, UI_KIT_RULES } from "./ui-kit-consistency.logic";
import { uiTextsIn } from "./ui-text.logic";

const FULL = ["common", "backend-api", "backend", "frontend"] as const;
const io = { log: () => {}, warn: () => {}, refreshReferences: () => 0 };
const resolveVersion = async (): Promise<string> => "^1.0.0";

interface Rendered {
  /** `standalone queue-backend: src/index.ts`, for the message. */
  name: string;
  file: string;
  source: string;
  /** Rendered from a frontend part, so a person sees it in the browser. */
  screen: boolean;
}

const rendered: Rendered[] = [];
/** Package directory -> its sources, for the layouts with a contract package. */
const withContract: Array<{ name: string; contract: string; others: string }> = [];
let parent: string;

function collect({ variant, files, root }: { variant: string; files: readonly string[]; root: string }): Rendered[] {
  return files
    .filter((file) => /\.tsx?$/.test(file) && !/\.(test|e2e|d)\.tsx?$/.test(file))
    .map((file) => {
      const relative = path.relative(root, file);
      return {
        name: `${variant}: ${relative}`,
        file: relative,
        source: fs.readFileSync(file, "utf8"),
        screen: /-frontend\/src\/|\/src\/frontend\//.test(relative),
      };
    });
}

beforeAll(async () => {
  parent = fs.mkdtempSync(path.join(os.tmpdir(), "scaffold-templates-"));
  for (const kind of ["monorepo", "standalone"] as const) {
    const scaffolds = [
      { id: "packages", run: (mode: ScaffoldMode) => scaffoldPluginSet({ ...shared, mode, types: FULL }) },
      { id: "single", run: (mode: ScaffoldMode) => scaffoldSinglePackage({ ...shared, mode }) },
      {
        id: "libraries",
        run: (mode: ScaffoldMode) =>
          scaffoldPluginSet({ ...shared, mode, baseName: "my-library", types: ["node", "react"] }),
      },
      ...PLUGIN_FAMILIES.map((family) => ({
        id: family.id,
        run: (mode: ScaffoldMode) => scaffoldFamily({ ...shared, mode, family, name: "acme" }),
      })),
    ];
    for (const { id, run } of scaffolds) {
      const variant = `${kind} ${id}`;
      const root = path.join(parent, kind, id);
      fs.mkdirSync(path.join(root, "core/release"), { recursive: true });
      fs.writeFileSync(path.join(root, "core/release/package.json"), JSON.stringify({ version: "1.0.0" }));
      const { createdFiles } = await run(
        kind === "monorepo"
          ? { kind, rootDir: root, location: "plugins" }
          : { kind, targetDir: root, ownership: { author: "Ada", license: "MIT" } },
      );
      const files = collect({ variant, files: createdFiles, root });
      rendered.push(...files);
      const contract = files.filter(({ file }) => file.includes("-backend-api/"));
      if (contract.length > 0) {
        withContract.push({
          name: variant,
          contract: contract.map(({ source }) => source).join("\n"),
          others: files.filter((file) => !contract.includes(file)).map(({ source }) => source).join("\n"),
        });
      }
    }
  }
});

const shared = {
  baseName: "my-gadget",
  description: "My gadget plugin",
  io,
  resolveVersion,
};

afterAll(() => fs.rmSync(parent, { recursive: true, force: true }));

/** Runs one rule over every rendered file; `advice` says what to write instead. */
function hitsOf({
  screens = false,
  find,
}: {
  /** Only what is shown in the browser. */
  screens?: boolean;
  find: (args: Rendered) => string[];
}): string[] {
  return rendered.filter(({ screen }) => !screens || screen).flatMap((file) =>
    find(file).map((hit) => `${file.name} ${hit}`),
  );
}

const glossary = ({ file, source }: { file: string; source: string }): string[] => [
  ...uiTextsIn({ file, source }).flatMap((text) =>
    forbiddenWordsIn(text).map(({ word, use }) => `:${text.line} "${word}" -> ${use} | ${text.text}`),
  ),
  ...greenOnIn({ source }).map(({ line, text }) => `:${line} green for "${text}" -> OnOffBadge`),
];

const sentences = ({ file, source }: { file: string; source: string }): string[] =>
  sentenceHitsIn({ file, source }).map(
    ({ rule, line, text }) => `:${line} "${text}" -> ${SENTENCE_ADVICE[rule]}`,
  );

const uiKit = ({ file, source }: { file: string; source: string }): string[] => {
  const { lines, allowProblems } = scanSource({ source, onlyRules: rulesFor({ file }) });
  return [
    ...allowProblems,
    ...Object.entries(lines).flatMap(([id, places]) =>
      places.map((line) => `:${line} ${id} -> ${UI_KIT_RULES.find((rule) => rule.id === id)?.useInstead}`),
    ),
  ];
};

const errorText = ({ file, source: raw }: { file: string; source: string }): string[] => {
  const source = withoutComments({ source: raw });
  return [
    ...(printsRawText({ source }) ? ["prints the raw text of an error -> userFacingErrorText"] : []),
    ...(loadsPageWithSpinner({ file, source }) ? ["loads a page with a spinner -> QueryBoundary"] : []),
  ];
};

/** A field for an address shows an example of one (what `check-type-words.test.ts` reads from our own plugins). */
const addressFields = ({ file, source }: { file: string; source: string }): string[] => {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const hits: string[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isPropertyAssignment(node) &&
      /(url|host|hostname|domain|endpoint|namespace)$/i.test(node.name.getText()) &&
      node.initializer.getText().includes("configString(") &&
      !/\bplaceholder:/.test(node.initializer.getText())
    ) {
      const { line } = tree.getLineAndCharacterOfPosition(node.getStart());
      hits.push(`:${line + 1} ${node.name.getText()} shows no example -> field.ui(..., { placeholder })`);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return hits;
};

/** Exported values of a contract package nothing else of the plugin uses. */
const unusedExports = ({ contract, others }: { contract: string; others: string }): string[] =>
  [...contract.matchAll(/^export const (\w+)/gm)]
    .map((match) => match[1]!)
    .filter((name) => !new RegExp(String.raw`\b${name}\b`).test(others));

describe("what the scaffolder writes", () => {
  it("is read in every form", () => {
    const names = rendered.map(({ name }) => name).join("\n");
    for (const family of PLUGIN_FAMILIES) {
      expect(names).toContain(`monorepo ${family.id}: `);
      expect(names).toContain(`standalone ${family.id}: `);
    }
    expect(names).toContain("standalone single: my-gadget/src/frontend/components/MyGadgetListPage.tsx");
    expect(rendered.filter(({ screen }) => screen).length).toBeGreaterThan(20);
  });

  it("uses the words of the glossary", () => {
    expect(hitsOf({ find: glossary })).toEqual([]);
  });

  it("takes its toasts, questions and other shared sentences from the helpers", () => {
    expect(hitsOf({ screens: true, find: sentences })).toEqual([]);
  });

  it("uses the UI kit instead of its own icons, buttons and links", () => {
    expect(hitsOf({ screens: true, find: uiKit })).toEqual([]);
  });

  it("never shows the raw text of an error or a page spinner", () => {
    expect(hitsOf({ screens: true, find: errorText })).toEqual([]);
  });

  it("shows an example in every field for an address", () => {
    expect(hitsOf({ find: addressFields })).toEqual([]);
  });

  it("uses everything its own contract package exports", () => {
    expect(withContract.map(({ name }) => name)).toEqual(["monorepo packages", "standalone packages"]);
    expect(
      withContract.flatMap(({ name, ...sources }) =>
        unusedExports(sources).map((unused) => `${name}: nothing uses ${unused}`),
      ),
    ).toEqual([]);
  });
});

describe("the rules, on what the templates used to say", () => {
  it("find each fault the scaffold matrix found", () => {
    const file = "my-gadget-frontend/src/components/Page.tsx";
    const summary = `const a = { help: { summary: "It must be reachable from this Checkstack instance." } };`;
    expect(glossary({ file, source: summary })).not.toEqual([]);
    expect(glossary({ file, source: `field.number({ label: "Largest object" })` })).not.toEqual([]);
    expect(sentences({ file, source: `m({ toast: { ok: "Item created" } })` })).not.toEqual([]);
    expect(uiKit({ file, source: `import { Trash2 } from "lucide-react";\nconst a = { icon: Trash2 };` })).not.toEqual([]);
    expect(errorText({ file, source: `setError(extractErrorMessage(error, "x"));` })).not.toEqual([]);
    expect(addressFields({ file, source: `const c = { url: configString({}).url().describe("e.g. x") };` })).not.toEqual([]);
    expect(
      unusedExports({ contract: "export const hooks = {};", others: "import { point } from 'x';" }),
    ).toEqual(["hooks"]);
  });
});
