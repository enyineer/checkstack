import {
  assertMigrationChainFromV1,
  extractErrorMessage,
  type MigrationChain,
} from "@checkstack/common";

/**
 * Stored query documents (`panel.queries[].query`) and visualization options
 * (`panel.options`) are persisted dashboard JSON owned by a plugin. They carry
 * their schema version INSIDE the document under this reserved key, so every
 * reader (the browser, the wall-screen reader, AI draft validation) sees the
 * version with the document and nothing else has to be threaded alongside it.
 *
 * A document without the key was written before versioning: it is version 1.
 * Every WRITE stamps the spec's current version, so a document is only ever
 * migrated from the version it was written at.
 */
export const DOCUMENT_VERSION_KEY = "$v";

/** A plain stored document. */
export type StoredDocument = Record<string, unknown>;

/** What a spec declares to evolve its stored documents. */
export interface DocumentVersioning {
  /** The current schema version of the document (default 1). */
  version: number;
  /** The typed v1 -> `version` chain; required when `version > 1`. */
  migrations?: MigrationChain<unknown>;
}

/** The version a stored document was written at (1 when unstamped). */
export function documentVersionOf({
  document,
}: {
  document: StoredDocument;
}): number {
  const stamped = document[DOCUMENT_VERSION_KEY];
  return typeof stamped === "number" &&
    Number.isInteger(stamped) &&
    stamped >= 1
    ? stamped
    : 1;
}

/** `document` stamped with `version` (replaces an older stamp). */
export function stampDocumentVersion({
  document,
  version,
}: {
  document: StoredDocument;
  version: number;
}): StoredDocument {
  return { ...document, [DOCUMENT_VERSION_KEY]: version };
}

/** `document` without the version key (what the spec's schema parses). */
export function stripDocumentVersion({
  document,
}: {
  document: StoredDocument;
}): StoredDocument {
  const { [DOCUMENT_VERSION_KEY]: _version, ...rest } = document;
  return rest;
}

/** Throws unless `versioning` declares a complete v1 -> version chain. */
export function assertDocumentVersioning({
  versioning,
  what,
}: {
  versioning: DocumentVersioning;
  what: string;
}): void {
  if (!Number.isInteger(versioning.version) || versioning.version < 1) {
    throw new Error(`${what}: version must be an integer >= 1`);
  }
  try {
    assertMigrationChainFromV1({
      version: versioning.version,
      migrations: versioning.migrations?.steps ?? [],
    });
  } catch (error) {
    throw new Error(`${what}: ${extractErrorMessage(error)}`);
  }
}

/**
 * Bring a stored document to the spec's current version, SYNCHRONOUSLY (the
 * browser reads panels during render). Returns the document without its
 * version key, ready for the spec's schema. A document newer than the spec
 * (a rollback) is returned as is; the schema decides what it keeps.
 */
export function migrateStoredDocument({
  document,
  versioning,
}: {
  document: StoredDocument;
  versioning: DocumentVersioning;
}): StoredDocument {
  const from = documentVersionOf({ document });
  let current: unknown = stripDocumentVersion({ document });
  if (from >= versioning.version) return current as StoredDocument;
  const steps = (versioning.migrations?.steps ?? [])
    .filter((step) => step.fromVersion >= from)
    .toSorted((a, b) => a.fromVersion - b.fromVersion);
  for (const step of steps) {
    const next = step.migrate(current);
    if (next instanceof Promise) {
      throw new TypeError(
        `Dashboard document migration ${step.fromVersion} -> ${step.toVersion} must be synchronous`,
      );
    }
    current = next;
  }
  return current as StoredDocument;
}
