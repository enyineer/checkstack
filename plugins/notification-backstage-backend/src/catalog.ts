import type {
  Logger,
  PersonalDirectoryEntry,
  PersonalDirectoryPage,
} from "@checkstack/backend-api";
import { z } from "zod";

/**
 * A Backstage user entity ref, `user:<namespace>/<name>`. Backstage compares
 * refs case-insensitively, so the stored form is lower-case.
 */
export const BackstageAddressSchema = z.object({
  entityRef: z
    .string()
    .max(512)
    .regex(/^user:[a-z0-9-]+\/[a-z0-9._-]+$/, "Expected user:<namespace>/<name>"),
});
export type BackstageAddress = z.infer<typeof BackstageAddressSchema>;

const ANNOTATIONS = "metadata.annotations.";

/** The catalog fields an admin can match on (path -> label). */
export const DIRECTORY_FIELDS: Record<string, string> = {
  "spec.profile.email": "Email (spec.profile.email)",
  "metadata.name": "Entity name (metadata.name)",
};
export const ANNOTATION_FIELD = {
  prefix: ANNOTATIONS,
  label: "Annotation",
  placeholder: "e.g. ldap.example.com/uid",
};

/**
 * Parse what a person types as their Backstage user: `user:default/jane`,
 * `default/jane` or just `jane` (default namespace). Anything else (a group,
 * a URL, spaces) is not a user ref.
 */
export function parseEntityRefInput({ input }: { input: string }): BackstageAddress | undefined {
  const match = /^(?:user:)?(?:([A-Za-z0-9-]+)\/)?([A-Za-z0-9._-]+)$/.exec(input.trim());
  if (!match) return undefined;
  const namespace = (match[1] ?? "default").toLowerCase();
  const name = match[2].toLowerCase();
  const parsed = BackstageAddressSchema.safeParse({ entityRef: `user:${namespace}/${name}` });
  return parsed.success ? parsed.data : undefined;
}

/** The ref a sign-in's `sub` claim names, when it is a user. */
export function addressFromSubject({ sub }: { sub: unknown }): BackstageAddress | undefined {
  if (typeof sub !== "string" || !sub.toLowerCase().startsWith("user:")) return undefined;
  return parseEntityRefInput({ input: sub });
}

const UserEntitySchema = z.object({
  kind: z.string().optional(),
  metadata: z
    .object({
      name: z.string(),
      namespace: z.string().optional(),
      annotations: z.record(z.string(), z.string()).optional(),
    })
    .passthrough(),
  spec: z
    .object({
      profile: z
        .object({ email: z.string().optional(), displayName: z.string().optional() })
        .passthrough()
        .optional(),
    })
    .passthrough()
    .optional(),
});
type UserEntity = z.infer<typeof UserEntitySchema>;

const QueryPageSchema = z.object({
  items: z.array(z.unknown()),
  pageInfo: z.object({ nextCursor: z.string().optional() }).optional(),
});

/** Read one field path from an entity; annotations take the rest as the key. */
export function readEntityField({
  entity,
  path,
}: {
  entity: UserEntity;
  path: string;
}): string | undefined {
  if (path.startsWith(ANNOTATIONS)) {
    return entity.metadata.annotations?.[path.slice(ANNOTATIONS.length)];
  }
  let current: unknown = entity;
  for (const part of path.split(".")) {
    if (current === null || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return typeof current === "string" ? current : undefined;
}

function toEntry({
  entity,
  fields,
}: {
  entity: UserEntity;
  fields: string[];
}): PersonalDirectoryEntry<BackstageAddress> | undefined {
  const namespace = entity.metadata.namespace ?? "default";
  const address = parseEntityRefInput({ input: `user:${namespace}/${entity.metadata.name}` });
  if (!address) return undefined;
  const values: Record<string, string> = {};
  for (const path of fields) {
    const value = readEntityField({ entity, path });
    if (value !== undefined) values[path] = value;
  }
  const displayName = entity.spec?.profile?.displayName;
  return { address, ...(displayName ? { displayName } : {}), values };
}

/** The catalog `fields=` projection for the requested match fields. */
function projection({ fields }: { fields: string[] }): string {
  const wanted = new Set(["kind", "metadata.name", "metadata.namespace", "spec.profile.displayName"]);
  for (const path of fields) {
    wanted.add(path.startsWith(ANNOTATIONS) ? "metadata.annotations" : path);
  }
  return [...wanted].join(",");
}

export interface CatalogClientArgs {
  baseUrl: string;
  token: string;
  fetchFn: typeof fetch;
  logger: Logger;
}

async function getJson({
  url,
  token,
  fetchFn,
}: {
  url: string;
  token: string;
  fetchFn: typeof fetch;
}): Promise<{ status: number; body: unknown }> {
  const response = await fetchFn(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
  });
  if (response.status === 404) {
    await response.body?.cancel();
    return { status: 404, body: undefined };
  }
  if (!response.ok) {
    const body = await response.text();
    const text = body.slice(0, 300);
    throw new Error(`Backstage catalog answered HTTP ${response.status}${text ? `: ${text}` : ""}`);
  }
  return { status: response.status, body: await response.json() };
}

const PAGE_SIZE = 500;

/** One page of catalog users (`GET /api/catalog/entities/by-query`). */
export async function listCatalogUsers({
  baseUrl,
  token,
  fetchFn,
  logger,
  cursor,
  fields,
}: CatalogClientArgs & {
  cursor?: string;
  fields: string[];
}): Promise<PersonalDirectoryPage<BackstageAddress>> {
  const url = new URL(`${baseUrl.replace(/\/$/, "")}/api/catalog/entities/by-query`);
  if (cursor) {
    url.searchParams.set("cursor", cursor);
  } else {
    url.searchParams.set("filter", "kind=user");
  }
  url.searchParams.set("fields", projection({ fields }));
  url.searchParams.set("limit", String(PAGE_SIZE));
  const { body } = await getJson({ url: url.toString(), token, fetchFn });
  const page = QueryPageSchema.parse(body);
  const entries: PersonalDirectoryEntry<BackstageAddress>[] = [];
  for (const item of page.items) {
    const parsed = UserEntitySchema.safeParse(item);
    if (!parsed.success) {
      logger.debug("[backstage] Skipped a catalog item that is not a readable user entity");
      continue;
    }
    if (parsed.data.kind && parsed.data.kind.toLowerCase() !== "user") continue;
    const entry = toEntry({ entity: parsed.data, fields });
    if (entry) entries.push(entry);
  }
  return {
    entries,
    ...(page.pageInfo?.nextCursor ? { nextCursor: page.pageInfo.nextCursor } : {}),
  };
}

/** One catalog user by ref (`GET /api/catalog/entities/by-name/user/<ns>/<name>`). */
export async function lookupCatalogUser({
  baseUrl,
  token,
  fetchFn,
  address,
  fields,
}: CatalogClientArgs & {
  address: BackstageAddress;
  fields: string[];
}): Promise<PersonalDirectoryEntry<BackstageAddress> | undefined> {
  const [namespace, name] = address.entityRef.slice("user:".length).split("/");
  const url = `${baseUrl.replace(/\/$/, "")}/api/catalog/entities/by-name/user/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}`;
  const { status, body } = await getJson({ url, token, fetchFn });
  if (status === 404) return undefined;
  const parsed = UserEntitySchema.safeParse(body);
  if (!parsed.success) return undefined;
  return toEntry({ entity: parsed.data, fields });
}
