import { z } from "zod";
import { field, getConfigMeta, type FormDefinition } from "@checkstack/common";
import { entityRefSchema, entityRefTo, type EntityRef } from "./entity-ref";
import { CHECKSTACK_API_VERSION, normalizeApiVersion } from "./namespace";

/**
 * Derive a GitOps kind spec from the SAME schema the editor form, the contract
 * and the AI propose tool use, so the three cannot drift.
 *
 * - Every `field.resource` field (an id the form picks) becomes an entity
 *   reference (`{ apiVersion, kind, name }`) under the key you map it to in `refs`. A
 *   resource field you neither map nor `omit` throws when the module loads, so
 *   a new picker in the form cannot silently become an unresolvable id in YAML.
 * - Every other field keeps its schema, bounds, labels and descriptions.
 * - A field with a default becomes optional (unless `keepDefaults`): a spec is
 *   read AS AUTHORED, so an omitted field keeps today's value on update instead
 *   of resetting it to the form default. The reconcile applies defaults on
 *   create.
 * - `rename` maps a form key to the spec's key (`metadata` -> `fields`), `omit`
 *   drops keys the envelope carries (`name` comes from `metadata.name`), and
 *   `override` swaps one field's schema where the spec deliberately differs
 *   (still derive it from the same source, e.g. `entry.omit({ id: true })`).
 *
 * `toFormValue` turns a validated spec back into the form's value: refs are
 * resolved to ids (an unresolvable ref throws, naming it) and renamed keys
 * restored, so the reconcile feeds the service the same shape the form does.
 *
 * @example
 * ```ts
 * const sloSpec = toGitOpsSpec({
 *   form: sloObjectiveForm,
 *   refs: {
 *     systemId: { as: "systemRef", kind: "System" },
 *     excludedDependencyIds: { as: "excludedDependencyRefs", kind: "System" },
 *   },
 * });
 * const specSchema = sloSpec.specSchema; // the `specSchema` of the kind you register
 * ```
 */
export function toGitOpsSpec<
  S extends z.ZodRawShape,
  const R extends RefMap<S> = Record<never, never>,
  const N extends RenameMap<S> = Record<never, never>,
  const O extends keyof S = never,
  const V extends OverrideMap<S> = Record<never, never>,
  const KD extends boolean = false,
>({
  form,
  refs,
  rename,
  omit = [],
  override,
  describe,
  keepDefaults,
}: {
  /** The form (`defineForm`) or the zod object the form/contract is built from. */
  form: FormDefinition<z.ZodObject<S>> | z.ZodObject<S>;
  /** Resource fields mapped to their spec key and the GitOps kind they reference. */
  refs?: R;
  /** Form key -> spec key for plain (non-reference) fields. */
  rename?: N;
  /** Form keys the spec does not carry (envelope metadata, owning team, ...). */
  omit?: readonly O[];
  /** Replace a form field's schema in the spec (keyed by the FORM key). */
  override?: V;
  /** GitOps-specific descriptions, keyed by the SPEC key. */
  describe?: Partial<Record<string, string>>;
  /** Keep form defaults in the spec (only when the reconcile replaces the whole object). */
  keepDefaults?: KD;
}): GitOpsSpec<S, R, N, O, V, KD> {
  const source: z.ZodObject<S> = form instanceof z.ZodObject ? form : form.schema;
  const refMap: Partial<Record<string, RefTarget>> = refs ?? {};
  const renameMap: Partial<Record<string, string>> = rename ?? {};
  const overrideMap: Partial<Record<string, z.ZodType>> = override ?? {};
  const omitted = new Set<string>(omit.map(String));
  const shape: Record<string, z.ZodType> = {};
  const fields: GitOpsSpecField[] = [];
  const problems: string[] = [];

  for (const [key, child] of Object.entries(source.shape) as Array<[string, z.ZodType]>) {
    if (omitted.has(key)) continue;
    const resource = getConfigMeta(child)?.["x-resource"];
    const ref = refMap[key];
    const optional = child.isOptional();
    let specKey = key;
    let schema: z.ZodType;
    if (ref) {
      specKey = ref.as;
      const label = labelOf(child) ?? key;
      const multiple = resource?.multiple === true || unwrapAll(child) instanceof z.ZodArray;
      const apiVersion = ref.apiVersion ?? CHECKSTACK_API_VERSION;
      const shape = `{ apiVersion: ${apiVersion}, kind: ${ref.kind}, name: <metadata.name> }`;
      const description =
        ref.description ??
        (multiple
          ? `${label}: a list of ${shape} references.`
          : `${label}: ${shape}.`);
      // The reference's `kind` is a literal: a ref to another kind is a schema
      // error, never an id of the wrong kind stored in this field.
      const target = entityRefTo({ apiVersion, kind: ref.kind });
      const base = multiple ? z.array(target) : target;
      schema = (optional ? base.optional() : base).describe(description);
      fields.push({ formKey: key, specKey, ref: { apiVersion, kind: ref.kind, label, multiple } });
    } else {
      if (resource !== undefined) {
        problems.push(
          `field "${key}" is a field.resource: map it in refs (to an entity reference) or omit it`,
        );
        continue;
      }
      specKey = renameMap[key] ?? key;
      schema = overrideMap[key] ?? (keepDefaults ? child : defaultsToOptional(child));
      fields.push({ formKey: key, specKey });
    }
    const custom = describe?.[specKey];
    if (custom !== undefined) schema = field.ui(schema, { description: custom });
    if (shape[specKey] !== undefined) {
      problems.push(`spec key "${specKey}" is produced twice`);
    }
    shape[specKey] = schema;
  }
  for (const key of [...Object.keys(refMap), ...Object.keys(renameMap), ...Object.keys(overrideMap)]) {
    if (!(key in source.shape)) problems.push(`"${key}" is not a field of the form`);
  }
  if (problems.length > 0) {
    throw new Error(`toGitOpsSpec: ${problems.join("; ")}.`);
  }

  // Object-level checks (`superRefine` over the whole value) read FORM keys, so
  // they survive only when the spec is the form unchanged: then the source
  // schema itself is the spec. Anything else would silently drop them.
  const unchanged =
    keepDefaults === true &&
    omitted.size === 0 &&
    fields.every((entry) => entry.formKey === entry.specKey && !entry.ref) &&
    Object.keys(overrideMap).length === 0 &&
    describe === undefined;
  const objectChecks = source.def.checks?.length ?? 0;
  if (!unchanged && objectChecks > 0) {
    throw new Error(
      "toGitOpsSpec: the form has object-level checks (superRefine), which cannot be carried across renamed, omitted, overridden or re-described fields. Move the check onto a field, or derive the spec unchanged (keepDefaults, no mapping).",
    );
  }
  const specSchema = unchanged ? source : z.object(shape);

  const toFormValue = async ({
    spec,
    resolveRef,
  }: {
    spec: Record<string, unknown>;
    resolveRef: (ref: EntityRef) => Promise<string | undefined>;
  }): Promise<Record<string, unknown>> => {
    const value: Record<string, unknown> = {};
    for (const entry of fields) {
      const raw = spec[entry.specKey];
      if (raw === undefined) continue;
      if (!entry.ref) {
        value[entry.formKey] = raw;
        continue;
      }
      const resolveOne = async (candidate: unknown): Promise<string> => {
        const parsed = entityRefSchema.parse(candidate);
        if (
          entry.ref &&
          (parsed.kind !== entry.ref.kind ||
            normalizeApiVersion(parsed.apiVersion) !== normalizeApiVersion(entry.ref.apiVersion))
        ) {
          throw new Error(
            `${entry.ref.label} ref "${parsed.name}" has kind ${parsed.kind}; it must reference a ${entry.ref.kind}.`,
          );
        }
        const id = await resolveRef(parsed);
        if (id === undefined) {
          throw new Error(
            `Cannot resolve ${entry.ref?.label.toLowerCase() ?? "entity"} ref "${parsed.name}" (kind: ${parsed.kind}). Make sure that ${parsed.kind} exists.`,
          );
        }
        return id;
      };
      value[entry.formKey] = Array.isArray(raw)
        ? await Promise.all(raw.map((item) => resolveOne(item)))
        : await resolveOne(raw);
    }
    return value;
  };

  // The runtime shape is exactly the mapped type: built key by key above.
  return {
    specSchema,
    fields,
    toFormValue,
  } as unknown as GitOpsSpec<S, R, N, O, V, KD>;
}

/** One form field as the spec carries it. */
export interface GitOpsSpecField {
  formKey: string;
  specKey: string;
  /** Set when the field is an entity reference in the spec. */
  ref?: { apiVersion: string; kind: string; label: string; multiple: boolean };
}

interface RefTarget {
  /** The spec key, e.g. `systemRef` for the form's `systemId`. */
  as: string;
  /** The apiVersion of that kind; Checkstack's own when left out. */
  apiVersion?: string;
  /** The GitOps kind the reference points at, e.g. `System`. */
  kind: string;
  /** GitOps-specific description of the reference. */
  description?: string;
}

type RefMap<S> = { readonly [K in keyof S]?: RefTarget };
type RenameMap<S> = { readonly [K in keyof S]?: string };
type OverrideMap<S> = { readonly [K in keyof S]?: z.ZodType };

type RefSchemaOf<T> =
  T extends z.ZodOptional<infer I>
    ? z.ZodOptional<RefSchemaOf<I>>
    : T extends z.ZodDefault<infer I>
      ? z.ZodOptional<RefSchemaOf<I>>
      : T extends z.ZodArray<z.ZodType>
        ? z.ZodArray<typeof entityRefSchema>
        : typeof entityRefSchema;

type DefaultsOptional<T> = T extends z.ZodDefault<infer I> ? z.ZodOptional<I> : T;

type SpecKeyOf<K, R, N> = K extends keyof R
  ? R[K] extends { as: infer A extends string }
    ? A
    : K
  : K extends keyof N
    ? N[K] extends string
      ? N[K]
      : K
    : K;

/** The spec shape `toGitOpsSpec` builds from a form shape. */
export type GitOpsSpecShape<S extends z.ZodRawShape, R, N, O extends keyof S, V, KD extends boolean> = {
  [K in keyof S as K extends O ? never : SpecKeyOf<K, R, N>]: K extends keyof R
    ? RefSchemaOf<S[K]>
    : K extends keyof V
      ? V[K] extends z.ZodType
        ? V[K]
        : never
      : KD extends true
        ? S[K]
        : DefaultsOptional<S[K]>;
};

/** The form value a resolved spec turns into: ids instead of refs, form keys. */
export type GitOpsFormValue<S extends z.ZodRawShape, O extends keyof S, V> = Omit<
  z.input<z.ZodObject<S>>,
  O | keyof V
> & { [K in keyof V]?: V[K] extends z.ZodType ? z.input<V[K]> : never };

export interface GitOpsSpec<
  S extends z.ZodRawShape,
  R,
  N,
  O extends keyof S,
  V,
  KD extends boolean,
> {
  /** Register this as the kind's `specSchema`. */
  specSchema: z.ZodObject<GitOpsSpecShape<S, R, N, O, V, KD>>;
  /** How each spec key maps back to the form (for docs and tests). */
  fields: readonly GitOpsSpecField[];
  /**
   * Turn a validated spec into the form's value (as authored: defaults are not
   * applied). Refs resolve through `resolveRef`; an unresolvable one throws.
   */
  toFormValue(args: {
    spec: z.input<z.ZodObject<GitOpsSpecShape<S, R, N, O, V, KD>>>;
    resolveRef: (ref: EntityRef) => Promise<string | undefined>;
  }): Promise<GitOpsFormValue<S, O, V>>;
}

function defaultsToOptional(schema: z.ZodType): z.ZodType {
  if (!(schema instanceof z.ZodDefault)) return schema;
  const inner = schema.def.innerType as z.ZodType;
  const optional = inner.optional();
  const description = schema.description ?? inner.description;
  return description === undefined ? optional : optional.describe(description);
}

function unwrapAll(schema: z.ZodType): z.ZodType {
  let current: z.ZodType = schema;
  while (
    current instanceof z.ZodOptional ||
    current instanceof z.ZodNullable ||
    current instanceof z.ZodDefault
  ) {
    current = current.def.innerType as z.ZodType;
  }
  return current;
}

function labelOf(schema: z.ZodType): string | undefined {
  let current: z.ZodType | undefined = schema;
  while (current) {
    const title = z.globalRegistry.get(current)?.title;
    if (typeof title === "string") return title;
    current =
      current instanceof z.ZodOptional ||
      current instanceof z.ZodNullable ||
      current instanceof z.ZodDefault
        ? (current.def.innerType as z.ZodType)
        : undefined;
  }
  return undefined;
}
