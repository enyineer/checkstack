/**
 * Validates changesets:
 *
 * - Frontmatter: one `"<package>": <bump>` entry per line, each naming a
 *   workspace package. `changeset version` aborts the release on the first
 *   entry that breaks this (e.g. two packages on one line), and nothing else
 *   catches it before main.
 * - Breaking changes (see `.claude/rules/changesets.md`): a break is a `major`
 *   bump of the package it breaks, never "minor plus a BREAKING note". A
 *   changeset with a `BREAKING CHANGES:` heading bumps at least one package
 *   `major`, and a changeset with a `major` bump lists its breaks under a
 *   `BREAKING CHANGES:` heading with at least one bullet. The heading is
 *   spelled exactly `BREAKING CHANGES:` on its own line.
 * - `@checkstack/sdk` is generated and released by the release tooling; a
 *   changeset never names it.
 * - While the 1.0 release is pending, some changeset should bump every public package
 *   that is still on 0.x `major` (`findPackagesLeftBelowOne`).
 */
const BUMPS = new Set(["major", "minor", "patch"]);

export const BREAKING_HEADING = "BREAKING CHANGES:";

/** A line that tries to be the breaking-changes heading in another spelling. */
const BREAKING_HEADING_VARIANT = /^(#+\s*)?[*_]*BREAKING[ _-]?CHANGES?\b/;

/** `@checkstack/sdk`, but not a longer package name such as `@checkstack/sdk-x`. */
const SDK_PACKAGE = /@checkstack\/sdk(?![\w-])/;

const isBullet = (line: string) => /^\s*[-*] \S/.test(line);

/** `"<name>": <bump>` -> { name, bump }, parsed without a regex. */
function parseEntry(line: string): { name: string; bump: string } | undefined {
  const colon = line.lastIndexOf(":");
  if (colon === -1) return undefined;
  const bump = line.slice(colon + 1).trim();
  let name = line.slice(0, colon).trim();
  const quote = name[0];
  if (quote === '"' || quote === "'") {
    if (name.length < 2 || name.at(-1) !== quote) return undefined;
    name = name.slice(1, -1).trim();
  }
  if (name === "" || !BUMPS.has(bump)) return undefined;
  return { name, bump };
}

export interface WorkspacePackage {
  name: string;
  version: string;
  private: boolean;
}

const RELEASE_PACKAGE = "@checkstack/release";

/** The SDK takes its version from `@checkstack/release`, not from a changeset. */
const STAMPED_PACKAGE = "@checkstack/sdk";

const isBelowOne = ({ version }: { version: string }) =>
  version.startsWith("0.");

/**
 * Checkstack 1.0 promises semantic versioning for every public package, so none
 * may stay on 0.x: while the 1.0 release is pending, each one needs a `major`
 * bump in some changeset. Asks for nothing once `changeset version` has consumed
 * the changesets and `@checkstack/release` is at 1.0.
 */
export function findPackagesLeftBelowOne({
  packages,
  changesets,
}: {
  packages: readonly WorkspacePackage[];
  /** The text of every pending changeset. */
  changesets: readonly string[];
}): string[] {
  const majors = new Set(
    changesets.flatMap((content) =>
      frontmatterLines({ content })
        .map((line) => parseEntry(line))
        .filter((entry) => entry?.bump === "major")
        .map((entry) => entry?.name),
    ),
  );
  const release = packages.find((pkg) => pkg.name === RELEASE_PACKAGE);
  if (!release || !isBelowOne(release) || !majors.has(RELEASE_PACKAGE)) {
    return [];
  }
  return packages
    .filter((pkg) => !pkg.private && pkg.name !== STAMPED_PACKAGE)
    .filter((pkg) => isBelowOne(pkg) && !majors.has(pkg.name))
    .map((pkg) => pkg.name)
    .toSorted();
}

function frontmatterLines({ content }: { content: string }): string[] {
  const lines = content.split("\n");
  const end = lines.findIndex(
    (line, index) => index > 0 && line.trim() === "---",
  );
  return end === -1 ? [] : lines.slice(1, end);
}

export interface ChangesetIssue {
  file: string;
  message: string;
}

export function findChangesetIssues({
  file,
  content,
  workspacePackages,
}: {
  file: string;
  content: string;
  workspacePackages: ReadonlySet<string>;
}): ChangesetIssue[] {
  const lines = content.split("\n");
  if (lines[0]?.trim() !== "---") {
    return [{ file, message: "missing the opening `---` of the frontmatter" }];
  }
  const end = lines.findIndex(
    (line, index) => index > 0 && line.trim() === "---",
  );
  if (end === -1) {
    return [{ file, message: "missing the closing `---` of the frontmatter" }];
  }
  const issues: ChangesetIssue[] = [];
  const bumps: string[] = [];
  for (const line of lines.slice(1, end)) {
    if (line.trim() === "") continue;
    const entry = parseEntry(line);
    if (!entry) {
      issues.push({
        file,
        message: `not a "<package>": <bump> entry: ${line}`,
      });
      continue;
    }
    const { name } = entry;
    bumps.push(entry.bump);
    if (/\s/.test(name)) {
      issues.push({
        file,
        message: `one package per line (found "${name}")`,
      });
    } else if (!workspacePackages.has(name)) {
      issues.push({ file, message: `unknown package ${name}` });
    }
  }
  issues.push(
    ...findBreakingChangeIssues({ file, body: lines.slice(end + 1), bumps }),
  );
  if (SDK_PACKAGE.test(content)) {
    issues.push({
      file,
      message:
        "names @checkstack/sdk; the SDK is generated and released by the release tooling, never by a changeset",
    });
  }
  return issues;
}

function findBreakingChangeIssues({
  file,
  body,
  bumps,
}: {
  file: string;
  body: string[];
  bumps: string[];
}): ChangesetIssue[] {
  const issues: ChangesetIssue[] = [];
  const headings: number[] = [];
  for (const [index, line] of body.entries()) {
    const trimmed = line.trim();
    if (trimmed === BREAKING_HEADING) {
      headings.push(index);
    } else if (BREAKING_HEADING_VARIANT.test(trimmed)) {
      issues.push({
        file,
        message: `spell the breaking-changes heading exactly \`${BREAKING_HEADING}\` on its own line (found: ${trimmed})`,
      });
    }
  }
  const hasMajor = bumps.includes("major");
  if (headings.length > 0 && !hasMajor) {
    issues.push({
      file,
      message: `lists ${BREAKING_HEADING} but bumps no package major; a breaking change is a major bump of the package it breaks (drop the heading if nothing breaks)`,
    });
  }
  if (hasMajor) {
    const listed = headings.some((index) => {
      const next = body.slice(index + 1).find((line) => line.trim() !== "");
      return next !== undefined && isBullet(next);
    });
    if (!listed) {
      issues.push({
        file,
        message: `bumps a package major but has no ${BREAKING_HEADING} heading followed by a bullet list of the breaks (one bullet per break, naming what to do instead)`,
      });
    }
  }
  return issues;
}
