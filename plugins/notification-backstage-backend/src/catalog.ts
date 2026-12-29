import { readErrorText, type PersonalDirectoryEntry, type PersonalDirectoryPage } from "@checkstack/notification-backend-api";
import type { Logger } from "@checkstack/common";
import { defineForm, field } from "@checkstack/common";
import { z } from "zod";

/**
 * A Backstage user entity ref, `user:<namespace>/<name>`. Backstage compares
 * refs case-insensitively, so the stored form is lower-case.
 */
export const BackstageAddressSchema = defineForm(
  z.object({
    entityRef: field.ui(
      z
        .string()
        .max(512)
        .regex(/^user:[a-z0-9-]+\/[a-z0-9._-]+$/, "Expected user:<namespace>/<name>"),
      {
        label: "Backstage user",
        description: "Your name in the Backstage catalog, for example user:default/ada",
        placeholder: "user:default/jane.doe",
        section: "user",
      },
    ),
  }),
  {
    sections: [
      { id: "user", title: "Your Backstage user", description: "The Backstage user that receives your notifications." },
    ],
  },
).schema;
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

/** Longest one request to Backstage may take, its answer included. */
export const BACKSTAGE_TIMEOUT_MS = 15_000;

/** A catalog page holds up to 500 entities with all their annotations. */
export const CATALOG_MAX_RESPONSE_BYTES = 32 * 1024 * 1024;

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
    signal: AbortSignal.timeout(BACKSTAGE_TIMEOUT_MS),
  });
  if (response.status === 404) {
    await response.body?.cancel();
    return { status: 404, body: undefined };
  }
  if (!response.ok) {
    const text = await readErrorText({ response, maxBytes: 300 });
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

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Team destinations: a Backstage group
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * A team channel's address: a Backstage group entity ref,
 * `group:<namespace>/<name>`. Backstage delivers a notification sent to a group
 * to every member's inbox. Stored lower-case like user refs.
 */
export const BackstageTeamAddressSchema = defineForm(
  z.object({
    entityRef: field.ui(
      z
        .string()
        .max(512)
        .regex(/^group:[a-z0-9-]+\/[a-z0-9._-]+$/, "Expected group:<namespace>/<name>"),
      {
        label: "Backstage group",
        description: "The team in the Backstage catalog, for example group:default/payments",
        placeholder: "group:default/payments",
        section: "group",
      },
    ),
  }),
  {
    sections: [
      { id: "group", title: "Backstage group", description: "Backstage delivers to every member of this group." },
    ],
  },
).schema;
export type BackstageTeamAddress = z.infer<typeof BackstageTeamAddressSchema>;

/**
 * Parse a group ref: `group:default/payments`, `default/payments` or just
 * `payments` (default namespace). Returns undefined for anything else.
 */
export function parseGroupRefInput({
  input,
}: {
  input: string;
}): BackstageTeamAddress | undefined {
  const match = /^(?:group:)?(?:([A-Za-z0-9-]+)\/)?([A-Za-z0-9._-]+)$/.exec(input.trim());
  if (!match) return undefined;
  const namespace = (match[1] ?? "default").toLowerCase();
  const name = match[2].toLowerCase();
  const parsed = BackstageTeamAddressSchema.safeParse({
    entityRef: `group:${namespace}/${name}`,
  });
  return parsed.success ? parsed.data : undefined;
}

/**
 * The entity ref a `send()` contact names: a group ref (team channel) or a
 * user ref (a person's proven identity). Anything else is refused.
 */
export function parseRecipientRef({
  contact,
}: {
  contact: string;
}): { entityRef: string } | undefined {
  return contact.trim().toLowerCase().startsWith("group:")
    ? parseGroupRefInput({ input: contact })
    : parseEntityRefInput({ input: contact });
}

const GroupEntitySchema = z.object({
  kind: z.string().optional(),
  metadata: z
    .object({
      name: z.string(),
      namespace: z.string().optional(),
      title: z.string().optional(),
    })
    .passthrough(),
  spec: z
    .object({
      profile: z.object({ displayName: z.string().optional() }).passthrough().optional(),
    })
    .passthrough()
    .optional(),
});

/** How many groups the team destination picker shows at once. */
export const GROUP_SEARCH_LIMIT = 20;

/** One pickable Backstage group for a team channel. */
export interface CatalogGroupOption {
  address: BackstageTeamAddress;
  label: string;
  description?: string;
}

/**
 * Catalog groups matching `query` (`GET /api/catalog/entities/by-query`,
 * `kind=group`, full-text on name and title). An empty query lists the first
 * groups by name.
 */
export async function searchCatalogGroups({
  baseUrl,
  token,
  fetchFn,
  logger,
  query,
}: CatalogClientArgs & { query: string }): Promise<CatalogGroupOption[]> {
  const url = new URL(`${baseUrl.replace(/\/$/, "")}/api/catalog/entities/by-query`);
  url.searchParams.set("filter", "kind=group");
  url.searchParams.set(
    "fields",
    "kind,metadata.name,metadata.namespace,metadata.title,spec.profile.displayName",
  );
  url.searchParams.set("limit", String(GROUP_SEARCH_LIMIT));
  url.searchParams.set("orderField", "metadata.name,asc");
  const term = query.trim();
  if (term) {
    url.searchParams.set("fullTextFilterTerm", term);
    url.searchParams.set(
      "fullTextFilterFields",
      "metadata.name,metadata.title,spec.profile.displayName",
    );
  }
  const { body } = await getJson({ url: url.toString(), token, fetchFn });
  const page = QueryPageSchema.parse(body);
  const options: CatalogGroupOption[] = [];
  for (const item of page.items) {
    const parsed = GroupEntitySchema.safeParse(item);
    if (!parsed.success) {
      logger.debug("[backstage] Skipped a catalog item that is not a readable group entity");
      continue;
    }
    const entity = parsed.data;
    if (entity.kind && entity.kind.toLowerCase() !== "group") continue;
    const address = parseGroupRefInput({
      input: `group:${entity.metadata.namespace ?? "default"}/${entity.metadata.name}`,
    });
    if (!address) continue;
    const title = entity.spec?.profile?.displayName ?? entity.metadata.title;
    options.push({
      address,
      label: address.entityRef,
      ...(title ? { description: title } : {}),
    });
  }
  return options;
}
