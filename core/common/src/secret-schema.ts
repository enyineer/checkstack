import { z } from "zod";
import {
  configRegistry,
  isSecretSchema,
  readConfigMarkers,
} from "./zod-config";
import { SECRET_CLEAR_SENTINEL } from "./secret-field";

/**
 * Schema-level half of the platform's ONE understanding of "where is a
 * `secret()` inside this schema". Everything that encrypts, redacts, merges or
 * lists the secrets of a stored config asks {@link schemaAlternatives}, so a
 * wrapper or container kind is either handled everywhere or nowhere. The
 * value-level half (encrypt, decrypt, redact, merge) is
 * `@checkstack/backend-api`'s `config-secrets.ts`.
 */

/** The wrapped schema of `.optional()`, `.nullable()`, `.default()`, `.readonly()`, `.catch()`, ... */
function innerTypeOf(schema: z.ZodTypeAny): z.ZodTypeAny | undefined {
  return (schema.def as { innerType?: z.ZodTypeAny }).innerType;
}

/**
 * The schema behind `z.lazy`. Zod keeps the FIRST result: calling the getter
 * again would build new schemas each time and never reach a visited one.
 */
export function lazyInner(schema: z.ZodLazy): z.ZodTypeAny {
  return schema._zod.innerType as z.ZodTypeAny;
}

/**
 * The concrete schemas a value under `schema` may be described by: wrappers
 * (optional, nullable, default, prefault, readonly, catch, pipe, preprocess,
 * lazy) are peeled, unions and intersections are flattened. A `secret()` is
 * returned as is, and marks the value as secret whatever the other
 * alternatives are: every walk built on this fails CLOSED.
 */
export function schemaAlternatives(schema: z.ZodTypeAny): z.ZodTypeAny[] {
  const found = new Set<z.ZodTypeAny>();
  const visited = new Set<z.ZodTypeAny>();
  const visit = (node: z.ZodTypeAny): void => {
    if (visited.has(node)) return;
    visited.add(node);
    if (isSecretSchema(node)) {
      found.add(node);
      return;
    }
    if (node instanceof z.ZodUnion) {
      for (const option of node.options as z.ZodTypeAny[]) visit(option);
      return;
    }
    if (node instanceof z.ZodIntersection) {
      visit(node.def.left as z.ZodTypeAny);
      visit(node.def.right as z.ZodTypeAny);
      return;
    }
    if (node instanceof z.ZodPipe) {
      for (const side of [node.def.in, node.def.out] as z.ZodTypeAny[]) {
        if (!(side instanceof z.ZodTransform)) visit(side);
      }
      return;
    }
    if (node instanceof z.ZodLazy) {
      visit(lazyInner(node));
      return;
    }
    const inner = innerTypeOf(node);
    if (inner) {
      visit(inner);
      return;
    }
    found.add(node);
  };
  visit(schema);
  return [...found];
}

/** The schemas of the values INSIDE a container schema, with the path segment a report shows. */
function childSchemas(
  schema: z.ZodTypeAny,
): Array<{ segment: string; schema: z.ZodTypeAny }> {
  if (schema instanceof z.ZodObject) {
    const children = Object.entries(
      schema.shape as Record<string, z.ZodTypeAny>,
    ).map(([segment, child]) => ({ segment, schema: child }));
    const catchall = schema.def.catchall as z.ZodTypeAny | undefined;
    return catchall
      ? [...children, { segment: "*", schema: catchall }]
      : children;
  }
  if (schema instanceof z.ZodArray) {
    return [{ segment: "*", schema: schema.element as z.ZodTypeAny }];
  }
  if (schema instanceof z.ZodTuple) {
    const rest = schema.def.rest as z.ZodTypeAny | null;
    return [
      ...(schema.def.items as z.ZodTypeAny[]).map((item, index) => ({
        segment: String(index),
        schema: item,
      })),
      ...(rest ? [{ segment: "*", schema: rest }] : []),
    ];
  }
  if (schema instanceof z.ZodRecord || schema instanceof z.ZodMap) {
    return [
      { segment: "*", schema: schema.def.keyType as z.ZodTypeAny },
      { segment: "*", schema: schema.def.valueType as z.ZodTypeAny },
    ];
  }
  if (schema instanceof z.ZodSet) {
    return [{ segment: "*", schema: schema.def.valueType as z.ZodTypeAny }];
  }
  return [];
}

/**
 * Every `secret()` a schema declares, at any depth, as schema paths:
 * `["auth", "password"]`, `["webhooks", "*", "token"]` (`*` stands for every
 * array item or record key). A recursive schema is walked once.
 */
export function secretSchemaPaths(schema: z.ZodTypeAny): string[][] {
  const paths = new Map<string, string[]>();
  const walk = (
    node: z.ZodTypeAny,
    path: string[],
    ancestors: ReadonlySet<z.ZodTypeAny>,
  ): void => {
    for (const alternative of schemaAlternatives(node)) {
      if (isSecretSchema(alternative)) {
        paths.set(path.join("\u0000"), path);
        continue;
      }
      if (ancestors.has(alternative)) continue;
      const next = new Set(ancestors).add(alternative);
      for (const child of childSchemas(alternative)) {
        walk(child.schema, [...path, child.segment], next);
      }
    }
  };
  walk(schema, [], new Set());
  return [...paths.values()];
}

/** @perCopy remembers what it computed from the schema itself. */
const secretBearing = new WeakMap<z.ZodTypeAny, boolean>();

/** Whether a schema declares a `secret()` anywhere, at any depth. */
export function schemaHasSecret(schema: z.ZodTypeAny): boolean {
  const known = secretBearing.get(schema);
  if (known !== undefined) return known;
  const visited = new Set<z.ZodTypeAny>();
  const search = (node: z.ZodTypeAny): boolean =>
    schemaAlternatives(node).some((alternative) => {
      if (isSecretSchema(alternative)) return true;
      if (visited.has(alternative)) return false;
      visited.add(alternative);
      return childSchemas(alternative).some((child) => search(child.schema));
    });
  const result = search(schema);
  secretBearing.set(schema, result);
  return result;
}

/**
 * Copy the metadata of `from` (description, title, config hints) to a schema
 * rebuilt from it.
 */
function withMetaOf<T extends z.ZodTypeAny>({
  schema,
  from,
}: {
  schema: T;
  from: z.ZodTypeAny;
}): T {
  const meta = z.globalRegistry.get(from);
  if (meta) z.globalRegistry.add(schema, meta);
  const hints = readConfigMarkers(from);
  if (hints) configRegistry.add(schema, hints);
  return schema;
}

/**
 * Rebuild the parts of a schema that lead to a `secret()`, leaving every
 * branch without one untouched. `field` decides what a secret object FIELD
 * becomes (`undefined` removes it); `entry` what a secret array item, tuple
 * item or record value becomes.
 */
function mapSecretSchema({
  schema,
  field,
  entry,
}: {
  schema: z.ZodTypeAny;
  field: (secret: z.ZodTypeAny) => z.ZodTypeAny | undefined;
  entry: (secret: z.ZodTypeAny) => z.ZodTypeAny;
}): z.ZodTypeAny {
  const lazies = new Map<z.ZodTypeAny, z.ZodTypeAny>();
  const map = (node: z.ZodTypeAny): z.ZodTypeAny => {
    if (!schemaHasSecret(node)) return node;
    if (isSecretSchema(node)) return entry(node);
    if (node instanceof z.ZodOptional) {
      return withMetaOf({
        schema: map(node.unwrap() as z.ZodTypeAny).optional(),
        from: node,
      });
    }
    if (node instanceof z.ZodNullable) {
      return withMetaOf({
        schema: map(node.unwrap() as z.ZodTypeAny).nullable(),
        from: node,
      });
    }
    if (node instanceof z.ZodDefault || node instanceof z.ZodPrefault) {
      // Keep the default: a read fills the fields an older row lacks, so the
      // field stays required for whoever consumes the output.
      return withMetaOf({
        schema: map(node.def.innerType as z.ZodTypeAny).default(
          node.def.defaultValue as never,
        ),
        from: node,
      });
    }
    if (node instanceof z.ZodObject) {
      const shape: Record<string, z.ZodTypeAny> = {};
      for (const [key, child] of Object.entries(
        node.shape as Record<string, z.ZodTypeAny>,
      )) {
        if (isSecretSchema(child)) {
          const next = field(child);
          if (next) shape[key] = next;
          continue;
        }
        const next = map(child);
        // A field that MAY hold a secret (one union branch is a `secret()`) is
        // absent whenever it does.
        shape[key] = schemaAlternatives(child).some((option) =>
          isSecretSchema(option),
        )
          ? next.optional()
          : next;
      }
      const catchall = node.def.catchall as z.ZodTypeAny | undefined;
      // `z.object` drops refinements: one that needs the secret would refuse a
      // value whose secret is redacted or kept.
      const rebuilt = z.object(shape);
      return withMetaOf({
        schema: catchall ? rebuilt.catchall(map(catchall)) : rebuilt,
        from: node,
      });
    }
    if (node instanceof z.ZodArray) {
      return withMetaOf({
        schema: node.clone({
          ...node.def,
          element: map(node.element as z.ZodTypeAny),
        } as never) as z.ZodTypeAny,
        from: node,
      });
    }
    if (node instanceof z.ZodTuple) {
      const rest = node.def.rest as z.ZodTypeAny | null;
      return withMetaOf({
        schema: node.clone({
          ...node.def,
          items: (node.def.items as z.ZodTypeAny[]).map((item) => map(item)),
          rest: rest ? map(rest) : null,
        } as never) as z.ZodTypeAny,
        from: node,
      });
    }
    if (node instanceof z.ZodRecord) {
      return withMetaOf({
        schema: node.clone({
          ...node.def,
          valueType: map(node.def.valueType as z.ZodTypeAny),
        } as never) as z.ZodTypeAny,
        from: node,
      });
    }
    if (node instanceof z.ZodDiscriminatedUnion || node instanceof z.ZodUnion) {
      return withMetaOf({
        schema: node.clone({
          ...node.def,
          options: (node.options as z.ZodTypeAny[]).map((option) =>
            map(option),
          ),
        } as never) as z.ZodTypeAny,
        from: node,
      });
    }
    if (node instanceof z.ZodIntersection) {
      return z.intersection(
        map(node.def.left as z.ZodTypeAny),
        map(node.def.right as z.ZodTypeAny),
      );
    }
    if (node instanceof z.ZodLazy) {
      const known = lazies.get(node);
      if (known) return known;
      let resolved: z.ZodTypeAny | undefined;
      const mapped = z.lazy(
        () => (resolved ??= map(lazyInner(node))),
      );
      lazies.set(node, mapped);
      return mapped;
    }
    if (node instanceof z.ZodPipe) {
      const side = ([node.def.out, node.def.in] as z.ZodTypeAny[]).find(
        (candidate) => schemaHasSecret(candidate),
      );
      return side ? map(side) : z.unknown();
    }
    const inner = innerTypeOf(node);
    // A kind nobody can rebuild (a set of secrets, ...): the platform's walks
    // drop such a value, so nothing about its shape is promised.
    return inner ? map(inner) : z.unknown();
  };
  return map(schema);
}

/**
 * `schema` with every secret removed, at any depth: what a read returns. A
 * secret object field is gone; a secret record value or array item stays as an
 * EMPTY string, because its key or position is not secret and a save needs it
 * to keep the stored value.
 */
export function redactSchema(schema: z.ZodTypeAny): z.ZodTypeAny {
  return mapSecretSchema({
    schema,
    field: () => {},
    entry: () => z.literal(""),
  });
}

/** A secret an update may send: a new value, blank (keep), or the clear sentinel. */
function keepableSecret(secret: z.ZodTypeAny): z.ZodTypeAny {
  if (
    secret.safeParse("").success &&
    secret.safeParse(SECRET_CLEAR_SENTINEL).success
  ) {
    return secret;
  }
  return withMetaOf({
    schema: z.union([secret, z.literal(""), z.literal(SECRET_CLEAR_SENTINEL)]),
    from: secret,
  });
}

/**
 * `schema` as an UPDATE may send it: every secret, at any depth, may be absent
 * or blank (keep the stored value) or the clear sentinel (remove it).
 * Refinements of an object that holds a secret are dropped here, because they
 * could refuse a kept secret; validate the merged value with the real schema.
 */
export function secretsOptionalSchema(schema: z.ZodTypeAny): z.ZodTypeAny {
  return mapSecretSchema({
    schema,
    field: (secret) => keepableSecret(secret).optional(),
    entry: keepableSecret,
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A stable text form of a redacted value: key order, blanks and absent fields do not count. */
function canonical(value: unknown): string {
  const normalize = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map((item) => normalize(item));
    if (!isRecord(node)) return node;
    return Object.fromEntries(
      Object.entries(node)
        .filter(
          ([, child]) => child !== undefined && child !== null && child !== "",
        )
        .toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, child]) => [key, normalize(child)]),
    );
  };
  return JSON.stringify(normalize(value)) ?? "";
}

function itemId(item: unknown): string | undefined {
  if (!isRecord(item)) return undefined;
  const { id } = item;
  return (typeof id === "string" && id !== "") || typeof id === "number"
    ? String(id)
    : undefined;
}

function indexesBy(
  items: readonly unknown[],
  keyOf: (item: unknown) => string | undefined,
): Map<string, number[]> {
  const out = new Map<string, number[]>();
  for (const [index, item] of items.entries()) {
    const key = keyOf(item);
    if (key === undefined) continue;
    out.set(key, [...(out.get(key) ?? []), index]);
  }
  return out;
}

/**
 * For every INCOMING array item, the index of the stored item it is, or
 * `undefined` when that is not certain. Both lists must already be redacted.
 *
 * An item is recognized by its `id` field when it has one, else by being
 * unchanged apart from its secrets. Position alone never counts: after a
 * remove or a reorder it would hand one item's secret to another. The backend
 * merge and the edit forms share this rule, so a form says "stored" exactly
 * for the secrets a save keeps.
 */
export function pairSecretItems({
  incoming,
  stored,
}: {
  incoming: readonly unknown[];
  stored: readonly unknown[];
}): Array<number | undefined> {
  const pairs = Array.from<number | undefined>({ length: incoming.length });
  const incomingIds = indexesBy(incoming, itemId);
  const storedIds = indexesBy(stored, itemId);
  for (const [id, indexes] of incomingIds) {
    const matches = storedIds.get(id);
    if (indexes.length === 1 && matches?.length === 1) {
      pairs[indexes[0]] = matches[0];
    }
  }
  const contentOf = (item: unknown) =>
    itemId(item) === undefined ? canonical(item) : undefined;
  const incomingContent = indexesBy(incoming, contentOf);
  const storedContent = indexesBy(stored, contentOf);
  // An untouched list pairs position by position, identical twins included.
  const untouched =
    incoming.length === stored.length &&
    incoming.every((item, index) => canonical(item) === canonical(stored[index]));
  for (const [content, indexes] of incomingContent) {
    const matches = storedContent.get(content);
    if (!matches) continue;
    if (indexes.length === 1 && matches.length === 1) {
      pairs[indexes[0]] = matches[0];
    } else if (untouched) {
      for (const index of indexes) pairs[index] = index;
    }
  }
  return pairs;
}

/**
 * Whether a dotted field path of a VALUE (`auth.password`, `webhooks.0.token`)
 * is a `secret()` of the schema.
 */
export function isSecretFieldPath({
  schema,
  path,
}: {
  schema: z.ZodTypeAny;
  path: string;
}): boolean {
  const segments = path.split(".");
  return secretSchemaPaths(schema).some(
    (candidate) =>
      candidate.length === segments.length &&
      candidate.every(
        (segment, index) => segment === "*" || segment === segments[index],
      ),
  );
}

/**
 * The secret fields of a config whose store addresses a secret by its FIELD
 * NAME, so it can only hold secrets at the top level. Throws for a deeper one,
 * naming it: a store that cannot protect a nested secret must refuse the
 * schema when it is registered.
 */
export function topLevelSecretFields({
  schema,
  label,
}: {
  schema: z.ZodTypeAny;
  label: string;
}): string[] {
  const paths = secretSchemaPaths(schema);
  const nested = paths.filter((path) => path.length !== 1 || path[0] === "*");
  if (nested.length > 0) {
    throw new Error(
      `${label}: the secret field(s) ${nested.map((path) => `"${path.join(".")}"`).join(", ")} are nested. ` +
        `Here a secret() must be a top-level field of the config. Move it to the top level.`,
    );
  }
  return paths.map(([key]) => key);
}
