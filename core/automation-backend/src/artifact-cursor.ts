/**
 * Keyset cursor of the `listArtifacts` page: the last row's `created_at`
 * exactly as Postgres prints it (full microsecond precision, so no row is
 * skipped or repeated at a page boundary) and its id.
 */
export interface ArtifactPageCursor {
  createdAt: string;
  id: string;
}

const SEPARATOR = "|";
const PG_TIMESTAMP = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d{1,6})?$/;
const ID = /^[\w-]{1,200}$/;

/** Encode a cursor as an opaque URL-safe token. */
export function encodeArtifactCursor(cursor: ArtifactPageCursor): string {
  return Buffer.from(`${cursor.createdAt}${SEPARATOR}${cursor.id}`, "utf8").toString(
    "base64url",
  );
}

/**
 * Decode a cursor token. Returns undefined for anything malformed, so a
 * tampered token starts from the first page instead of reaching SQL.
 */
export function decodeArtifactCursor(token: string): ArtifactPageCursor | undefined {
  const decoded = Buffer.from(token, "base64url").toString("utf8");
  const index = decoded.lastIndexOf(SEPARATOR);
  if (index <= 0) return undefined;
  const createdAt = decoded.slice(0, index);
  const id = decoded.slice(index + 1);
  if (!PG_TIMESTAMP.test(createdAt) || !ID.test(id)) return undefined;
  return { createdAt, id };
}
