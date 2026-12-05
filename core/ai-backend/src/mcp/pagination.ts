/**
 * Stateless cursor pagination for MCP list methods.
 *
 * The cursor is the base64url-encoded sort key of the last item returned, so a
 * request can be served by any pod and survives the list changing between
 * pages (a tool added or removed shifts nothing: the next page is "everything
 * after this key").
 */

/** Default page size for list responses. */
export const MCP_PAGE_SIZE = 100;

export class InvalidCursorError extends Error {
  constructor() {
    super("Invalid cursor");
    this.name = "InvalidCursorError";
  }
}

function encodeCursor({ key }: { key: string }): string {
  return Buffer.from(key, "utf8").toString("base64url");
}

function decodeCursor({ cursor }: { cursor: string }): string {
  const key = Buffer.from(cursor, "base64url").toString("utf8");
  if (key === "" || encodeCursor({ key }) !== cursor) {
    throw new InvalidCursorError();
  }
  return key;
}

/**
 * Sort `items` by `getKey`, drop everything up to and including the cursor's
 * key, and return one page plus the cursor for the next (absent on the last
 * page). Throws {@link InvalidCursorError} for a cursor this server did not
 * issue.
 */
export function paginate<T>({
  items,
  getKey,
  cursor,
  pageSize = MCP_PAGE_SIZE,
}: {
  items: readonly T[];
  getKey: (item: T) => string;
  cursor?: unknown;
  pageSize?: number;
}): { page: T[]; nextCursor?: string } {
  const sorted = items.toSorted((a, b) =>
    getKey(a).localeCompare(getKey(b), "en"),
  );
  let start = 0;
  if (cursor !== undefined) {
    if (typeof cursor !== "string") throw new InvalidCursorError();
    const after = decodeCursor({ cursor });
    start = sorted.findIndex(
      (item) => getKey(item).localeCompare(after, "en") > 0,
    );
    if (start === -1) start = sorted.length;
  }
  const page = sorted.slice(start, start + pageSize);
  const last = page.at(-1);
  const hasMore = start + pageSize < sorted.length;
  return {
    page,
    ...(hasMore && last ? { nextCursor: encodeCursor({ key: getKey(last) }) } : {}),
  };
}
