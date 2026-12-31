import type { SecretBackend } from "@checkstack/secrets-backend-api";
import type { SecretMetadata } from "@checkstack/secrets-common";

/** Page size the platform asks a backend for when it needs every secret. */
export const SECRET_LIST_PAGE_SIZE = 500;

/**
 * Every secret a backend holds, read page by page through its cursor. For the
 * callers that need the whole set (the admin list, the delete-protection
 * check); a backend with thousands of keys is never asked for them in one call.
 */
export async function listAllSecretMetadata({
  backend,
  signal,
}: {
  backend: Pick<SecretBackend, "list">;
  signal?: AbortSignal;
}): Promise<SecretMetadata[]> {
  const all: SecretMetadata[] = [];
  let cursor: string | undefined;
  do {
    const page = await backend.list({
      cursor,
      limit: SECRET_LIST_PAGE_SIZE,
      signal,
    });
    all.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor !== undefined);
  return all;
}
