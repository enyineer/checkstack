import { TableScroller } from "./TableScroller";
import { useContext, useEffect, useState, type ComponentProps } from "react";
import { createRegisteredContext } from "../utils/registered-context";
import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import type { Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import { cn, linkClass } from "../utils";
import { MENTION_SCHEME, parseMentionHref } from "@checkstack/common/host";

/**
 * Allow a SAFE subset of raw HTML in rendered markdown so model output that uses
 * native disclosure widgets (`<details>` / `<summary>` for a foldable diff) and
 * other plain formatting renders as intended instead of leaking the literal
 * tags as text. `rehype-raw` parses the embedded HTML; `rehype-sanitize` then
 * strips anything unsafe (scripts, event handlers, `javascript:` URLs, ...) - its
 * default schema already allow-lists `details`/`summary` plus the usual markdown
 * elements, so the XSS surface stays closed even though chat content is
 * model-generated. Order matters: raw MUST run before sanitize.
 */
/**
 * The sanitizer's URL-protocol allow-list, plus the mention scheme.
 *
 * A sanitizer drops any `href` whose protocol is not allow-listed, and
 * `checkstack:` is obviously not in the default list. Without this the mention
 * href never survives to reach {@link makeAnchorRenderer}, which then sees an
 * ordinary link with no href and emits a bare `<a>`: the label still renders,
 * so the page LOOKS right while every cross-entity reference is silently
 * inert. That failure mode is invisible - no error, no missing text, just no
 * link - which is why `Markdown.mentions.test.tsx` pins it.
 *
 * Allowing this scheme adds no XSS surface. It is inert in a browser (it
 * navigates nowhere and executes nothing), it is never emitted as a live href -
 * the anchor renderer either replaces it with a resolved in-app URL or renders
 * plain text - and the executable protocols the default schema refuses
 * (`javascript:`, `data:`) stay refused.
 */
const mentionSafeSchema = {
  ...defaultSchema,
  protocols: {
    ...defaultSchema.protocols,
    href: [
      ...(defaultSchema.protocols?.href ?? []),
      // Protocol names are listed WITHOUT the trailing colon.
      MENTION_SCHEME.replace(":", ""),
    ],
  },
};

type RehypePlugins = ComponentProps<typeof ReactMarkdown>["rehypePlugins"];

/** Sanitize-only pipeline: markdown without embedded HTML needs nothing else. */
const sanitizeOnlyPlugins: RehypePlugins = [[rehypeSanitize, mentionSafeSchema]];

/**
 * `rehype-raw` drags in parse5 (~195 KB) and is only needed when the source
 * actually embeds HTML, so it is loaded on first use instead of sitting on the
 * boot path of every page that can render markdown. Once loaded it is cached
 * module-wide, so later renders are synchronous.
 *
 * @perCopy a lazily loaded module.
 */
let rawPipeline: RehypePlugins | undefined;
/** @perCopy a lazily loaded module. */
let rawPipelineLoading: Promise<void> | undefined;

function loadRawPipeline(): Promise<void> {
  rawPipelineLoading ??= import("rehype-raw").then((module) => {
    // Order matters: raw MUST run before sanitize.
    rawPipeline = [module.default, [rehypeSanitize, mentionSafeSchema]];
  });
  return rawPipelineLoading;
}

/**
 * Start loading the raw-HTML plugin now. Pages that commonly render markdown
 * with embedded HTML (incident and maintenance updates, status-page events)
 * call it when their code loads, so the plugin is usually cached before the
 * first update is drawn. Safe to call repeatedly and on the server.
 */
export function preloadMarkdownHtml(): void {
  void loadRawPipeline();
}

/** Whether the markdown could contain an HTML tag, comment or declaration. */
export function mayContainHtml(source: string): boolean {
  return /<[A-Za-z/!]/.test(source);
}

/**
 * The rehype plugins for `source`, and whether raw HTML must be left out for
 * now. Plain markdown renders immediately with the sanitize-only pipeline. A
 * source with embedded HTML renders WITHOUT its raw HTML nodes (`skipHtml`:
 * never the tags as literal text, never executed) until `rehype-raw` has
 * loaded, then re-renders with the HTML parsed.
 */
function useRehypePlugins(source: string): {
  rehypePlugins: RehypePlugins;
  skipHtml: boolean;
} {
  const needsRaw = mayContainHtml(source);
  const [, setLoaded] = useState(rawPipeline !== undefined);
  useEffect(() => {
    if (needsRaw && !rawPipeline) {
      void loadRawPipeline().then(() => setLoaded(true));
    }
  }, [needsRaw]);
  const ready = needsRaw && rawPipeline !== undefined;
  return {
    rehypePlugins: ready ? rawPipeline : sanitizeOnlyPlugins,
    skipHtml: needsRaw && !ready,
  };
}

/**
 * Keep the mention scheme intact through react-markdown's OWN url filter.
 *
 * `react-markdown` blanks any href outside its safe-protocol list BEFORE the
 * rehype plugins run, so extending the sanitizer alone is not enough - the href
 * arrives as `""` and the anchor renderer never sees a mention. That is why
 * cross-entity references rendered as plain text everywhere despite the
 * sanitizer being configured for them.
 *
 * Everything that is NOT a mention still goes through
 * {@link defaultUrlTransform}, so `javascript:` and friends stay blocked. The
 * mention href itself is never emitted to the DOM: the anchor renderer either
 * swaps in a resolved in-app URL or drops the link entirely.
 */
const urlTransform = (url: string): string =>
  url.startsWith(MENTION_SCHEME) ? url : defaultUrlTransform(url);

/** Whether the content being rendered is already inside a link. */
const InsideLinkContext = createRegisteredContext("ui.MarkdownInsideLinkContext", false);

/**
 * Images without alt text are decorative: expose an empty alt so assistive
 * tech skips them instead of reading the file name.
 */
const LoadedImage: NonNullable<Components["img"]> = ({ alt, src, title }) => (
  <img alt={alt ?? ""} {...(src ? { src } : {})} {...(title ? { title } : {})} />
);

/** An image that is only fetched when the reader opens it. */
const LinkedImage: NonNullable<Components["img"]> = ({ alt, src }) => {
  const insideLink = useContext(InsideLinkContext);
  const label = alt ? `Image: ${alt}` : "Image";
  // A link cannot hold another link: the outer one stays.
  if (insideLink || !src) return <span>{label}</span>;
  return (
    <a href={src} title={src} className={linkClass} target="_blank" rel="noopener noreferrer">
      {label}
    </a>
  );
};

/**
 * The anchor renderer, shared by both components.
 *
 * An ordinary href renders as a normal external link. A MENTION href is handed
 * to `resolveMention`; if that returns nothing, the label is rendered as plain
 * text rather than as a link to an unresolvable target.
 */
function makeAnchorRenderer({
  resolveMention,
}: {
  resolveMention?: MentionResolver;
}): NonNullable<Components["a"]> {
  return function MarkdownAnchor({ href, children }) {
    const mention = parseMentionHref({ href });

    if (mention) {
      const resolved = resolveMention?.(mention);
      if (!resolved) {
        // Deliberately NOT a link: see MentionResolver's contract.
        return <span className="font-medium text-foreground">{children}</span>;
      }
      return (
        <a href={resolved} className={linkClass}>
          {children}
        </a>
      );
    }

    return (
      <a
        href={href}
        className={linkClass}
        target="_blank"
        rel="noopener noreferrer"
      >
        <InsideLinkContext.Provider value>{children}</InsideLinkContext.Provider>
      </a>
    );
  };
}

/** Shared `<details>`/`<summary>` renderers: a styled, click-to-expand fold. */
const disclosureComponents: Pick<Components, "details" | "summary"> = {
  details: ({ children }) => (
    <details className="my-2 rounded-md border border-border bg-muted/40 px-3 py-2 [&[open]>summary]:mb-2">
      {children}
    </details>
  ),
  summary: ({ children }) => (
    <summary className="cursor-pointer select-none font-medium text-foreground marker:text-muted-foreground">
      {children}
    </summary>
  ),
};

/**
 * Resolves a cross-entity mention (`checkstack:<type>/<id>`) to a URL for THIS
 * render context - an app route in the admin UI, that page's own URL on a
 * status page, an absolute URL in an email.
 *
 * Returning `undefined` means "not linkable here", and the label renders as
 * plain text. That is a confidentiality requirement: an internal-only incident
 * referenced from a public status update must not become a link that confirms
 * the incident exists.
 */
export type MentionResolver = (ref: {
  type: string;
  id: string;
}) => string | undefined;

export interface MarkdownProps {
  /** The markdown content to render */
  children: string;
  /** Additional CSS classes for the container */
  className?: string;
  /** Size variant affecting text size */
  size?: "sm" | "md" | "lg";
  /**
   * Resolves mention links for this context. Without it, mentions render as
   * plain text - the safe default, since a renderer that cannot resolve a
   * reference has no way to know whether the viewer may see it.
   */
  resolveMention?: MentionResolver;
  /**
   * `"load"` (default) shows images. `"link"` never requests one: it shows a
   * link the reader may open. Use it for text nobody in the team wrote, such as
   * a model's answer: loading an image sends its address to another server.
   */
  images?: "load" | "link";
}

/**
 * Styled markdown renderer using Tailwind.
 *
 * Renders markdown content with consistent styling that matches
 * the application's design system.
 *
 * @example
 * ```tsx
 * <>
 *   <Markdown>**Bold** and *italic* text</Markdown>
 *   <Markdown size="sm">Small text with [links](url)</Markdown>
 * </>
 * ```
 */
export function Markdown({
  children,
  className,
  size = "md",
  resolveMention,
  images = "load",
}: MarkdownProps) {
  const { rehypePlugins, skipHtml } = useRehypePlugins(children);
  const sizeClasses = {
    sm: "text-sm",
    md: "text-base",
    lg: "text-lg",
  };

  const components: Components = {
    // Paragraphs - no extra margin for inline use
    p: ({ children }) => <span>{children}</span>,

    // Bold text
    strong: ({ children }) => (
      <strong className="font-semibold text-foreground">{children}</strong>
    ),

    // Italic text
    em: ({ children }) => <em className="italic">{children}</em>,

    img: images === "link" ? LinkedImage : LoadedImage,

    // Links (including cross-entity mentions)
    a: makeAnchorRenderer({
      ...(resolveMention ? { resolveMention } : {}),
    }),

    // Inline code
    code: ({ children }) => (
      <code className="px-1 py-0.5 rounded bg-muted font-mono text-[0.9em]">
        {children}
      </code>
    ),

    // Strikethrough
    del: ({ children }) => (
      <del className="line-through text-muted-foreground">{children}</del>
    ),

    // Collapsible disclosure (e.g. a model-emitted "view diff" fold)
    ...disclosureComponents,
  };

  return (
    <span className={cn(sizeClasses[size], className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={rehypePlugins}
        skipHtml={skipHtml}
        urlTransform={urlTransform}
        components={components}
      >
        {children}
      </ReactMarkdown>
    </span>
  );
}

export interface MarkdownBlockProps extends MarkdownProps {
  /** Whether to show as a prose block with proper spacing */
  prose?: boolean;
}

/**
 * Styled markdown block renderer for longer content.
 *
 * Unlike `Markdown`, this renders full blocks with proper paragraph
 * spacing, headers, lists, and other block-level elements.
 *
 * @example
 * ```tsx
 * <MarkdownBlock>
 *   # Heading
 *
 *   Paragraph with **bold** text.
 *
 *   - List item 1
 *   - List item 2
 * </MarkdownBlock>
 * ```
 */
export function MarkdownBlock({
  children,
  className,
  size = "md",
  prose = true,
  resolveMention,
  images = "load",
}: MarkdownBlockProps) {
  const { rehypePlugins, skipHtml } = useRehypePlugins(children);
  const sizeClasses = {
    sm: "text-sm",
    md: "text-base",
    lg: "text-lg",
  };

  const components: Components = {
    // Paragraphs with proper spacing
    p: ({ children }) => <p className="mb-4 last:mb-0">{children}</p>,

    // Headers
    // Markdown renders inside a page whose title is the page's one h1, so a
    // "# heading" in content is an h2 that looks like a top-level heading.
    h1: ({ children }) => (
      <h2 className="text-2xl font-bold mb-4 text-foreground">{children}</h2>
    ),
    h2: ({ children }) => (
      <h2 className="text-xl font-semibold mb-3 text-foreground">{children}</h2>
    ),
    h3: ({ children }) => (
      <h3 className="text-lg font-semibold mb-2 text-foreground">{children}</h3>
    ),

    // Bold text
    strong: ({ children }) => (
      <strong className="font-semibold text-foreground">{children}</strong>
    ),

    // Italic text
    em: ({ children }) => <em className="italic">{children}</em>,

    img: images === "link" ? LinkedImage : LoadedImage,

    // Links (including cross-entity mentions)
    a: makeAnchorRenderer({
      ...(resolveMention ? { resolveMention } : {}),
    }),

    // Lists
    ul: ({ children }) => (
      <ul className="list-disc list-inside mb-4 space-y-1">{children}</ul>
    ),
    ol: ({ children }) => (
      <ol className="list-decimal list-inside mb-4 space-y-1">{children}</ol>
    ),
    li: ({ children }) => <li>{children}</li>,

    // Blockquotes
    blockquote: ({ children }) => (
      <blockquote className="border-l border-border-strong pl-4 italic text-muted-foreground mb-4">
        {children}
      </blockquote>
    ),

    // Code blocks
    pre: ({ children }) => (
      <pre className="bg-muted p-4 rounded-lg overflow-x-auto mb-4 font-mono text-sm">
        {children}
      </pre>
    ),
    code: ({ children, className }) => {
      // Check if this is a code block (has language class)
      const isBlock = className?.includes("language-");
      if (isBlock) {
        return <code>{children}</code>;
      }
      return (
        <code className="px-1 py-0.5 rounded bg-muted font-mono text-[0.9em]">
          {children}
        </code>
      );
    },

    // Horizontal rule
    hr: () => <hr className="border-border my-6" />,

    // Strikethrough
    del: ({ children }) => (
      <del className="line-through text-muted-foreground">{children}</del>
    ),

    // GFM tables (enabled via remark-gfm). Styled to the design tokens; the
    // wrapper scrolls horizontally so a wide table never overflows its bubble.
    table: ({ children }) => (
      <div className="mb-4">
        <TableScroller>
          <table className="w-full border-collapse text-sm">{children}</table>
        </TableScroller>
      </div>
    ),
    thead: ({ children }) => <thead className="bg-muted">{children}</thead>,
    tbody: ({ children }) => <tbody>{children}</tbody>,
    tr: ({ children }) => <tr className="border-b border-border">{children}</tr>,
    th: ({ children }) => (
      <th className="border border-border px-2 py-1 text-left font-semibold text-foreground">
        {children}
      </th>
    ),
    td: ({ children }) => (
      <td className="border border-border px-2 py-1 align-top">{children}</td>
    ),

    // Collapsible disclosure (e.g. a model-emitted "view diff" fold)
    ...disclosureComponents,
  };

  return (
    <div
      className={cn(
        sizeClasses[size],
        // Long words, URLs and inline code wrap instead of pushing past the
        // card edge on a phone; fenced code blocks scroll inside their <pre>.
        "min-w-0 break-words [&_code]:[overflow-wrap:anywhere] [&_pre_code]:break-normal",
        prose && "prose prose-neutral dark:prose-invert max-w-none",
        className
      )}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={rehypePlugins}
        skipHtml={skipHtml}
        urlTransform={urlTransform}
        components={components}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
