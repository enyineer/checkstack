import fs from "node:fs";
import path from "node:path";
import { extractErrorMessage } from "@checkstack/common";
import { z } from "zod";
import { readMigrationFiles, type MigrationFile } from "./migration-drift";

/**
 * Migrations of one package that must become visible at once.
 *
 * The runner commits each migration by itself, so other connections see the
 * state between two of them, and a start that stops there leaves it behind. When
 * a later migration corrects what an earlier one wrote, the package names both
 * ends in `drizzle/commit-together.json` and the runner commits them in one
 * transaction. It is a file of its own because a committed migration, its
 * journal and its snapshots never change.
 */
export const COMMIT_TOGETHER_FILE = "commit-together.json";

const declarationSchema = z.strictObject({
  ranges: z.array(
    z.strictObject({
      /** Tag of the first migration, e.g. `0007_pale_gargoyle`. */
      from: z.string(),
      /** Tag of the last migration, itself included. */
      to: z.string(),
      /** Why nobody may see the state in between. */
      reason: z.string().trim().min(1),
    }),
  ),
});

/** The journal times (`when`) of the migrations of one range. */
export type CommitTogetherRange = ReadonlySet<number>;

/** Check a declaration against the journal it is about. Pure. */
export function resolveCommitTogether({
  declaration,
  files,
}: {
  declaration: unknown;
  files: readonly Pick<MigrationFile, "tag" | "when">[];
}): CommitTogetherRange[] {
  const parsed = declarationSchema.safeParse(declaration);
  if (!parsed.success) {
    throw new Error(`${COMMIT_TOGETHER_FILE}: ${z.prettifyError(parsed.error)}`);
  }
  const indexOf = (tag: string): number => {
    const index = files.findIndex((file) => file.tag === tag);
    if (index === -1) {
      throw new Error(
        `${COMMIT_TOGETHER_FILE}: there is no migration "${tag}" in the journal.`,
      );
    }
    return index;
  };
  const taken = new Set<number>();
  return parsed.data.ranges.map(({ from, to }) => {
    const first = indexOf(from);
    const last = indexOf(to);
    if (first >= last) {
      throw new Error(
        `${COMMIT_TOGETHER_FILE}: "${from}" must come before "${to}" in the journal.`,
      );
    }
    const members = files.slice(first, last + 1);
    for (const { tag, when } of members) {
      if (taken.has(when)) {
        throw new Error(
          `${COMMIT_TOGETHER_FILE}: "${tag}" is in more than one range.`,
        );
      }
      taken.add(when);
    }
    return new Set(members.map(({ when }) => when));
  });
}

/** The ranges a migrations folder declares. Throws when the file is wrong. */
export function readCommitTogether({
  migrationsFolder,
}: {
  migrationsFolder: string;
}): CommitTogetherRange[] {
  const file = path.join(migrationsFolder, COMMIT_TOGETHER_FILE);
  if (!fs.existsSync(file)) return [];
  let declaration: unknown;
  try {
    declaration = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`${COMMIT_TOGETHER_FILE}: ${extractErrorMessage(error)}`, {
      cause: error,
    });
  }
  return resolveCommitTogether({
    declaration,
    files: readMigrationFiles({ migrationsFolder }),
  });
}

/**
 * Split pending migrations, in order, into what is committed at once: the
 * pending part of a range together, everything else by itself. Pure.
 */
export function groupByCommit<T extends { folderMillis: number }>({
  pending,
  ranges,
}: {
  pending: readonly T[];
  ranges: readonly CommitTogetherRange[];
}): T[][] {
  const groups: T[][] = [];
  let previous: CommitTogetherRange | undefined;
  for (const migration of pending) {
    const range = ranges.find((entry) => entry.has(migration.folderMillis));
    if (range && range === previous) groups.at(-1)?.push(migration);
    else groups.push([migration]);
    previous = range;
  }
  return groups;
}
