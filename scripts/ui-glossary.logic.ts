import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";
import { forbiddenWordsIn } from "../core/common/src/glossary";
import { docsHeadingsIn, uiTextsIn, type UiText } from "./ui-text.logic";

/** Reads every text of the product and finds the words `GLOSSARY` forbids. */

const ROOT = path.join(import.meta.dir, "..");

const SOURCES = ["core/*/src/**/*.{ts,tsx}", "plugins/*/src/**/*.{ts,tsx}"];
/** The developer guide speaks about code, so it may name the parts of the code. */
const DOCS = "docs/src/content/docs/user-guide/**/*.{md,mdx}";

const NOT_READ =
  /\.(test|stories|it)\.|\/generated\/|node_modules|fixture|\/testing\/|^core\/(e2e|screenshots|test-|scripts|sdk|dev-)/;

export interface GlossaryHit extends UiText {
  file: string;
  word: string;
  use: string;
}

/** The label of a green mark that only says that something is switched on. */
const ON_WORD = /^(Enabled|On|Active)$/;
export const GREEN_ON = "green for On";

/**
 * `status: "up"` next to `label: "Enabled"`: a green mark that says "it works"
 * about a thing that is only switched on. `OnOffBadge` is for that.
 */
export function greenOnIn({ source }: { source: string }): UiText[] {
  const found: UiText[] = [];
  for (const match of source.matchAll(/\{[^{}]*\}|<[A-Z][^<>]*>/g)) {
    const [text] = match;
    if (!/\bstatus(?::\s*|=)"up"/.test(text)) continue;
    const label = /\blabel(?::\s*|=)"([^"]*)"/.exec(text)?.[1];
    if (label === undefined || !ON_WORD.test(label)) continue;
    found.push({ text: label, line: source.slice(0, match.index).split("\n").length });
  }
  return found;
}

export function glossaryHits(): GlossaryHit[] {
  const hits: GlossaryHit[] = [];
  const add = ({ file, texts }: { file: string; texts: UiText[] }) => {
    for (const text of texts) {
      for (const forbidden of forbiddenWordsIn(text)) hits.push({ file, ...text, ...forbidden });
    }
  };
  for (const pattern of SOURCES) {
    for (const file of new Glob(pattern).scanSync(ROOT)) {
      if (NOT_READ.test(file)) continue;
      const source = readFileSync(path.join(ROOT, file), "utf8");
      add({ file, texts: uiTextsIn({ file, source }) });
      for (const text of greenOnIn({ source })) {
        hits.push({ file, ...text, word: GREEN_ON, use: "OnOffBadge" });
      }
    }
  }
  for (const file of new Glob(DOCS).scanSync(ROOT)) {
    add({ file, texts: docsHeadingsIn({ source: readFileSync(path.join(ROOT, file), "utf8") }) });
  }
  return hits.toSorted((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
}
