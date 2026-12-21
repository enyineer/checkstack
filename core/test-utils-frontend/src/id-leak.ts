/**
 * Runtime half of the "never show a raw id" guard (the static half is the
 * `checkstack/no-raw-id-display` lint rule).
 *
 * `findIdLeaks` walks the VISIBLE text of a page - text nodes plus the
 * accessible-name attributes `title`, `aria-label` and `placeholder` - and
 * reports every UUID it finds with the element path. Ids are UUIDs everywhere
 * on the platform (database `uuid` primary keys), so one pattern covers them.
 *
 * Exempt: anything inside (or marked) `[data-id-display]` - the attribute that
 * `<IdText>` and `<CopyableValue>` from `@checkstack/ui` set on identifiers
 * that are shown ON PURPOSE (request ids, API tokens, trace ids) - plus
 * script/style content, form-control values and code editors, whose content is
 * user-authored text rather than platform output.
 *
 * A second pattern catches PLUGIN-DEFINED ids: `<loadedPluginId>.<slug>` text
 * (`metricstream.metric-window`, `healthcheck-http.http`). `definitionIdPattern`
 * builds it from the plugin ids the app loaded, so a leaked collector, strategy,
 * trigger or problem-kind id fails the scan the same way a UUID does. Domain
 * names (`catalog.example.com`) and file names are not matched.
 *
 * Playwright-free on purpose: the page is a structural type so the module is
 * unit-testable without a browser; `playwright.ts` wires it in as a fixture.
 */

/** A UUID in any version, case-insensitive. */
export const UUID_PATTERN =
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;

/** Every UUID in a piece of text. */
export function findUuids({ text }: { text: string }): string[] {
  return text.match(UUID_PATTERN) ?? [];
}

/**
 * Source of a regex matching `<pluginId>.<slug>` for the given loaded plugin
 * ids. The slug is a lowercase/camel identifier and must not continue as a
 * domain or file name (`.com`, `.json`), nor sit inside a path, address or URL (`backstage.io/oidc-sub` is a
 * domain-qualified key, not a plugin id).
 */
export function definitionIdPattern({
  pluginIds,
}: {
  pluginIds: readonly string[];
}): string | undefined {
  const ids = [...new Set(pluginIds)]
    .filter((id) => /^[a-z][\w-]*$/i.test(id))
    .toSorted((a, b) => b.length - a.length)
    .map((id) => id.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`));
  if (ids.length === 0) return undefined;
  return String.raw`(?<![\w./@:-])(?:${ids.join("|")})\.(?!(?:json|ya?ml|tsx?|jsx?|mjs|md|txt|csv|html?|css|log|sql|zip|png|svg|jpe?g|pdf)(?![\w-]))[a-z][a-zA-Z0-9]*(?:-[a-zA-Z0-9]+)*(?![\w-]*\.[a-zA-Z]|[\w-]|\/[\w-])`;
}

/** One id shown where it should not be. */
export interface IdLeak {
  /** The UUID that was visible. */
  id: string;
  /** Where it was: `text` content or an attribute (`title`, `aria-label`, ...). */
  where: string;
  /** The text it appeared in (trimmed, truncated). */
  text: string;
  /** A CSS-ish path to the element, for finding it in the app. */
  path: string;
}

/** The slice of a Playwright `Page` the scanner needs. */
export interface EvaluatingPage {
  evaluate<Result, Arg>(
    pageFunction: (arg: Arg) => Result,
    arg: Arg,
  ): Promise<Result>;
  isClosed(): boolean;
  url(): string;
}

/**
 * Runs inside the browser. Self-contained (no closure over module scope):
 * Playwright serialises the function source.
 */
function collectLeaks({
  pattern,
  definitionPattern,
}: {
  pattern: string;
  definitionPattern?: string;
}): IdLeak[] {
  // One alternation: UUIDs (case-insensitive) and, when given, plugin-defined
  // ids (case-sensitive, so prose like "Healthcheck." never matches).
  const uuidRegex = new RegExp(pattern, "gi");
  const definitionRegex = definitionPattern
    ? new RegExp(definitionPattern, "g")
    : undefined;
  const leaks: IdLeak[] = [];
  const SKIP_TAGS = new Set([
    "SCRIPT",
    "STYLE",
    "NOSCRIPT",
    "TEXTAREA",
    "INPUT",
    "SELECT",
    "TEMPLATE",
  ]);

  const pathOf = (element: Element): string => {
    const parts: string[] = [];
    let current: Element | null = element;
    while (current && current !== document.body && parts.length < 6) {
      let part = current.tagName.toLowerCase();
      const testId = (current as HTMLElement).dataset?.testid;
      if (testId) part += `[data-testid="${testId}"]`;
      else if (current.id && !(new RegExp(pattern, "i")).test(current.id)) {
        part += `#${current.id}`;
      }
      parts.unshift(part);
      current = current.parentElement;
    }
    return parts.join(" > ");
  };

  // Must stay inside: Playwright serialises this function into the browser.
  // eslint-disable-next-line unicorn/consistent-function-scoping -- serialised into the page
  const isVisible = (element: Element): boolean => {
    const check = (
      element as Element & {
        checkVisibility?: (options: Record<string, boolean>) => boolean;
      }
    ).checkVisibility;
    return check
      ? check.call(element, { checkOpacity: false, checkVisibilityCSS: true })
      : (element as HTMLElement).offsetParent !== null;
  };

  const isExempt = (element: Element): boolean =>
    SKIP_TAGS.has(element.tagName) ||
    // `data-id-display="key"` marks a human-readable key that must never be a
    // UUID, so it is NOT exempt.
    element.closest(
      "[data-id-display]:not([data-id-display='key']), .cm-editor, .monaco-editor, [contenteditable='true']",
    ) !== null;

  const report = ({
    text,
    where,
    element,
  }: {
    text: string;
    where: string;
    element: Element;
  }) => {
    const found = [
      ...(text.match(uuidRegex) ?? []),
      ...(definitionRegex ? (text.match(definitionRegex) ?? []) : []),
    ];
    if (found.length === 0) return;
    for (const id of new Set(found)) {
      leaks.push({
        id,
        where,
        text: text.trim().slice(0, 160),
        path: pathOf(element),
      });
    }
  };

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const element = node.parentElement;
    const text = node.textContent ?? "";
    if (!element || text.length < (definitionRegex ? 5 : 36)) continue;
    if (isExempt(element) || !isVisible(element)) continue;
    report({ text, where: "text", element });
  }

  for (const element of document.body.querySelectorAll(
    "[title], [aria-label], [placeholder]",
  )) {
    if (isExempt(element) && !SKIP_TAGS.has(element.tagName)) continue;
    if (
      element.closest("[data-id-display]:not([data-id-display='key'])") ||
      !isVisible(element)
    ) {
      continue;
    }
    for (const attribute of ["title", "aria-label", "placeholder"]) {
      const value = element.getAttribute(attribute);
      if (value) report({ text: value, where: attribute, element });
    }
  }
  return leaks;
}

/** Scan a page; resolves to `[]` for a closed page. */
export async function findIdLeaks({
  page,
  pluginIds = [],
}: {
  page: EvaluatingPage;
  /** The loaded plugin ids: `<pluginId>.<slug>` text is then a leak too. */
  pluginIds?: readonly string[];
}): Promise<IdLeak[]> {
  if (page.isClosed()) return [];
  return page.evaluate(collectLeaks, {
    pattern: UUID_PATTERN.source,
    definitionPattern: definitionIdPattern({ pluginIds }),
  });
}

/** The failure message for a set of leaks. */
export function describeIdLeaks({ leaks }: { leaks: readonly IdLeak[] }): string {
  return [
    `The page showed ${leaks.length} raw id${leaks.length === 1 ? "" : "s"} (record ids or plugin-defined ids like \`plugin.slug\`) where a name or title belongs:`,
    ...leaks.map(
      (leak) =>
        `  - ${leak.id} in ${leak.where} of ${leak.path}\n      "${leak.text}"`,
    ),
    "Show the record's name instead (placeholder while loading, 'Unknown <thing>' when missing). For plugin-defined ids (collector, strategy, trigger, kind, ...) use <DefinitionName/> from @checkstack/ui.",
    "If the id is meant to be read (a request id, a token), render it with <IdText> or <CopyableValue> from @checkstack/ui.",
  ].join("\n");
}
