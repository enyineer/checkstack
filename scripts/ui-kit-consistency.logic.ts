/**
 * Pure logic of the UI-kit consistency guard (`scripts/ui-kit-consistency.guard.test.ts`,
 * `bun run check:ui-kit`).
 *
 * The guard keeps frontend code on the shared `@checkstack/ui` components. Each
 * RULE finds one hand-rolled pattern that has a kit replacement. Existing
 * violations are tolerated through per-package RATCHET baselines
 * (`scripts/ui-kit-allowlist/<package>.json`: rule -> file -> count) that may
 * only go DOWN: a count that rises, a new file, or a baseline that is higher
 * than the real count (stale) all fail. A genuinely raw spot carries an inline
 * `// ui-kit-allow: <rule> <reason>` comment instead of a baseline entry.
 *
 * Everything here is pure (strings in, numbers out) so it is unit-tested in
 * `ui-kit-consistency.logic.test.ts`.
 */

/** One place where a rule matched. `line` is 1-based. */
export interface RuleHit {
  line: number;
}

export interface UiKitRule {
  id: string;
  /** What the pattern is. */
  summary: string;
  /** What to use instead. */
  useInstead: string;
  /** Offsets (into the comment-stripped source) where the rule matched. */
  find: (props: { source: string }) => number[];
}

// ---- source preparation ------------------------------------------------------

/**
 * Replace comments with spaces (newlines kept, so offsets and line numbers
 * still line up). A `//` directly after `:` is a URL scheme, not a comment.
 */
export function stripComments({ source }: { source: string }): string {
  let out = "";
  let i = 0;
  while (i < source.length) {
    const two = source.slice(i, i + 2);
    const previous = i > 0 ? source[i - 1] : "";
    if (two === "/*") {
      const end = source.indexOf("*/", i + 2);
      const stop = end === -1 ? source.length : end + 2;
      out += source.slice(i, stop).replaceAll(/[^\n]/g, " ");
      i = stop;
    } else if (two === "//" && previous !== ":") {
      const end = source.indexOf("\n", i);
      const stop = end === -1 ? source.length : end;
      out += " ".repeat(stop - i);
      i = stop;
    } else {
      out += source[i];
      i += 1;
    }
  }
  return out;
}

/** 1-based line of an offset. */
export function lineOf({ source, index }: { source: string; index: number }): number {
  let line = 1;
  for (let i = 0; i < index && i < source.length; i += 1) {
    if (source[i] === "\n") line += 1;
  }
  return line;
}

/**
 * The text of the JSX opening tag that starts at `start` (`<button ...>`),
 * through its closing `>`. Braces and quotes are tracked so an arrow function
 * or a `>` inside an attribute expression does not end the tag early.
 */
export function openingTag({ source, start }: { source: string; start: number }): string {
  let depth = 0;
  let quote: string | undefined;
  for (let i = start; i < source.length; i += 1) {
    const ch = source[i];
    if (quote) {
      if (ch === quote && source[i - 1] !== "\\") quote = undefined;
      continue;
    }
    switch (ch) {
    case '"': 
    case "'": 
    case "`": {
      quote = ch;
    
    break;
    }
    case "{": {
      depth += 1;
    
    break;
    }
    case "}": {
      depth -= 1;
    
    break;
    }
    default: { if (ch === ">" && depth <= 0) {
      return source.slice(start, i + 1);
    }
    }
    }
  }
  return source.slice(start);
}

interface TagMatch {
  index: number;
  text: string;
}

/** Every JSX opening tag of the given element names. */
export function findOpeningTags({
  source,
  names,
}: {
  source: string;
  names: readonly string[];
}): TagMatch[] {
  const pattern = new RegExp(String.raw`<(?:${names.join("|")})(?=[\s/>])`, "g");
  const tags: TagMatch[] = [];
  for (const match of source.matchAll(pattern)) {
    tags.push({ index: match.index, text: openingTag({ source, start: match.index }) });
  }
  return tags;
}

function regexIndices({ source, pattern }: { source: string; pattern: RegExp }): number[] {
  const global = pattern.global ? pattern : new RegExp(pattern.source, `${pattern.flags}g`);
  return [...source.matchAll(global)].map((match) => match.index);
}

// ---- date-fns ------------------------------------------------------------------

const DATE_FNS_FROM = /from\s*["']date-fns(?:\/([\w-]+))?["']/g;

/**
 * Local names under which `date-fns` functions are imported:
 * `{ format, formatDistanceToNow as ago }` gives `[["format","format"], ["formatDistanceToNow","ago"]]`
 * (original, local); a `date-fns/format` default import maps `format`.
 * Walks back from each `from "date-fns"` to its `import` keyword (no
 * backtracking-prone single regex).
 */
export function dateFnsImports({ source }: { source: string }): Array<[string, string]> {
  const names: Array<[string, string]> = [];
  for (const match of source.matchAll(DATE_FNS_FROM)) {
    const start = source.lastIndexOf("import", match.index);
    if (start === -1) continue;
    const clause = source.slice(start + "import".length, match.index).replace(/^\s*type\s/, "");
    const subpath = match[1];
    const open = clause.indexOf("{");
    const head = (open === -1 ? clause : clause.slice(0, open)).replaceAll(",", " ").trim();
    if (head !== "" && subpath) names.push([subpath, head]);
    if (open === -1) continue;
    const close = clause.indexOf("}", open);
    const braces = clause.slice(open + 1, close === -1 ? undefined : close);
    for (const part of braces.split(",")) {
      const piece = part.trim().replace(/^type\s+/, "");
      if (piece === "") continue;
      const [original, alias] = piece.split(" as ").map((name) => name.trim());
      if (original) names.push([original, alias ?? original]);
    }
  }
  return names;
}

function dateFnsCalls({
  source,
  functions,
}: {
  source: string;
  functions: ReadonlySet<string>;
}): number[] {
  const indices: number[] = [];
  for (const [original, local] of dateFnsImports({ source })) {
    if (!functions.has(original)) continue;
    indices.push(
      ...regexIndices({ source, pattern: new RegExp(String.raw`(?<![.\w])${local}\s*\(`, "g") }),
    );
  }
  return indices;
}

const RELATIVE_FNS = new Set([
  "formatDistanceToNow",
  "formatDistanceToNowStrict",
  "formatDistance",
  "formatDistanceStrict",
  "formatRelative",
]);

// ---- rules ---------------------------------------------------------------------

const tagRule = ({
  names,
  test,
}: {
  names: readonly string[];
  test?: (tag: string) => boolean;
}): ((props: { source: string }) => number[]) => {
  return ({ source }) =>
    findOpeningTags({ source, names })
      .filter((tag) => (test ? test(tag.text) : true))
      .map((tag) => tag.index);
};

const hasClassName = (tag: string): boolean => /\bclassName\s*=/.test(tag);

/** A bordered, padded box assembled by hand: rounded + border + opaque fill + padding. */
function isBorderedSurface(tag: string): boolean {
  return (
    /\brounded(?:-lg|-md)?\b/.test(tag) &&
    /(?<![\w-])border(?![\w-])/.test(tag) &&
    /\bbg-(?:card|surface|surface-inset)\b/.test(tag) &&
    /\bp[xy]?-[3-6]\b/.test(tag)
  );
}

function isFieldError(tag: string): boolean {
  return (
    /\btext-(?:xs|sm)\b/.test(tag) &&
    /\btext-(?:destructive|status-down-text)\b/.test(tag)
  );
}

/** Every one-line string literal of a source, with its offset. */
function stringLiterals({ source }: { source: string }): Array<{ index: number; text: string }> {
  return [...source.matchAll(/"([^"\n]*)"|'([^'\n]*)'|`([^`\n]*)`/g)].map((match) => ({
    index: match.index,
    text: match[1] ?? match[2] ?? match[3] ?? "",
  }));
}

/**
 * A class string that makes a link nobody can see: ink ("text-primary" is the
 * text color), or one that turns blue and underlined only under a mouse pointer.
 */
function isUnmarkedLink(classes: string): boolean {
  const tokens = classes.split(/\s+/);
  const has = (token: string) => tokens.includes(token);
  if (has("text-primary")) return has("underline") || has("hover:underline");
  return (has("text-link") || has("hover:text-link")) && has("hover:underline") && !has("underline");
}

/** Icons of an action the kit draws itself (`ActionIcon`, `RowActions` with a `kind`). */
const ACTION_ICONS = new Set([
  "Trash", "Trash2", "TrashIcon", "Trash2Icon",
  "Edit", "Edit2", "Edit3", "Pencil", "PencilLine", "SquarePen", "PenSquare", "FilePen",
]);

/** Local names of every `lucide-react` import, with the original and its offset. */
export function lucideImports({
  source,
}: {
  source: string;
}): Array<{ original: string; local: string; index: number }> {
  const names: Array<{ original: string; local: string; index: number }> = [];
  for (const match of source.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']lucide-react["']/g)) {
    const start = match.index + match[0].indexOf("{") + 1;
    for (const part of (match[1] ?? "").matchAll(/(?:type\s+)?(\w+)(?:\s+as\s+(\w+))?/g)) {
      const original = part[1] ?? "";
      names.push({ original, local: part[2] ?? original, index: start + part.index });
    }
  }
  return names;
}

/** The first child of every element `name`: its tag name, when it is an element. */
function firstChildren({
  source,
  name,
}: {
  source: string;
  name: string;
}): Array<{ index: number; child: string }> {
  return findOpeningTags({ source, names: [name] })
    .filter((tag) => !tag.text.endsWith("/>"))
    .flatMap((tag) => {
      const start = tag.index + tag.text.length;
      const child = /^(?:\{[^{}<]*&&[\s(]*)?<(\w+)/.exec(source.slice(start, start + 400).trimStart());
      return child?.[1] ? [{ index: tag.index, child: child[1] }] : [];
    });
}

/** The words of every `<Button>` that has only an icon and plain text in it. */
function buttonWords({ source }: { source: string }): Array<{ index: number; words: string }> {
  return findOpeningTags({ source, names: ["Button"] })
    .filter((tag) => !tag.text.endsWith("/>"))
    .flatMap((tag) => {
      const start = tag.index + tag.text.length;
      const end = source.indexOf("</Button>", start);
      if (end === -1) return [];
      const words = source
        .slice(start, end)
        .replaceAll(/<\w[^<>]*\/>/g, " ")
        // Every wording a condition can give: `{pending ? "Saving..." : "Save limit"}`.
        .replaceAll(/\{[^{}]*\}/g, (expression) =>
          [...expression.matchAll(/["'`]([^"'`]*)["'`]/g)].map((text) => text[1]).join("\n"),
        );
      return words
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line !== "")
        .map((line) => ({ index: tag.index, words: line }));
    });
}

/** Every size below 12px, as a class, an SVG attribute or a style. */
const SMALL_TEXT = [
  /\btext-\[(?:\d|1[01])(?:\.\d+)?px\]/,
  /\btext-\[0?\.[0-6]\d*r?em\]/,
  /\bfont-?[sS]ize\s*[=:]\s*[{"'`]*(?:\d|1[01])(?:\.\d+)?(?:px)?["'`}\s,;]/,
];

/** A figure in display size: 20px and up with digits of equal width or the code face. */
function isBigNumber(tag: string): boolean {
  return (
    /\btext-(?:xl|[2-9]xl|kpi|wall)\b/.test(tag) &&
    /\b(?:tabular-nums|numeric|font-mono)\b/.test(tag)
  );
}

/** Column headings with one fixed word: "Status", "Name", "Owning team". */
const FREE_HEADERS = "State|Health|Title|Owner|Owners|Team|Teams|Owning teams|Actions";

export const UI_KIT_RULES: readonly UiKitRule[] = [
  {
    id: "unmarked-link",
    summary: "a link that is ink-colored, or underlined only on hover",
    useInstead: "linkClass (blue and always underlined), or Button variant link",
    find: ({ source }) =>
      stringLiterals({ source })
        .filter((literal) => isUnmarkedLink(literal.text))
        .map((literal) => literal.index),
  },
  {
    id: "raw-enum-text",
    summary: 'a stored value made readable with .replace("_", " ")',
    useInstead: "a label map from the value to its word (visibilityLabel is one)",
    find: ({ source }) =>
      regexIndices({ source, pattern: /\.replace(?:All)?\(\s*(?:"_"|'_'|\/_\/g?)\s*,\s*["'] ["']/ }),
  },
  {
    id: "raw-severity",
    summary: "a stored severity shown as it is stored, in lowercase",
    useInstead:
      "the label of the owning plugin: incidentSeverityLabel, problemSeverityLabel, ANNOUNCEMENT_SEVERITY_LABELS, AUDIT_SEVERITY_LABELS, severityBandLabel",
    find: ({ source }) => [
      // `<span>{row.severity}</span>`, `${problem.severity}` in a text, `label={x ?? row.severity}`.
      ...regexIndices({ source, pattern: />\s*\{[\w.?!]*\b(?:severity|importance)\}/ }),
      ...regexIndices({ source, pattern: /\((?:\$\{)[\w.?!]*\b(?:severity|importance)\}/ }),
      ...regexIndices({ source, pattern: /\b(?:label|title|children)=\{(?:[^{}]*[^\w{}])?\w+\??\.(?:severity|importance)\}/ }),
    ],
  },
  {
    id: "break-all",
    summary: "break-all, which splits words that would fit on the next line",
    useInstead: "[overflow-wrap:anywhere]",
    find: ({ source }) => regexIndices({ source, pattern: /(?<![\w-])break-all(?![\w-])/ }),
  },
  {
    id: "disclosure-without-chevron",
    summary: "a button that opens a panel in place without showing it",
    useInstead: "a turning ChevronDown in the button, or Disclosure",
    find: ({ source }) => (/\bChevron(?:Down|Right|Up)\b/.test(source)
      ? []
      : regexIndices({ source, pattern: /\{\.\.\.[\w.]*triggerProps\}/ })),
  },
  {
    id: "raw-button",
    summary: "a styled raw <button>",
    useInstead:
      "Button (variant link + size inline for text links), IconButton, Chip, SegmentedControl, Disclosure, OptionCard, DropdownMenuItem, ListboxOption",
    find: tagRule({ names: ["button"], test: hasClassName }),
  },
  {
    id: "raw-dl",
    summary: "a hand-written <dl> label/value grid",
    useInstead: "FactList (size, layout, columns, divided, mono, labelWidth)",
    find: tagRule({ names: ["dl"] }),
  },
  {
    id: "raw-details",
    summary: "a native <details>",
    useInstead: "Disclosure, useDisclosure, SectionCard collapsible, Accordion",
    find: tagRule({ names: ["details"] }),
  },
  {
    id: "raw-table",
    summary: "a raw <table>",
    useInstead: "Table, TableHeader, TableBody, TableRow, TableHead, TableCell (density, bare)",
    find: tagRule({ names: ["table"] }),
  },
  {
    id: "raw-pre",
    summary: "a raw <pre> block",
    useInstead: "CodeBlock (copyNoun for a copy button) or CopyableValue multiline",
    find: tagRule({ names: ["pre"] }),
  },
  {
    id: "raw-kbd",
    summary: "a raw <kbd>",
    useInstead: "Kbd",
    find: tagRule({ names: ["kbd"] }),
  },
  {
    id: "raw-radio",
    summary: 'a native type="radio" input',
    useInstead: "RadioGroup + RadioGroupItem (OptionCard for cards)",
    find: ({ source }) => regexIndices({ source, pattern: /type\s*=\s*["']radio["']/ }),
  },
  {
    id: "raw-textarea",
    summary: "a raw <textarea>",
    useInstead: "Textarea",
    find: tagRule({ names: ["textarea"] }),
  },
  {
    id: "raw-clipboard",
    summary: "a direct navigator.clipboard call",
    useInstead: "useCopyToClipboard, CopyButton or CopyableValue",
    find: ({ source }) => regexIndices({ source, pattern: /navigator\.clipboard/ }),
  },
  {
    id: "date-fns-relative",
    summary: "date-fns relative formatting (formatDistanceToNow, ...)",
    useInstead: 'DateTimeText mode="relative" (or formatRelativeTime)',
    find: ({ source }) => dateFnsCalls({ source, functions: RELATIVE_FNS }),
  },
  {
    id: "date-fns-format",
    summary: "date-fns format(): browser time zone, ignores the user's display zone preference",
    useInstead:
      'DateTimeText (mode datetime | datetime-seconds | date | time) or useDateFormatters()',
    find: ({ source }) => dateFnsCalls({ source, functions: new Set(["format"]) }),
  },
  {
    id: "hardcoded-locale",
    summary: 'a hard-coded "en-US" locale in toLocale*/Intl',
    useInstead: "formatDateTime, formatNumber, formatBytes and the other shared formatters",
    find: ({ source }) =>
      regexIndices({ source, pattern: /(?:toLocale\w*|Intl\.\w+)\(\s*["']en-US["']/ }),
  },
  {
    id: "status-fill-as-text",
    summary: "a status FILL token (text-status-ok) used as a text color",
    useInstead: "the -text token (text-status-ok-text), StatusGlyph or KpiValue status",
    find: ({ source }) =>
      regexIndices({
        source,
        pattern: /\btext-status-(?:ok|warn|up|degraded|down|unknown|info)(?![\w-])/,
      }),
  },
  {
    id: "tinted-status-fill",
    summary: "a tinted status/semantic fill (bg-warning/10)",
    useInstead: "Alert (flat opaque surface, status border) or a flat token surface",
    find: ({ source }) =>
      regexIndices({
        source,
        pattern:
          /\bbg-(?:status-[a-z-]+|destructive|warning|success|info)\/(?:[1-9]|[12]\d|30)(?!\d)/,
      }),
  },
  {
    id: "hover-drift",
    summary: "hover:bg-accent / hover:bg-muted (the kit's neutral hover is bg-hover)",
    useInstead: "hover:bg-hover",
    find: ({ source }) => regexIndices({ source, pattern: /\bhover:bg-(?:accent|muted)\b/ }),
  },
  {
    id: "spin-outside-spinner",
    summary: "animate-spin outside the kit",
    useInstead: "Spinner (icon prop for a refresh icon), which owns the isLowPower gate",
    find: ({ source }) => regexIndices({ source, pattern: /\banimate-spin\b/ }),
  },
  {
    id: "field-error-p",
    summary: "a hand-written text-destructive error line",
    useInstead: 'FormError (className="text-xs" for the small size)',
    find: tagRule({ names: ["p", "span", "div"], test: isFieldError }),
  },
  {
    id: "loading-paragraph",
    summary: 'a "Loading..." paragraph',
    useInstead: "Skeleton, Spinner label=..., QueryBoundary",
    find: ({ source }) =>
      regexIndices({
        source,
        pattern: />\s*(?:Loading|Checking|Searching)[^<>{}]{0,30}(?:\.\.\.|\u2026)\s*</,
      }),
  },
  {
    id: "raw-subheading",
    summary: "a hand-styled <h3>/<h4> sub-heading",
    useInstead: "Subheading (headingLevel, variant), SectionCard title",
    find: tagRule({ names: ["h3", "h4"], test: hasClassName }),
  },
  {
    id: "bordered-surface",
    summary: "a hand-built bordered, padded box",
    useInstead: "Panel (inside a page or card), SectionCard / Card (a section)",
    find: tagRule({
      names: ["div", "section", "li", "ul", "dl", "aside"],
      test: isBorderedSurface,
    }),
  },
  {
    id: "local-back-link",
    summary: "a hand-rolled back link",
    useInstead: "<BackLink asChild><Link to=...>Label</Link></BackLink>",
    find: ({ source }) => [
      ...regexIndices({ source, pattern: /(?:function|const|class)\s+BackLink\b/ }),
      ...regexIndices({ source, pattern: /<Link\b[^>]*>\s*<ArrowLeft\b/ }),
    ],
  },
  {
    id: "raw-action-icon",
    summary: "a bin or a pencil imported from lucide-react",
    useInstead:
      '`kind: "edit" | "delete" | ...` in a row action, DeleteIconButton for a bin on its own, ActionIcon in a labeled button',
    find: ({ source }) =>
      lucideImports({ source })
        .filter(({ original }) => ACTION_ICONS.has(original))
        .map(({ index }) => index),
  },
  {
    id: "small-text",
    summary: "text below 12px",
    useInstead: "text-xs, or CHART_FONT_PX inside an SVG",
    find: ({ source }) => SMALL_TEXT.flatMap((pattern) => regexIndices({ source, pattern })),
  },
  {
    id: "raw-cancel",
    summary: "a hand-written Cancel button",
    useInstead: "CancelButton, or DialogCancel in a dialog footer",
    find: ({ source }) =>
      buttonWords({ source })
        .filter(({ words }) => words === "Cancel")
        .map(({ index }) => index),
  },
  {
    id: "save-words",
    summary: 'a save button with words of its own ("Save limit")',
    useInstead: 'SettingsForm or SettingsSaveBar on a page, SaveChangesButton in a dialog',
    find: ({ source }) => [
      ...buttonWords({ source })
        .filter(({ words }) => /^Save\b/.test(words) && words !== "Save changes")
        .map(({ index }) => index),
      ...regexIndices({ source, pattern: /\bsaveLabel\b/ }),
    ],
  },
  {
    id: "raw-save-changes",
    summary: 'a hand-written "Save changes" button, which is on before anything changed',
    useInstead: "SaveChangesButton in a dialog or a row, SettingsSaveBar or EditorSaveBar on a page",
    find: ({ source }) => [
      ...buttonWords({ source })
        .filter(({ words }) => words === "Save changes")
        .map(({ index }) => index),
      // `dirty` has to compare: a constant offers the save again.
      ...findOpeningTags({ source, names: ["SaveChangesButton"] })
        .filter(({ text }) => /\bdirty(?:=\{true\}|(?=[\s/>]))/.test(text))
        .map(({ index }) => index),
    ],
  },
  {
    id: "raw-link-class",
    summary: "a link styled by hand",
    useInstead: "linkClass",
    find: ({ source }) => [
      ...stringLiterals({ source })
        .filter(({ text }) => {
          const tokens = text.split(/\s+/);
          return tokens.includes("text-link") && tokens.some((token) => token.endsWith("underline"));
        })
        .map(({ index }) => index),
      ...findOpeningTags({ source, names: ["a", "Link", "NavLink"] })
        .filter(({ text }) => /["'`\s](?:hover:)?underline["'`\s]/.test(text) && !text.includes("text-link"))
        .map(({ index }) => index),
    ],
  },
  {
    id: "raw-alert-icon",
    summary: "an icon placed directly in an Alert, which leaves it without a color",
    useInstead: "<AlertIcon><Icon /></AlertIcon>",
    find: ({ source }) => {
      const icons = new Set([
        "DynamicIcon",
        "StatusGlyph",
        ...lucideImports({ source }).map(({ local }) => local),
      ]);
      return firstChildren({ source, name: "Alert" })
        .filter(({ child }) => icons.has(child))
        .map(({ index }) => index);
    },
  },
  {
    id: "big-number",
    summary: "a figure in display size styled by hand",
    useInstead: 'StatTile (variant="plain" inside a card), or KpiValue without a label',
    find: ({ source }) => [
      ...tagRule({ names: ["p", "span", "div", "dd", "strong"], test: isBigNumber })({ source }),
      ...tagRule({ names: ["KpiValue"], test: (tag) => tag.includes("font-mono") })({ source }),
    ],
  },
  {
    id: "view-all",
    summary: 'a "View all" link outside the header of its section',
    useInstead: "SectionCardAction in the `action` of SectionCard",
    find: ({ source }) =>
      regexIndices({ source, pattern: /\bView all\b/ }).filter((index) => {
        const open = source.slice(0, index).match(/<[A-Z]\w*(?=[\s>])/g)?.at(-1);
        return open !== "<SectionCardAction";
      }),
  },
  {
    id: "search-words",
    summary: "a search field or an all-option with words of its own",
    useInstead:
      'SearchInput what="systems"; in a table `noun` and the `label` of a filter say it all',
    find: ({ source }) => [
      ...regexIndices({
        source,
        pattern: /\bplaceholder=\{?\s*["'`](?:Search|Filter|Find)\b/,
      }),
      ...regexIndices({ source, pattern: /\b(?:searchPlaceholder|anyLabel|filterAnyLabel)\b/ }),
    ],
  },
  {
    id: "header-words",
    summary: `a column headed ${FREE_HEADERS.replaceAll("|", ", ")}`,
    useInstead:
      'the slots `status`, `name` and `actions`, teamColumn; "Status", "Name", "Owning team" and an sr-only "Actions" in a raw table',
    find: ({ source }) => [
      ...regexIndices({
        source,
        pattern: new RegExp(String.raw`\b(?:header|nameOf)\s*:\s*["'\x60](?:${FREE_HEADERS})?["'\x60]`),
      }),
      ...regexIndices({
        source,
        pattern: new RegExp(String.raw`<TableHead\b[^>]*>\s*(?:(?:${FREE_HEADERS})\s*)?</TableHead>`),
      }),
    ],
  },
  {
    id: "hidden-focus",
    summary: "a button or link that turns its focus outline off and shows nothing instead",
    useInstead: "focusRing, or leave the outline alone",
    find: tagRule({
      names: ["button", "a", "Link", "NavLink", "Button"],
      test: (tag) =>
        /\boutline-none\b/.test(tag) && !/\bfocusRing\b|\bring-|focus(?:-visible)?:(?:bg|border)-/.test(tag),
    }),
  },
];

export const RULE_IDS: readonly string[] = UI_KIT_RULES.map((rule) => rule.id);

// ---- inline allows ---------------------------------------------------------------

const ALLOW_MARKER = "ui-kit-allow:";

export interface AllowComment {
  line: number;
  rule: string;
  reason: string;
}

/** Every `ui-kit-allow: <rule> <reason>` comment (reason may be empty). */
export function parseAllowComments({ source }: { source: string }): AllowComment[] {
  const allows: AllowComment[] = [];
  for (const [index, text] of source.split("\n").entries()) {
    const at = text.indexOf(ALLOW_MARKER);
    if (at === -1) continue;
    const rest = text
      .slice(at + ALLOW_MARKER.length)
      .replace(/\*\/.*$/, "")
      .replace(/\}\s*$/, "")
      .trim();
    const space = rest.search(/\s/);
    const rule = space === -1 ? rest : rest.slice(0, space);
    if (rule === "") continue;
    allows.push({ line: index + 1, rule, reason: space === -1 ? "" : rest.slice(space).trim() });
  }
  return allows;
}

/** Problems with the allow comments themselves (no reason, unknown rule). */
export function allowProblems({ allows }: { allows: readonly AllowComment[] }): string[] {
  const problems: string[] = [];
  for (const allow of allows) {
    if (!RULE_IDS.includes(allow.rule)) {
      problems.push(`line ${allow.line}: ui-kit-allow names unknown rule "${allow.rule}"`);
    } else if (allow.reason.length < 3) {
      problems.push(
        `line ${allow.line}: ui-kit-allow: ${allow.rule} needs a reason ("// ui-kit-allow: ${allow.rule} <why this stays raw>")`,
      );
    }
  }
  return problems;
}

// ---- scanning --------------------------------------------------------------------

export type RuleCounts = Record<string, number>;

export interface ScanResult {
  /** Violations per rule, after inline allows. */
  counts: RuleCounts;
  /** Lines of the violations, per rule (for the report). */
  lines: Record<string, number[]>;
  /** Problems with `ui-kit-allow` comments. */
  allowProblems: string[];
}

/**
 * Scan one file's source. A hit is exempt when a valid `ui-kit-allow` comment
 * for its rule sits on the hit's line or the line above.
 */
export function scanSource({
  source,
  onlyRules,
}: {
  source: string;
  /** Scan only these rule ids (the non-JSX rules, for a plain `.ts` file). Default: all. */
  onlyRules?: readonly string[];
}): ScanResult {
  const stripped = stripComments({ source });
  const allows = parseAllowComments({ source });
  const counts: RuleCounts = {};
  const lines: Record<string, number[]> = {};
  for (const rule of UI_KIT_RULES) {
    if (onlyRules && !onlyRules.includes(rule.id)) continue;
    for (const index of rule.find({ source: stripped })) {
      const line = lineOf({ source: stripped, index });
      const allowed = allows.some(
        (allow) =>
          allow.rule === rule.id &&
          allow.reason.length >= 3 &&
          (allow.line === line || allow.line === line - 1),
      );
      if (allowed) continue;
      counts[rule.id] = (counts[rule.id] ?? 0) + 1;
      (lines[rule.id] ??= []).push(line);
    }
  }
  return { counts, lines, allowProblems: allowProblems({ allows }) };
}

// ---- baselines -------------------------------------------------------------------

/**
 * The rules that apply to plain `.ts` frontend files (no JSX): date and locale
 * formatting is decided in logic modules too, so a `format(date, ...)` there
 * ignores the display time zone just like one in a component.
 */
export const TS_FILE_RULES: readonly string[] = [
  "date-fns-relative",
  "date-fns-format",
  "hardcoded-locale",
  "raw-action-icon",
  "small-text",
  "search-words",
  "header-words",
];

/**
 * The rules that apply to `core/ui` itself. The kit may write a raw `<button>`
 * or `<table>`, that is its job; how a link looks, how text wraps and what a
 * stored value reads as hold there too.
 */
export const KIT_RULES: readonly string[] = [
  "unmarked-link",
  "raw-enum-text",
  "break-all",
  "disclosure-without-chevron",
  "raw-action-icon",
  "small-text",
  "raw-cancel",
  "save-words",
  "raw-link-class",
  "raw-alert-icon",
  "big-number",
  "search-words",
  "header-words",
  "hidden-focus",
];

/** rule -> file (relative to the package) -> allowed count. */
export type Baseline = Record<string, Record<string, number>>;

/** Actual counts of one package: rule -> file -> count. */
export type PackageCounts = Record<string, Record<string, number>>;

export interface RatchetFailure {
  kind: "raised" | "stale" | "unknown-rule";
  rule: string;
  file: string;
  baseline: number;
  actual: number;
}

/**
 * Compare actual counts with a package's baseline. A count above its baseline
 * (a new file's baseline is 0) is `raised`; a baseline above the actual count
 * is `stale`: lower it so the list can only shrink.
 */
export function compareToBaseline({
  baseline,
  actual,
}: {
  baseline: Baseline;
  actual: PackageCounts;
}): RatchetFailure[] {
  const failures: RatchetFailure[] = [];
  for (const rule of Object.keys(baseline)) {
    if (!RULE_IDS.includes(rule)) {
      failures.push({ kind: "unknown-rule", rule, file: "", baseline: 0, actual: 0 });
    }
  }
  const rules = new Set([...Object.keys(baseline), ...Object.keys(actual)]);
  for (const rule of rules) {
    if (!RULE_IDS.includes(rule)) continue;
    const allowed = baseline[rule] ?? {};
    const found = actual[rule] ?? {};
    for (const file of new Set([...Object.keys(allowed), ...Object.keys(found)])) {
      const base = allowed[file] ?? 0;
      const count = found[file] ?? 0;
      if (count > base) failures.push({ kind: "raised", rule, file, baseline: base, actual: count });
      else if (count < base) failures.push({ kind: "stale", rule, file, baseline: base, actual: count });
    }
  }
  return failures;
}

/** The baseline lowered to the actual counts (never raised, never extended). Empty entries dropped. */
export function lowerBaseline({
  baseline,
  actual,
}: {
  baseline: Baseline;
  actual: PackageCounts;
}): Baseline {
  const next: Baseline = {};
  for (const rule of Object.keys(baseline).toSorted()) {
    if (!RULE_IDS.includes(rule)) continue;
    const files: Record<string, number> = {};
    for (const file of Object.keys(baseline[rule] ?? {}).toSorted()) {
      const lowered = Math.min(baseline[rule]?.[file] ?? 0, actual[rule]?.[file] ?? 0);
      if (lowered > 0) files[file] = lowered;
    }
    if (Object.keys(files).length > 0) next[rule] = files;
  }
  return next;
}

/** A baseline equal to the actual counts (initial generation only). */
export function baselineFromCounts({ actual }: { actual: PackageCounts }): Baseline {
  const next: Baseline = {};
  for (const rule of Object.keys(actual).toSorted()) {
    const files: Record<string, number> = {};
    for (const file of Object.keys(actual[rule] ?? {}).toSorted()) {
      const count = actual[rule]?.[file] ?? 0;
      if (count > 0) files[file] = count;
    }
    if (Object.keys(files).length > 0) next[rule] = files;
  }
  return next;
}

/** Sum of a baseline (or counts) per rule. */
export function totalsPerRule({ counts }: { counts: PackageCounts }): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const [rule, files] of Object.entries(counts)) {
    totals[rule] = Object.values(files).reduce((sum, count) => sum + count, 0);
  }
  return totals;
}

/** Human-readable failure line. */
export function describeFailure({ failure }: { failure: RatchetFailure }): string {
  const rule = UI_KIT_RULES.find((entry) => entry.id === failure.rule);
  if (failure.kind === "unknown-rule") return `baseline names unknown rule "${failure.rule}"`;
  if (failure.kind === "raised") {
    return `${failure.file}: ${failure.rule} ${failure.actual} > baseline ${failure.baseline} (${rule?.summary}). Use ${rule?.useInstead}, or mark a genuinely raw spot with "// ui-kit-allow: ${failure.rule} <reason>".`;
  }
  return `${failure.file}: ${failure.rule} baseline ${failure.baseline} is above the real count ${failure.actual}. Lower it: bun run ui-kit:update`;
}
