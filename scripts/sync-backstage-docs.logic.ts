import { parse as parseYaml } from "yaml";
/**
 * Pure logic for `scripts/sync-backstage-docs.ts`.
 *
 * The Backstage plugin documentation lives in the public repository
 * `enyineer/checkstack-backstage` (folder `docs/`). The docs site pulls it at a
 * PINNED commit (`docs/backstage-docs.lock.json`) into a generated, gitignored
 * folder under `docs/src/content/docs/`. Everything here is side-effect free so
 * it can be unit tested; the CLI owns downloading, extraction and file writes.
 */
import { z } from "zod";

/** Generated destination, relative to `docs/src/content/docs/`. */
export const DESTINATION_SLUG = "developer-guide/integrations/backstage-plugin";

/** Lock file location, relative to the repository root. */
export const LOCK_FILE = "docs/backstage-docs.lock.json";

/** Env var that copies pages from a local folder instead of downloading. */
export const DOCS_DIR_ENV = "CHECKSTACK_BACKSTAGE_DOCS_DIR";

/** Sub-sites the docs deploy assembles next to the pages (never a docs page). */
const DEPLOYED_SUBSITES: ReadonlySet<string> = new Set(["storybook"]);

const SHA_PATTERN = /^[0-9a-f]{40}$/;

/** `docs/backstage-docs.lock.json`. `ref` MUST be a full commit sha. */
export const BackstageDocsLockSchema = z
  .object({
    repository: z.string().regex(/^[\w.-]+\/[\w.-]+$/, "must look like owner/name"),
    ref: z
      .string()
      .regex(SHA_PATTERN, "must be a full 40-character lowercase hex commit sha (no branches or tags)"),
    release: z.string().min(1).nullable(),
  })
  .strict();

export type BackstageDocsLock = z.infer<typeof BackstageDocsLockSchema>;

/** Parses and validates the lock file contents; throws a readable error. */
export function parseLock({ raw }: { raw: string }): BackstageDocsLock {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (error) {
    throw new Error(`${LOCK_FILE} is not valid JSON: ${String(error)}`);
  }
  const result = BackstageDocsLockSchema.safeParse(json);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
    throw new Error(`${LOCK_FILE} is invalid: ${issues}`);
  }
  return result.data;
}

/** The codeload tarball URL for the pinned commit. */
export function archiveUrl({ lock }: { lock: BackstageDocsLock }): string {
  return `https://codeload.github.com/${lock.repository}/tar.gz/${lock.ref}`;
}

/**
 * From the member names of a repository tarball (`<top>/docs/<file>.md`), the
 * ones to extract: flat `.md`/`.mdx` files directly inside `<top>/docs/`.
 * Anything with `..`, absolute paths, nesting or odd characters is dropped.
 */
export function selectDocsEntries({ entries }: { entries: readonly string[] }): string[] {
  const pattern = /^[^/]+\/docs\/[\w.-]+\.mdx?$/;
  return entries.filter(
    (entry) => pattern.test(entry) && !entry.split("/").includes(".."),
  );
}

/** The file name of an archive member (`top/docs/a.md` -> `a.md`). */
export function entryFileName({ entry }: { entry: string }): string {
  return entry.slice(entry.lastIndexOf("/") + 1);
}

/** Slug of a content file (`a/index.md` -> `a`), lowercased like Starlight. */
export function slugOfFile({ file }: { file: string }): string {
  const withoutExtension = file.replace(/\.mdx?$/, "");
  const slug =
    withoutExtension === "index" ? "" : withoutExtension.replace(/\/index$/, "");
  return slug.toLowerCase();
}

/** Slugs of the synced pages, given their flat file names. */
export function pageSlugs({ files }: { files: readonly string[] }): string[] {
  return files.map((file) =>
    slugOfFile({ file: `${DESTINATION_SLUG}/${file}` }),
  );
}

interface Frontmatter {
  fields: Map<string, string>;
  hasSidebarOrder: boolean;
  body: string;
  /** Set when the block is not valid YAML; the other fields are then empty. */
  yamlError?: string;
}

const FrontmatterDataSchema = z.record(z.string(), z.unknown());
const SidebarSchema = z.object({ order: z.number().int() });

/**
 * Reads the leading `---` block with a real YAML parser, the same way Astro
 * does, so frontmatter Astro would reject (e.g. an unquoted `key: a: b`) is
 * reported as invalid instead of slipping past a line-based reader.
 */
export function parseFrontmatter({ content }: { content: string }): Frontmatter | undefined {
  const normalized = content.replaceAll("\r\n", "\n");
  const match = /^---\n([\s\S]*?)\n---\n?/.exec(normalized);
  if (!match) return undefined;
  const body = normalized.slice(match[0].length);
  let data: unknown;
  try {
    data = parseYaml(match[1]);
  } catch (error) {
    return { fields: new Map(), hasSidebarOrder: false, body, yamlError: (error as Error).message.split("\n")[0] };
  }
  const parsed = FrontmatterDataSchema.safeParse(data ?? {});
  if (!parsed.success) {
    return { fields: new Map(), hasSidebarOrder: false, body, yamlError: "frontmatter is not a YAML mapping" };
  }
  const fields = new Map<string, string>();
  for (const [key, value] of Object.entries(parsed.data)) {
    if (typeof value === "string" || typeof value === "number") fields.set(key, String(value));
  }
  const sidebar = SidebarSchema.safeParse(parsed.data.sidebar);
  return { fields, hasSidebarOrder: sidebar.success, body };
}

/** Markdown / JSX link targets outside fenced code blocks and inline code. */
export function extractLinkTargets({ body }: { body: string }): string[] {
  const targets: string[] = [];
  let fenced = false;
  for (const line of body.split("\n")) {
    if (/^\s*(?:```|~~~)/.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    const text = line.replaceAll(/`[^`]*`/g, "");
    for (const match of text.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      targets.push(match[1]);
    }
    for (const match of text.matchAll(/\bhref=["']([^"']+)["']/g)) {
      targets.push(match[1]);
    }
  }
  return targets;
}

/** Opening fences that carry no language (` ``` ` alone), outside code. */
export function bareFenceLines({ body }: { body: string }): number[] {
  const lines: number[] = [];
  let fenced = false;
  const all = body.split("\n");
  for (const [index, line] of all.entries()) {
    const fence = /^\s*(```+|~~~+)\s*(\S*)/.exec(line);
    if (!fence) continue;
    if (fenced) {
      fenced = false;
      continue;
    }
    fenced = true;
    if (fence[2] === "") lines.push(index + 1);
  }
  return lines;
}

/** Why a link target is wrong, or undefined when it is fine. */
export function linkProblem({
  target,
  knownSlugs,
  publicFileExists,
}: {
  target: string;
  knownSlugs: ReadonlySet<string>;
  publicFileExists: (relative: string) => boolean;
}): string | undefined {
  if (/^(?:[a-z][a-z0-9+.-]*:|#)/i.test(target)) return undefined;
  if (!target.startsWith("/")) {
    return "relative link; use a /checkstack/<section>/<slug>/ link";
  }
  if (target !== "/checkstack" && !target.startsWith("/checkstack/")) {
    return "root link outside the /checkstack/ base";
  }
  const rest = target.slice("/checkstack/".length).split(/[?#]/)[0];
  let slug = rest.toLowerCase();
  while (slug.endsWith("/")) slug = slug.slice(0, -1);
  if (knownSlugs.has(slug)) return undefined;
  if (DEPLOYED_SUBSITES.has(slug.split("/")[0])) return undefined;
  if (rest !== "" && publicFileExists(rest)) return undefined;
  return `no docs page "${slug}"`;
}

/** Every problem with one synced page; empty when the page is fine. */
export function validatePage({
  file,
  content,
  knownSlugs,
  publicFileExists,
}: {
  file: string;
  content: string;
  knownSlugs: ReadonlySet<string>;
  publicFileExists: (relative: string) => boolean;
}): string[] {
  const problems: string[] = [];
  const add = (message: string) => problems.push(`${file}: ${message}`);

  const frontmatter = parseFrontmatter({ content });
  if (frontmatter === undefined) {
    add("missing frontmatter block");
  } else if (frontmatter.yamlError === undefined) {
    const title = frontmatter.fields.get("title");
    if (!title) add("frontmatter is missing `title`");
    const description = frontmatter.fields.get("description");
    if (!description) {
      add("frontmatter is missing `description`");
    } else if (description.length >= 160) {
      add(`frontmatter \`description\` is ${description.length} characters (limit: under 160)`);
    }
    if (!frontmatter.hasSidebarOrder) add("frontmatter is missing `sidebar.order`");
  } else {
    add(`frontmatter is not valid YAML: ${frontmatter.yamlError}`);
  }

  const body = frontmatter?.body ?? content;
  if (/[–—]/.test(content)) {
    add("contains an em-dash or en-dash (U+2014 / U+2013); use a hyphen or rewrite");
  }
  for (const line of bareFenceLines({ body })) {
    add(`bare \`\`\` code fence without a language (body line ${line})`);
  }
  for (const target of extractLinkTargets({ body })) {
    if (/^(?:[a-z][a-z0-9+.-]*:|#)/i.test(target)) continue;
    if (!target.startsWith("/")) {
      add(`relative link "${target}"; use a /checkstack/<section>/<slug>/ link`);
      continue;
    }
    const problem = linkProblem({ target, knownSlugs, publicFileExists });
    if (problem) add(`link "${target}": ${problem}`);
  }
  return problems;
}

/** Validates every synced page and the presence of `index.md`. */
export function validatePages({
  pages,
  existingSlugs,
  publicFileExists,
}: {
  pages: ReadonlyMap<string, string>;
  /** Slugs of the hand-authored docs (the generated folder excluded). */
  existingSlugs: ReadonlySet<string>;
  publicFileExists: (relative: string) => boolean;
}): string[] {
  const problems: string[] = [];
  if (!pages.has("index.md") && !pages.has("index.mdx")) {
    problems.push("index.md: the landing page is missing from the plugin docs folder");
  }
  const knownSlugs = new Set([
    ...existingSlugs,
    ...pageSlugs({ files: [...pages.keys()] }),
  ]);
  for (const [file, content] of [...pages.entries()].toSorted(([a], [b]) =>
    a.localeCompare(b),
  )) {
    problems.push(
      ...validatePage({ file, content, knownSlugs, publicFileExists }),
    );
  }
  return problems;
}
