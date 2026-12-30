import { FALLBACK_LOCALE } from "./call-flow";
import { nodeTitle, type FlowNodeCatalog } from "./flow-node-type";
import { readableTemplate } from "./template";

/** The parts of a node its name is made from; a graph that is not valid yet has them too. */
export interface NamedNode {
  readonly id: string;
  readonly type: string;
  readonly [field: string]: unknown;
}

/** How many characters of a step's text its name quotes. */
const EXCERPT_MAX = 30;

/** The first text a step says, in the locale (its first filled-in text field), readable, or "". */
export function flowNodeText({
  node,
  locale,
  catalog,
}: {
  node: Readonly<Record<string, unknown>> & { type: string };
  locale: string;
  catalog: FlowNodeCatalog;
}): string {
  for (const { field } of catalog.get({ type: node.type })?.textFields ?? []) {
    const texts = node[field];
    if (typeof texts !== "object" || texts === null) continue;
    const byLocale = texts as Record<string, unknown>;
    for (const text of [
      byLocale[locale],
      byLocale[FALLBACK_LOCALE],
      ...Object.values(byLocale),
    ]) {
      if (typeof text === "string" && text.trim() !== "")
        return readableTemplate({ template: text }).trim();
    }
  }
  return "";
}

/**
 * What a person calls a step, the same everywhere (cards, outline, inspector,
 * "goes to" lists, validation messages): its title ("Ask for a key") when no
 * other step shares it; else what it says (`Say "We could not reach you."`,
 * cut to about 30 characters); and a number only when steps still look alike
 * (`Say 2`). Never its id: ids are bookkeeping.
 */
export function flowStepName({
  nodes,
  node,
  locale = FALLBACK_LOCALE,
  catalog,
}: {
  nodes: readonly NamedNode[];
  node: NamedNode;
  locale?: string;
  catalog: FlowNodeCatalog;
}): string {
  const titleOf = (candidate: NamedNode) =>
    nodeTitle({ node: candidate, catalog });
  const title = titleOf(node);
  const sameTitle = nodes.filter((candidate) => titleOf(candidate) === title);
  if (sameTitle.length <= 1) return title;
  const quoted = (candidate: NamedNode) => {
    const text = flowNodeText({ node: candidate, locale, catalog });
    if (text === "") return title;
    const excerpt =
      text.length <= EXCERPT_MAX
        ? text
        : `${text.slice(0, EXCERPT_MAX).trimEnd()}…`;
    return `${title} "${excerpt}"`;
  };
  const name = quoted(node);
  const same = sameTitle.filter((candidate) => quoted(candidate) === name);
  return same.length > 1 ? `${name} ${same.indexOf(node) + 1}` : name;
}
