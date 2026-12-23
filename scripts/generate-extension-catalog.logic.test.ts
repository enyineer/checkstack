import { describe, expect, test } from "bun:test";
import {
  CATALOG_INDEX_PAGE,
  CATALOG_PAGE_DIR,
  extractCatalog,
  firstSentence,
  groupOfPackage,
  oversizedPages,
  renderCatalogPages,
  renderUsageExample,
  type CatalogSourceFile,
} from "./generate-extension-catalog.logic";

function file(args: {
  path: string;
  packageName: string;
  text: string;
}): CatalogSourceFile {
  return args;
}

const metadataFile = file({
  path: "core/demo-common/src/plugin-metadata.ts",
  packageName: "@checkstack/demo-common",
  text: `export const pluginMetadata = definePluginMetadata({ pluginId: "demo", title: "Demo" });`,
});

/** The catalog of `files` and the demo plugin's metadata, which names the plugin. */
const extract = ({ files }: { files: CatalogSourceFile[] }) =>
  extractCatalog({ files: [...files, metadataFile] });

const slotsFile = file({
  path: "core/demo-common/src/slots.ts",
  packageName: "@checkstack/demo-common",
  text: `
import { createSlot } from "@checkstack/frontend-api";

/** What a card slot component receives. */
export interface CardContext {
  /** The system being shown. */
  systemId: string;
  canEdit?: boolean;
}

/**
 * Cards on the demo page. Fill it to add a card.
 *
 * Longer prose that is not the summary.
 *
 * @example
 * createSlotExtension(CardSlot, {});
 */
export const CardSlot = createSlot<CardContext>({ plugin: pluginMetadata, id: "cards" });

/** A slot with inline context and metadata. */
export const BadgeSlot = createSlot<{ label: string }, { order?: number }>({
  plugin: pluginMetadata,
  id: "badges",
});

/** A slot with no type arguments. */
export const BareSlot = createSlot({ plugin: pluginMetadata, id: "bare" });

/** Defined, then exported through a list. */
const ListedSlot = createSlot<undefined>({ plugin: pluginMetadata, id: "listed" });
export { ListedSlot };

/** Not exported, so not part of the catalog. */
const PrivateSlot = createSlot({ plugin: pluginMetadata, id: "private" });
void PrivateSlot;
`,
});

const pointsFile = file({
  path: "core/demo-backend/src/extension-points.ts",
  packageName: "@checkstack/demo-backend",
  text: `
import { createExtensionPoint } from "@checkstack/backend-api";
import { pluginMetadata, type Thing } from "@checkstack/demo-common";

export interface ThingExtensionPoint {
  /** Register a thing. */
  registerThing(
    thing: Thing,
    pluginMetadata: PluginMetadata,
  ): void;
}

/** Register things the demo plugin should know about. */
export const thingExtensionPoint =
  createExtensionPoint<ThingExtensionPoint>({ plugin: pluginMetadata, id: "thing" });
`,
});

describe("extractCatalog", () => {
  test("finds a slot with a referenced context type and its members", () => {
    const { entries, problems } = extract({ files: [slotsFile] });
    expect(problems).toEqual([]);
    const card = entries.find((e) => e.name === "CardSlot");
    expect(card).toMatchObject({
      kind: "slot",
      id: "demo.cards",
      packageName: "@checkstack/demo-common",
      file: "core/demo-common/src/slots.ts",
      description: "Cards on the demo page. Fill it to add a card.",
    });
    expect(card?.type?.text).toBe("CardContext");
    expect(card?.type?.declaredAs).toBe("CardContext");
    expect(card?.type?.members.map((m) => m.name)).toEqual([
      "systemId",
      "canEdit",
    ]);
    expect(card?.type?.members[0]?.description).toBe("The system being shown.");
    expect(card?.type?.members[1]?.signature).toBe("canEdit?: boolean");
  });

  test("describes inline context and metadata types", () => {
    const { entries } = extract({ files: [slotsFile] });
    const badge = entries.find((e) => e.name === "BadgeSlot");
    expect(badge?.type?.text).toBe("{ label: string }");
    expect(badge?.type?.members.map((m) => m.name)).toEqual(["label"]);
    expect(badge?.metadataType?.members.map((m) => m.name)).toEqual(["order"]);
  });

  test("a slot without type arguments has no type, and unexported consts are skipped", () => {
    const { entries } = extract({ files: [slotsFile] });
    expect(entries.find((e) => e.name === "BareSlot")?.type).toBeUndefined();
    expect(entries.map((e) => e.name)).not.toContain("PrivateSlot");
    // exported through `export { ListedSlot }`
    expect(entries.map((e) => e.id)).toContain("demo.listed");
  });

  test("finds an extension point and its interface members across packages", () => {
    const common = file({
      path: "core/demo-common/src/thing.ts",
      packageName: "@checkstack/demo-common",
      text: "export interface Thing { id: string }",
    });
    const { entries, problems } = extract({
      files: [pointsFile, common],
    });
    expect(problems).toEqual([]);
    const point = entries.find((e) => e.kind === "extension-point");
    expect(point).toMatchObject({
      id: "demo.thing",
      name: "thingExtensionPoint",
      description: "Register things the demo plugin should know about.",
    });
    expect(point?.type?.members).toEqual([
      {
        name: "registerThing",
        isMethod: true,
        description: "Register a thing.",
        signature:
          "registerThing(thing: Thing, pluginMetadata: PluginMetadata): void",
      },
    ]);
  });

  test("a re-exported definition is reported once, at the file that defines it", () => {
    const barrel = file({
      path: "core/demo-common/src/index.ts",
      packageName: "@checkstack/demo-common",
      text: `export { CardSlot } from "./slots";\nexport * from "./slots";`,
    });
    const { entries } = extract({ files: [barrel, slotsFile] });
    const cards = entries.filter((e) => e.id === "demo.cards");
    expect(cards).toHaveLength(1);
    expect(cards[0]?.file).toBe("core/demo-common/src/slots.ts");
  });

  test("fails a definition without JSDoc, naming file and line", () => {
    const bad = file({
      path: "core/demo-common/src/bad.ts",
      packageName: "@checkstack/demo-common",
      text: `import { createSlot } from "x";\n\nexport const NoDocSlot = createSlot({ plugin: pluginMetadata, id: "nodoc" });\n`,
    });
    const { entries, problems } = extract({ files: [bad] });
    expect(entries).toEqual([]);
    expect(problems).toEqual([
      {
        file: "core/demo-common/src/bad.ts",
        line: 3,
        message: expect.stringContaining("NoDocSlot"),
      },
    ]);
    expect(problems[0]?.message).toContain("no JSDoc");
  });

  test("a non-JSDoc comment does not count as a description", () => {
    const bad = file({
      path: "core/demo-common/src/bad.ts",
      packageName: "@checkstack/demo-common",
      text: `// just a comment\nexport const LineSlot = createSlot({ plugin: pluginMetadata, id: "line" });\n`,
    });
    expect(extract({ files: [bad] }).problems).toHaveLength(1);
  });

  test("rejects an id that is not a string literal", () => {
    const bad = file({
      path: "core/demo-common/src/bad.ts",
      packageName: "@checkstack/demo-common",
      text: `/** Doc. */\nexport const DynamicSlot = createSlot({ plugin: pluginMetadata, id: SOME_ID });\n`,
    });
    const { problems } = extract({ files: [bad] });
    expect(problems[0]?.message).toContain("string literal");
  });

  test("resolves an id given as a const bound to a string literal", () => {
    const shared = file({
      path: "core/demo-common/src/ids.ts",
      packageName: "@checkstack/demo-common",
      text: `export const TOURS_ID = "tours";`,
    });
    const slot = file({
      path: "core/demo-common/src/tour.ts",
      packageName: "@checkstack/demo-common",
      text: `/** Tours. */\nexport const ToursSlot = createSlot({ plugin: pluginMetadata, id: TOURS_ID });`,
    });
    const { entries, problems } = extract({ files: [slot, shared] });
    expect(problems).toEqual([]);
    expect(entries[0]?.id).toBe("demo.tours");
  });

  test("rejects a plugin it cannot read", () => {
    const { problems } = extractCatalog({ files: [slotsFile] });
    expect(problems[0]?.message).toContain("pluginMetadata");
  });

  test("reports a duplicate id", () => {
    const dup = file({
      path: "core/demo-common/src/dup.ts",
      packageName: "@checkstack/demo-common",
      text: `/** Another. */\nexport const OtherCards = createSlot({ plugin: pluginMetadata, id: "cards" });\n`,
    });
    const { problems } = extract({ files: [slotsFile, dup] });
    expect(problems.some((p) => p.message.includes("already defined"))).toBe(
      true,
    );
  });

  test("output is sorted and independent of input order", () => {
    const forward = extract({ files: [slotsFile, pointsFile] });
    const reverse = extract({ files: [pointsFile, slotsFile] });
    expect(forward.entries.map((e) => e.id)).toEqual(
      reverse.entries.map((e) => e.id),
    );
    const slotIds = forward.entries
      .filter((e) => e.kind === "slot")
      .map((e) => e.id);
    expect(slotIds).toEqual([...slotIds].toSorted());
    expect(renderCatalogPages({ entries: forward.entries })).toEqual(
      renderCatalogPages({ entries: reverse.entries }),
    );
  });
});

describe("rendering", () => {
  const { entries } = extract({ files: [slotsFile, pointsFile] });
  const pages = renderCatalogPages({ entries });

  test("one page per plugin plus an index and the per-kind listings, grouped by kind", () => {
    expect([...pages.keys()].toSorted()).toEqual([
      CATALOG_INDEX_PAGE,
      `${CATALOG_PAGE_DIR}/all-extension-points.md`,
      `${CATALOG_PAGE_DIR}/all-slots.md`,
      `${CATALOG_PAGE_DIR}/demo.md`,
    ]);
    const demo = pages.get(`${CATALOG_PAGE_DIR}/demo.md`) ?? "";
    expect(demo).toStartWith("---\ntitle: ");
    expect(demo.indexOf("## Frontend slots")).toBeGreaterThan(0);
    expect(demo.indexOf("## Backend extension points")).toBeGreaterThan(
      demo.indexOf("## Frontend slots"),
    );
    expect(demo).toContain("### `demo.cards`");
    expect(demo).toContain("Defined in: `core/demo-common/src/slots.ts`");
  });

  test("the index links the plugin page and the listings; the listings carry every id", () => {
    const index = pages.get(CATALOG_INDEX_PAGE) ?? "";
    expect(index).toContain(
      "[demo](/checkstack/developer-guide/reference/extension-catalog/demo/)",
    );
    const listings = [
      pages.get(`${CATALOG_PAGE_DIR}/all-slots.md`) ?? "",
      pages.get(`${CATALOG_PAGE_DIR}/all-extension-points.md`) ?? "",
    ].join("\n");
    expect(listings).toContain("`@checkstack/demo-backend`");
    for (const entry of entries) expect(listings).toContain(`\`${entry.id}\``);
  });

  describe("a catalog that outgrows the page budget", () => {
    const manyEntries = Array.from({ length: 30 }, (_, index) => ({
      ...entries.find((entry) => entry.kind === "slot")!,
      id: `demo.slot-${String(index).padStart(2, "0")}`,
      name: `Slot${index}Slot`,
    }));
    const budget = 6 * 1024;
    const split = renderCatalogPages({ entries: manyEntries, maxBytes: budget });

    test("every page stays within the budget and nothing is dropped", () => {
      const big = [...split.entries()].filter(
        ([, content]) => new TextEncoder().encode(content).length > budget,
      );
      expect(big.map(([path]) => path)).toEqual([]);
      expect(split.has(`${CATALOG_PAGE_DIR}/demo-part-2.md`)).toBe(true);
      const onPluginPages = [...split.entries()]
        .filter(([path]) => /\/demo(?:-part-\d+)?\.md$/.test(path))
        .map(([, content]) => content)
        .join("\n");
      for (const entry of manyEntries) {
        expect(onPluginPages).toContain(`### \`${entry.id}\``);
      }
    });

    test("every internal catalog link points at a generated page", () => {
      const known = new Set(
        [...split.keys()].map((path) =>
          `/checkstack/${path.replace(/\.md$/, "")}/`,
        ),
      );
      const links = [...split.values()].flatMap((content) =>
        [...content.matchAll(/\]\((\/checkstack\/developer-guide\/reference\/extension-catalog[^)]*)\)/g)].map(
          (match) => match[1]!,
        ),
      );
      expect(links.length).toBeGreaterThan(0);
      const broken = links.filter(
        (link) =>
          link !== "/checkstack/developer-guide/reference/extension-catalog/" &&
          !known.has(link),
      );
      expect(broken).toEqual([]);
    });
  });

  test("no timestamps, and the output is stable across runs", () => {
    const again = renderCatalogPages({ entries });
    expect(again).toEqual(pages);
    for (const content of pages.values()) {
      expect(content).not.toMatch(/\d{4}-\d{2}-\d{2}T/);
    }
  });

  test("slot example fills the slot; extension point example calls its first method", () => {
    const card = entries.find((e) => e.name === "CardSlot");
    const point = entries.find((e) => e.kind === "extension-point");
    if (card === undefined || point === undefined) throw new Error("missing");
    const slotExample = renderUsageExample({ entry: card });
    expect(slotExample).toContain("ext.slot(CardSlot, {");
    expect(slotExample).toContain('id: "<what-it-adds>"');
    // The metadata line names what an extension has to set.
    const withMetadata = (signatures: Record<string, string>) =>
      renderUsageExample({
        entry: {
          ...card,
          metadataType: {
            text: "CardMetadata",
            required: Object.keys(signatures).filter((name) => !signatures[name].includes("?:")),
            members: Object.entries(signatures).map(([name, signature]) => ({
              name,
              signature,
              isMethod: false,
            })),
          },
        },
      });
    expect(withMetadata({ title: "title: Text", order: "order?: number" })).toContain(
      "metadata: { title }, // required fields of CardMetadata",
    );
    expect(withMetadata({ order: "order?: number" })).toContain("is optional (CardMetadata)");
    // A point that hands out something to call is not placed in init.
    const handle = renderUsageExample({ entry: { ...point, calledAfterInit: true } });
    expect(handle).toContain("afterPluginsReady");
    expect(handle).not.toContain("env.registerInit");
    expect(slotExample).toContain(
      'import { CardSlot } from "@checkstack/demo-common";',
    );
    const pointExample = renderUsageExample({ entry: point });
    expect(pointExample).toContain(
      "env.getExtensionPoint(thingExtensionPoint).registerThing(",
    );
    // Contributions belong in init: the loader refuses getExtensionPoint
    // while register() runs, so the example must never place it there.
    expect(pointExample).toContain("env.registerInit({ init: async () => {");
    expect(pointExample).not.toContain("register(env) { ... }");
  });

  test("oversizedPages flags a page over the docs-index budget", () => {
    const big = new Map([["a.md", "x".repeat(30 * 1024)], ["b.md", "ok"]]);
    expect(oversizedPages({ pages: big }).map((p) => p.path)).toEqual(["a.md"]);
  });
});

describe("helpers", () => {
  test("groupOfPackage strips the scope and the layer suffix", () => {
    expect(groupOfPackage({ packageName: "@checkstack/catalog-common" })).toBe(
      "catalog",
    );
    expect(
      groupOfPackage({ packageName: "@checkstack/script-packages-backend" }),
    ).toBe("script-packages");
    expect(groupOfPackage({ packageName: "@checkstack/frontend-api" })).toBe(
      "frontend-api",
    );
  });

  test("firstSentence keeps e.g. and i.e. inside the sentence", () => {
    expect(
      firstSentence({ text: "Adds a thing, e.g. a badge. More detail." }),
    ).toBe("Adds a thing, e.g. a badge.");
    expect(firstSentence({ text: "No full stop here" })).toBe(
      "No full stop here",
    );
  });
});
