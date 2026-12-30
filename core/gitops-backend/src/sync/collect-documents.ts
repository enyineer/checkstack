import type { DiscoveryResult } from "@checkstack/gitops-backend-api";
import { countLabel } from "@checkstack/common";
import {
  entityKeyOf,
  namespaceOf,
  qualifiedKindName,
  upgradeDeprecatedSpelling,
} from "@checkstack/gitops-common";
import { collectSecretNames } from "@checkstack/secrets-common";
import type * as schema from "../schema";
import { parseEntityDocuments, type ParseResult } from "./document-parser";
import type { CollectedEntity } from "./sort-entities";

type ProvenanceRow = typeof schema.provenance.$inferSelect;

/**
 * The most characters of a file that are parsed. Parsing YAML blocks the event
 * loop, and its time grows with the square of the number of keys in one map.
 */
const MAX_PARSED_LENGTH = 1024 * 1024;

/**
 * Whether a text writes, or tries to write, a Checkstack document. Each match
 * takes the rest of its line, so a very long line is read only once.
 */
const mentionsCheckstack = (content: string): boolean =>
  content
    .matchAll(/apiVersion["']?\s*:(.*)/gi)
    .some(([, value]) => value !== undefined && /checkstack/i.test(value));

/** The documents of a file, or one error for a file too large to parse. */
const parseFile = ({ content }: { content: string }): ParseResult =>
  content.length > MAX_PARSED_LENGTH
    ? {
        entities: [],
        errors: [
          {
            documentIndex: 0,
            message:
              "The file is over 1 MB, which is too large. Split it into smaller files.",
          },
        ],
      }
    : parseEntityDocuments({ content });

/** Something a sync could not read or did not apply, and where. */
export interface SyncIssue {
  repository: string;
  filePath?: string;
  message: string;
}

export interface CollectedDocuments {
  /** The documents to apply, at most one per identity (see `entityKeyOf`). */
  entities: CollectedEntity[];
  /** Every identity a readable document declares, applied or not. */
  seenEntityKeys: Set<string>;
  /** Repositories and files the scraper could not read. */
  unread: SyncIssue[];
  /** Files that declare Checkstack objects, with a document that is not valid. */
  broken: SyncIssue[];
  /**
   * Files that are not about Checkstack at all. A wide path pattern also finds
   * a Helm template or a compose file; those never hold back a sync.
   */
  foreign: SyncIssue[];
  /** Documents that are not applied because of another document. */
  conflicts: SyncIssue[];
}

const isAt = ({
  issue,
  repository,
  filePath,
}: {
  issue: SyncIssue;
  repository: string;
  filePath: string;
}): boolean =>
  issue.repository === repository &&
  (issue.filePath === undefined || issue.filePath === filePath);

/**
 * Parse the discovered files and decide which documents a sync applies.
 *
 * One provider can read many repositories, so two files may declare the same
 * object. Exactly one of them wins: the file the object already comes from, else
 * another file of the same repository (the file was moved), else the first one
 * found. The others are conflicts and change nothing. While the file it comes
 * from cannot be read, no other file takes the object over: it would keep it
 * after that file is readable again.
 */
export async function collectDocuments({
  discovery,
  loadProvenance,
  isCheckstackKind,
}: {
  discovery: DiscoveryResult;
  /** Whether Checkstack's namespace has a kind of this name. */
  isCheckstackKind: (kind: string) => boolean;
  /** This provider's rows. Only called when they are needed to decide. */
  loadProvenance: () => Promise<ProvenanceRow[]>;
}): Promise<CollectedDocuments> {
  const unread: SyncIssue[] = discovery.unread.map(
    ({ repository, filePath, reason }) => ({ repository, filePath, message: reason }),
  );
  const invalid: Array<{ issue: SyncIssue; mentions: boolean }> = [];
  const conflicts: SyncIssue[] = [];
  const candidates = new Map<string, CollectedEntity[]>();

  for (const file of discovery.files) {
    const { entities, errors } = parseFile({ content: file.content });
    if (errors.length > 0) {
      invalid.push({
        issue: {
          repository: file.repository,
          filePath: file.filePath,
          message: errors
            .map(({ documentIndex, message }) => `document ${documentIndex + 1}: ${message}`)
            .join("; "),
        },
        mentions: mentionsCheckstack(file.content),
      });
    }
    for (const { entity: authored, contentHash } of entities) {
      // The old spelling is read here, so everything after sees the current
      // form. The hash stays that of the text as written.
      const { entity, deprecations } = upgradeDeprecatedSpelling({
        entity: authored,
        isCheckstackKind,
      });
      const key = entityKeyOf({
        namespace: namespaceOf(entity.apiVersion),
        kind: entity.kind,
        name: entity.metadata.name,
      });
      const list = candidates.get(key) ?? [];
      list.push({
        entity,
        deprecations,
        contentHash,
        file,
        secretRefs: collectSecretNames({ value: entity.spec }),
      });
      candidates.set(key, list);
    }
  }

  const mustDecide =
    unread.length > 0 ||
    invalid.length > 0 || [...candidates.values()].some((list) => list.length > 1);
  const rows = new Map(
    (mustDecide ? await loadProvenance() : []).map((row) => [
      entityKeyOf({ namespace: row.namespace, kind: row.kind, name: row.entityName }),
      row,
    ]),
  );

  // A file an object came from stays a Checkstack file, whatever it says now.
  const isOurs = ({ issue, mentions }: (typeof invalid)[number]): boolean =>
    mentions ||
    [...rows.values()].some(({ repository, filePath }) =>
      isAt({ issue, repository, filePath }),
    );
  const broken = invalid.filter((file) => isOurs(file)).map(({ issue }) => issue);
  const foreign = invalid.filter((file) => !isOurs(file)).map(({ issue }) => issue);
  const incomplete = [...unread, ...broken];

  const entities: CollectedEntity[] = [];
  for (const [key, list] of candidates) {
    const row = rows.get(key);
    const winner =
      list.find(
        ({ file }) => file.repository === row?.repository && file.filePath === row.filePath,
      ) ??
      list.find(({ file }) => file.repository === row?.repository) ??
      list[0];
    if (!winner) continue;
    const { metadata } = winner.entity;
    const kind = qualifiedKindName({
      namespace: namespaceOf(winner.entity.apiVersion),
      kind: winner.entity.kind,
    });

    // The file the object comes from may still declare it, but could not be
    // read or understood this time.
    const hiddenOwner =
      row &&
      (row.repository !== winner.file.repository || row.filePath !== winner.file.filePath) &&
      incomplete.some((issue) =>
        isAt({ issue, repository: row.repository, filePath: row.filePath }),
      );
    if (!hiddenOwner) entities.push(winner);
    const owner = hiddenOwner ? row : winner.file;
    const advice = hiddenOwner
      ? "That file cannot be read completely at the moment, so the object is left as it is."
      : "Declare it in one file only, or rename it.";
    for (const candidate of list) {
      if (candidate === winner && !hiddenOwner) continue;
      const { file } = candidate;
      conflicts.push({
        repository: file.repository,
        filePath: file.filePath,
        message: `${kind} "${metadata.name}" already comes from ${owner.repository}/${owner.filePath}. ${advice}`,
      });
    }
  }

  return {
    entities,
    seenEntityKeys: new Set(candidates.keys()),
    unread,
    broken,
    foreign,
    conflicts,
  };
}

/** Whether a row's file is one of the broken ones. */
export const brokenFileOf = ({
  row,
  broken,
}: {
  row: Pick<ProvenanceRow, "repository" | "filePath">;
  broken: readonly SyncIssue[];
}): SyncIssue | undefined =>
  broken.find((issue) =>
    isAt({ issue, repository: row.repository, filePath: row.filePath }),
  );

const MAX_LISTED = 10;
const MAX_MESSAGE = 500;

const listIssues = (issues: readonly SyncIssue[]): string => {
  const lines = issues.slice(0, MAX_LISTED).map(({ repository, filePath, message }) => {
    const where = filePath === undefined ? repository : `${repository}/${filePath}`;
    return `${where}: ${message}`.replaceAll(/\s+/g, " ").slice(0, MAX_MESSAGE);
  });
  const rest = issues.length - lines.length;
  if (rest > 0) lines.push(`and ${rest} more`);
  return lines.join("; ");
};

/**
 * What a sync that ran, but not completely, tells about it: shown as the
 * provider's last sync error. Undefined when everything was read and applied.
 */
export function describeSyncProblems({
  unread,
  broken,
  conflicts,
  failed = [],
}: Pick<CollectedDocuments, "unread" | "broken" | "conflicts"> & {
  /** Objects that could not be applied or deleted. */
  failed?: readonly SyncIssue[];
}): string | undefined {
  const parts: string[] = [];
  if (unread.length > 0) parts.push(`Could not read everything. ${listIssues(unread)}.`);
  if (broken.length > 0) {
    parts.push(
      `${countLabel({ count: broken.length, singular: "file" })} could not be understood. ${listIssues(broken)}.`,
    );
  }
  if (parts.length > 0) {
    parts.push("Nothing is removed from Checkstack until every file can be read.");
  }
  if (conflicts.length > 0) {
    parts.push(`Declared more than once. ${listIssues(conflicts)}.`);
  }
  if (failed.length > 0) {
    parts.push(
      `${countLabel({ count: failed.length, singular: "entry", plural: "entries" })} could not be synced. ${listIssues(failed)}.`,
    );
  }
  return parts.length === 0 ? undefined : parts.join(" ");
}
