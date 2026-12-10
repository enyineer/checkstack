/**
 * Validates changeset frontmatter: one `"<package>": <bump>` entry per line,
 * each naming a workspace package. `changeset version` aborts the release on
 * the first entry that breaks this (e.g. two packages on one line), and
 * nothing else catches it before main.
 */
const BUMPS = new Set(["major", "minor", "patch"]);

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
    if (/\s/.test(name)) {
      issues.push({
        file,
        message: `one package per line (found "${name}")`,
      });
    } else if (!workspacePackages.has(name)) {
      issues.push({ file, message: `unknown package ${name}` });
    }
  }
  return issues;
}
