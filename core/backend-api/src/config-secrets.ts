import { ORPCError } from "@orpc/server";
import {
  isSecretClearSentinel,
  isSecretSchema,
  schemaAlternatives,
} from "@checkstack/common";
import { getSecretId, pairSecretItems, schemaHasSecret } from "@checkstack/common/host";
import { z } from "zod";
import { decrypt, encrypt, isEncrypted } from "./encryption";

/**
 * The ONE implementation of what happens to the `secret()` values of a stored
 * config: encrypt, decrypt, redact, merge a save with the stored value, list
 * and visit. Every store and every plugin uses it (`ConfigService`, the
 * config-secret extraction channel, the test fakes), so a secret can never be
 * encrypted by one walk and returned in the clear by another.
 *
 * It descends objects, arrays, tuples, records, unions, discriminated unions,
 * intersections, pipes and every wrapper, and it fails CLOSED:
 *
 * - a field is secret when ANY union branch the value may belong to says so;
 * - a part of the value that does not fit its schema, below which a secret may
 *   sit, is dropped from a read and refused by a write;
 * - a stored secret is only ever kept for the exact field it was stored for.
 */

/** One step into a value: an object key, a record key or an array index. */
export type SecretPathSegment = string | number;

/** `auth.password`, `webhooks.0.token`: the form a field path takes in an API. */
export function formatSecretPath(path: readonly SecretPathSegment[]): string {
  return path.map(String).join(".");
}

const REMOVE = Symbol("remove");

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isBlank(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    (typeof value === "string" && value.trim() === "")
  );
}

// ─── Where a value sits in its schema ───────────────────────────────────────

const isContainer = (schema: z.ZodTypeAny): boolean =>
  schema instanceof z.ZodObject ||
  schema instanceof z.ZodRecord ||
  schema instanceof z.ZodMap ||
  schema instanceof z.ZodArray ||
  schema instanceof z.ZodTuple ||
  schema instanceof z.ZodSet;

const isOpaque = (schema: z.ZodTypeAny): boolean =>
  schema instanceof z.ZodAny ||
  schema instanceof z.ZodUnknown ||
  schema instanceof z.ZodCustom;

/** The values a discriminating field accepts, or `undefined` when it is not one. */
function literalValues(schema: z.ZodTypeAny): ReadonlySet<unknown> | undefined {
  const values = new Set<unknown>();
  for (const alternative of schemaAlternatives(schema)) {
    if (alternative instanceof z.ZodLiteral) {
      for (const value of alternative.values) values.add(value);
    } else if (alternative instanceof z.ZodEnum) {
      for (const value of alternative.options) values.add(value);
    } else {
      return undefined;
    }
  }
  return values;
}

const shapeOf = (schema: z.ZodObject): Record<string, z.ZodTypeAny> =>
  schema.shape as Record<string, z.ZodTypeAny>;

/**
 * The object schemas a value may belong to: those whose literal fields (a
 * discriminator) do not contradict it. All of them when none fits, so a value
 * with an unknown discriminator is still treated by every branch's secrets.
 */
function matchingObjects({
  objects,
  value,
}: {
  objects: z.ZodObject[];
  value: Record<string, unknown>;
}): z.ZodObject[] {
  if (objects.length < 2) return objects;
  const fitting = objects.filter((candidate) =>
    Object.entries(shapeOf(candidate)).every(([key, field]) => {
      if (value[key] === undefined) return true;
      const allowed = literalValues(field);
      return allowed === undefined || allowed.has(value[key]);
    }),
  );
  if (fitting.length === 0) return objects;
  if (fitting.length === 1) return fitting;
  // Branches nothing tells apart: the one the value parses as comes first, so
  // its secret id is the one the extraction channel uses.
  return [
    ...fitting.filter((candidate) => candidate.safeParse(value).success),
    ...fitting.filter((candidate) => !candidate.safeParse(value).success),
  ];
}

interface ObjectView {
  kind: "object";
  objects: z.ZodObject[];
  /** The schemas of one key; empty when no matching schema knows it. */
  fieldsAt(key: string): z.ZodTypeAny[];
  /** The keys the matching object schemas declare. */
  declared: string[];
  /** A key is part of the data (a record), not of the schema. */
  isEntry(key: string): boolean;
  /** Unknown keys are allowed (`z.looseObject`, `z.unknown()`). */
  open: boolean;
}

interface ArrayView {
  kind: "array";
  /** A tuple: the schema gives every position its own meaning. */
  fixed: boolean;
  itemsAt(index: number): z.ZodTypeAny[];
}

type View =
  | { kind: "secret"; schema: z.ZodTypeAny }
  | ObjectView
  | ArrayView
  /** Nothing secret can be in here: copy it. */
  | { kind: "plain" }
  /** The value does not fit a schema that holds a secret. */
  | { kind: "misfit" };

function viewOf({
  alternatives,
  value,
}: {
  alternatives: z.ZodTypeAny[];
  value: unknown;
}): View {
  const secret = alternatives.find((schema) => isSecretSchema(schema));
  const others = alternatives.filter((schema) => !isSecretSchema(schema));
  if (secret && (typeof value === "string" || isBlank(value))) {
    return { kind: "secret", schema: secret };
  }
  const bearing = others.some((schema) => schemaHasSecret(schema));
  const misfit: View = secret
    ? { kind: "secret", schema: secret }
    : { kind: "misfit" };

  if (isRecord(value)) {
    const objects = matchingObjects({
      objects: others.filter((schema) => schema instanceof z.ZodObject),
      value,
    });
    const records = others.filter(
      (schema) => schema instanceof z.ZodRecord || schema instanceof z.ZodMap,
    );
    // A record KEYED by a secret has no safe form at all.
    if (
      records.some((schema) =>
        schemaHasSecret(schema.def.keyType as z.ZodTypeAny),
      )
    ) {
      return misfit;
    }
    if (objects.length + records.length > 0) {
      const open =
        others.some((schema) => isOpaque(schema)) ||
        objects.some((schema) => {
          const catchall = schema.def.catchall;
          return catchall !== undefined && !(catchall instanceof z.ZodNever);
        });
      const own = (schema: z.ZodObject, key: string) =>
        Object.hasOwn(shapeOf(schema), key);
      return {
        kind: "object",
        objects,
        open,
        declared: [
          ...new Set(objects.flatMap((schema) => Object.keys(shapeOf(schema)))),
        ],
        isEntry: (key) => !objects.some((schema) => own(schema, key)),
        fieldsAt: (key) =>
          [
            ...objects.map((schema) =>
              own(schema, key)
                ? shapeOf(schema)[key]
                : (schema.def.catchall as z.ZodTypeAny | undefined),
            ),
            ...records.map((schema) => schema.def.valueType as z.ZodTypeAny),
          ]
            .filter(
              (schema): schema is z.ZodTypeAny =>
                schema !== undefined && !(schema instanceof z.ZodNever),
            )
            .flatMap((schema) => schemaAlternatives(schema)),
      };
    }
  } else if (Array.isArray(value)) {
    const lists = others.filter(
      (schema) => schema instanceof z.ZodArray || schema instanceof z.ZodTuple,
    );
    if (lists.length > 0) {
      return {
        kind: "array",
        fixed: lists.every(
          (schema) => schema instanceof z.ZodTuple && schema.def.rest === null,
        ),
        itemsAt: (index) =>
          lists
            .map((schema) => {
              if (schema instanceof z.ZodArray) {
                return schema.element as z.ZodTypeAny;
              }
              return (
                (schema.def.items as z.ZodTypeAny[])[index] ??
                (schema.def.rest as z.ZodTypeAny | null) ??
                undefined
              );
            })
            .filter((schema): schema is z.ZodTypeAny => schema !== undefined)
            .flatMap((schema) => schemaAlternatives(schema)),
      };
    }
  } else if (others.some((schema) => !isContainer(schema))) {
    // A primitive that a non-secret branch describes.
    return { kind: "plain" };
  }
  if (others.some((schema) => isOpaque(schema))) return { kind: "plain" };
  if (isBlank(value)) return { kind: "plain" };
  return bearing || secret ? misfit : { kind: "plain" };
}

// ─── The walk ───────────────────────────────────────────────────────────────

/** One `secret()` field of a config that is present in the value. */
export interface ConfigSecretLeaf {
  path: SecretPathSegment[];
  /** The stable id given to `secret({ id })`, used by the extraction channel. */
  secretId: string | undefined;
  value: unknown;
}

function walk({
  schema,
  data,
  onSecret,
  onMisfit,
  dropUnknownKeys = false,
}: {
  schema: z.ZodTypeAny;
  data: unknown;
  onSecret: (leaf: ConfigSecretLeaf) => unknown;
  onMisfit: (args: { path: SecretPathSegment[]; value: unknown }) => unknown;
  dropUnknownKeys?: boolean;
}): unknown {
  if (!schemaHasSecret(schema)) return data;
  const visit = (
    alternatives: z.ZodTypeAny[],
    value: unknown,
    path: SecretPathSegment[],
  ): unknown => {
    const view = viewOf({ alternatives, value });
    switch (view.kind) {
      case "secret": {
        return onSecret({ path, secretId: getSecretId(view.schema), value });
      }
      case "plain": {
        return value;
      }
      case "misfit": {
        return onMisfit({ path, value });
      }
      case "array": {
        const items: unknown[] = [];
        for (const [index, item] of (value as unknown[]).entries()) {
          const next = visit(view.itemsAt(index), item, [...path, index]);
          // The position is not secret, and a save pairs items by it.
          items.push(next === REMOVE ? "" : next);
        }
        return items;
      }
      case "object": {
        const result: Record<string, unknown> = {};
        for (const [key, child] of Object.entries(
          value as Record<string, unknown>,
        )) {
          const fields = view.fieldsAt(key);
          if (fields.length === 0) {
            // A key the schema no longer knows may be a secret it once
            // declared, so a read never returns it.
            if (dropUnknownKeys && !view.open) continue;
            result[key] = child;
            continue;
          }
          const next = visit(fields, child, [...path, key]);
          if (next !== REMOVE) result[key] = next;
          else if (view.isEntry(key)) result[key] = "";
        }
        return result;
      }
    }
  };
  return visit(schemaAlternatives(schema), data, []);
}

const asConfig = (value: unknown): Record<string, unknown> =>
  isRecord(value) ? value : {};

// ─── Encrypt and decrypt ────────────────────────────────────────────────────

const refuseToEncrypt = ({ path }: { path: SecretPathSegment[] }): never => {
  throw new Error(
    `"${formatSecretPath(path)}" does not match the config schema, so a secret in it cannot be encrypted. Nothing was saved.`,
  );
};

/** Encrypt every secret of a config. Values that are already encrypted stay. */
export function encryptConfigSecrets({
  schema,
  data,
}: {
  schema: z.ZodTypeAny;
  data: Record<string, unknown>;
}): Record<string, unknown> {
  return walk({
    schema,
    data,
    onSecret: ({ path, value }) => {
      if (isBlank(value)) return value;
      if (typeof value !== "string") return refuseToEncrypt({ path });
      return isEncrypted(value) ? value : encrypt(value);
    },
    onMisfit: refuseToEncrypt,
  }) as Record<string, unknown>;
}

/**
 * Decrypt every secret of a stored config.
 *
 * FAIL CLOSED: a value that cannot be decrypted calls `onFailure` (which must
 * throw); ciphertext is never substituted for the secret.
 */
export function decryptConfigSecrets({
  schema,
  data,
  onFailure,
}: {
  schema: z.ZodTypeAny;
  data: Record<string, unknown>;
  onFailure: (args: { key: string; error: unknown }) => never;
}): Record<string, unknown> {
  return walk({
    schema,
    data,
    onSecret: ({ path, value }) => {
      if (typeof value !== "string" || !isEncrypted(value)) return value;
      try {
        return decrypt(value);
      } catch (error) {
        return onFailure({ key: formatSecretPath(path), error });
      }
    },
    // Left as stored: parsing the config reports what does not fit.
    onMisfit: ({ value }) => value,
  }) as Record<string, unknown>;
}

/**
 * Whether a stored config holds a secret in the clear: written before its
 * field was a `secret()`, or by a version that did not look this deep.
 */
export function hasUnencryptedSecret({
  schema,
  data,
}: {
  schema: z.ZodTypeAny;
  data: Record<string, unknown>;
}): boolean {
  return listConfigSecrets({ schema, data }).some(
    ({ value }) => typeof value === "string" && !isEncrypted(value),
  );
}

// ─── Redact ─────────────────────────────────────────────────────────────────

/**
 * A config that is safe to return to a browser, an API client or an AI tool:
 * every secret is removed, at any depth. A secret record value or array item
 * becomes `""`, because a save needs its key or position to keep the value.
 *
 * `keep` leaves a value that is not itself secret, such as a
 * `${{ secrets.NAME }}` reference.
 */
export function redactConfigSecrets({
  schema,
  data,
  keep,
}: {
  schema: z.ZodTypeAny;
  data: Record<string, unknown>;
  keep?: (value: string) => boolean;
}): Record<string, unknown> {
  return asConfig(
    walk({
      schema,
      data,
      dropUnknownKeys: true,
      onSecret: ({ value }) =>
        typeof value === "string" && keep?.(value) ? value : REMOVE,
      onMisfit: () => REMOVE,
    }),
  );
}

// ─── List and visit ─────────────────────────────────────────────────────────

/** Every secret of a config that holds a value. SERVER-SIDE ONLY: it returns the values. */
export function listConfigSecrets({
  schema,
  data,
}: {
  schema: z.ZodTypeAny;
  data: Record<string, unknown> | undefined;
}): ConfigSecretLeaf[] {
  const leaves: ConfigSecretLeaf[] = [];
  if (!data) return leaves;
  walk({
    schema,
    data,
    onSecret: (leaf) => {
      if (!isBlank(leaf.value)) leaves.push(leaf);
      return leaf.value;
    },
    onMisfit: ({ value }) => value,
  });
  return leaves;
}

/**
 * The secrets of a stored config that hold a value, as dotted paths
 * (`password`, `auth.password`, `webhooks.0.token`). A read view returns this
 * list next to the redacted config, so an edit form says "stored" only for a
 * secret that really is stored.
 */
export function storedSecretFieldsOf(args: {
  schema: z.ZodTypeAny;
  data: Record<string, unknown> | undefined;
}): string[] {
  return listConfigSecrets(args).map(({ path }) => formatSecretPath(path));
}

/**
 * Replace every secret STRING of a config with what `visit` returns for it
 * (resolve a reference, move the value into a secret store). Values run in
 * order; everything that is not a secret is copied unchanged.
 */
export async function visitConfigSecrets({
  schema,
  data,
  visit,
}: {
  schema: z.ZodTypeAny;
  data: unknown;
  visit: (leaf: ConfigSecretLeaf & { value: string }) => Promise<string>;
}): Promise<unknown> {
  const leaves: Array<ConfigSecretLeaf & { value: string }> = [];
  const pass = (onString: (leaf: ConfigSecretLeaf & { value: string }) => unknown) =>
    walk({
      schema,
      data,
      onSecret: (leaf) =>
        typeof leaf.value === "string"
          ? onString({ ...leaf, value: leaf.value })
          : leaf.value,
      onMisfit: ({ value }) => value,
    });
  pass((leaf) => {
    leaves.push(leaf);
    return leaf.value;
  });
  const results: string[] = [];
  for (const leaf of leaves) results.push(await visit(leaf));
  let index = 0;
  return pass(() => results[index++]);
}

// ─── Merge ──────────────────────────────────────────────────────────────────

/**
 * Thrown when a save leaves a secret blank and it is not certain which stored
 * secret it means. A `BAD_REQUEST` that carries the field paths the way every
 * config validation failure does, so a form shows it on the field.
 *
 * @public Thrown by `mergeConfigSecrets`; a handler catches it to say which secret to
 * enter again.
 */
export class SecretReentryError extends ORPCError<
  "BAD_REQUEST",
  {
    code: "CONFIG_VALIDATION";
    issues: Array<{ path: SecretPathSegment[]; message: string }>;
  }
> {
  constructor({ paths }: { paths: SecretPathSegment[][] }) {
    const fields = paths.map((path) => `"${formatSecretPath(path)}"`).join(", ");
    super("BAD_REQUEST", {
      message: `Enter ${fields} again. Its entry was changed, moved or switched to another type, so the stored value cannot be matched to it safely.`,
      data: {
        code: "CONFIG_VALIDATION",
        issues: paths.map((path) => ({
          path,
          message:
            "Enter this value again. The stored one cannot be matched to this entry safely.",
        })),
      },
    });
    this.name = "SecretReentryError";
  }
}

/**
 * Complete a saved config with the stored secrets: a blank or absent secret
 * keeps the stored value, the clear sentinel removes it, anything else
 * replaces it. Runs before validation, because a kept secret is absent from
 * what a form or client sends.
 *
 * - A group (`auth: { ... }`) that is absent was removed, with its secrets.
 * - An array item keeps its secret only when `pairSecretItems` recognizes it
 *   (same `id`, or unchanged). Otherwise {@link SecretReentryError} asks for
 *   the value again: one item's secret is never attached to another.
 * - The same goes for a union whose branch changed.
 */
export function mergeConfigSecrets({
  schema,
  incoming,
  stored,
}: {
  schema: z.ZodTypeAny;
  incoming: Record<string, unknown>;
  stored: Record<string, unknown> | undefined;
}): Record<string, unknown> {
  if (!schemaHasSecret(schema)) return incoming;
  const conflicts: SecretPathSegment[][] = [];

  const visit = ({
    alternatives,
    next,
    before,
    path,
    unsure,
  }: {
    alternatives: z.ZodTypeAny[];
    next: unknown;
    before: unknown;
    path: SecretPathSegment[];
    /** `before` may belong to something else: never keep it, ask instead. */
    unsure: boolean;
  }): unknown => {
    if (isSecretClearSentinel(next)) {
      return alternatives.some((schema) => isSecretSchema(schema))
        ? REMOVE
        : next;
    }
    const view = viewOf({ alternatives, value: next });
    switch (view.kind) {
      case "secret": {
        if (!isBlank(next) || typeof before !== "string" || isBlank(before)) {
          return next;
        }
        if (!unsure) return before;
        conflicts.push(path);
        return next;
      }
      case "object": {
        const values = next as Record<string, unknown>;
        const storedValues = isRecord(before) ? before : {};
        const storedObjects = matchingObjects({
          objects: alternatives.filter(
            (schema) => schema instanceof z.ZodObject,
          ),
          value: storedValues,
        });
        const switched =
          view.objects.length > 0 &&
          !view.objects.some((schema) => storedObjects.includes(schema));
        const result: Record<string, unknown> = { ...values };
        for (const key of new Set([...Object.keys(values), ...view.declared])) {
          const fields = view.fieldsAt(key);
          if (fields.length === 0) continue;
          const merged = visit({
            alternatives: fields,
            next: values[key],
            before: Object.hasOwn(storedValues, key)
              ? storedValues[key]
              : undefined,
            path: [...path, key],
            unsure: unsure || switched,
          });
          if (merged === REMOVE) delete result[key];
          else if (merged !== undefined || Object.hasOwn(values, key)) {
            result[key] = merged;
          }
        }
        return result;
      }
      case "array": {
        return mergeItems({
          view,
          items: next as unknown[],
          before,
          path,
          unsure,
        });
      }
      case "plain":
      case "misfit": {
        return next;
      }
    }
  };

  const mergeItems = ({
    view,
    items,
    before,
    path,
    unsure,
  }: {
    view: ArrayView;
    items: unknown[];
    before: unknown;
    path: SecretPathSegment[];
    unsure: boolean;
  }): unknown[] => {
    const storedItems = Array.isArray(before) ? (before as unknown[]) : [];
    const redact = (item: unknown, index: number): unknown => {
      const [first, ...rest] = view.itemsAt(index);
      if (!first) return item;
      const result = walk({
        schema: rest.length > 0 ? z.union([first, ...rest]) : first,
        data: item,
        dropUnknownKeys: true,
        onSecret: () => REMOVE,
        onMisfit: () => REMOVE,
      });
      return result === REMOVE ? "" : result;
    };
    const { fixed } = view;
    const pairs = fixed
      ? items.map((_item, index) => index)
      : pairSecretItems({
          incoming: items.map((item, index) => redact(item, index)),
          stored: storedItems.map((item, index) => redact(item, index)),
        });
    // A bare list of secrets has nothing to recognize an item by: it is only
    // certain when the whole list was left alone.
    const bare =
      !fixed &&
      items.some((item, index) => {
        const alternatives = view.itemsAt(index);
        return (
          viewOf({ alternatives, value: item }).kind === "secret" &&
          !isBlank(item)
        );
      });
    const paired = new Set(pairs.filter((index) => index !== undefined));
    const orphans = storedItems.filter((_item, index) => !paired.has(index));

    const result: unknown[] = [];
    for (const [index, item] of items.entries()) {
      const at = pairs[index];
      const itemPath = [...path, index];
      const alternatives = view.itemsAt(index);
      if (at !== undefined && !(bare && isBlank(item))) {
        const merged = visit({
          alternatives,
          next: item,
          before: storedItems[at],
          path: itemPath,
          unsure,
        });
        if (merged !== REMOVE) result.push(merged);
        continue;
      }
      // Not recognized: a blank secret is a question when a stored item that
      // is gone from the list holds that same secret.
      const candidates = bare ? storedItems : orphans;
      const reported = conflicts.length;
      let merged: unknown = item;
      for (const candidate of candidates) {
        merged = visit({
          alternatives,
          next: item,
          before: candidate,
          path: itemPath,
          unsure: true,
        });
        if (conflicts.length > reported) break;
      }
      if (candidates.length === 0) {
        merged = visit({
          alternatives,
          next: item,
          before: undefined,
          path: itemPath,
          unsure: true,
        });
      }
      if (merged !== REMOVE) result.push(merged);
    }
    return result;
  };

  const merged = visit({
    alternatives: schemaAlternatives(schema),
    next: incoming,
    before: stored,
    path: [],
    unsure: false,
  });
  if (conflicts.length > 0) throw new SecretReentryError({ paths: conflicts });
  return merged as Record<string, unknown>;
}
