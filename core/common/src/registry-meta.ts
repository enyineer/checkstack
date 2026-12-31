import { z } from "zod";
import { DEFAULT_REGISTRY_ORDER, type RegistryDefinition } from "./registry-definition";
import { pluginIconSchema } from "./icons";
import { resolveText, type Text } from "./text";

/**
 * The shared metadata of a registry entry as it travels on the wire: every
 * `Text` resolved to a plain string. Spread {@link registryMetaDtoSchema} into
 * a registry's DTO so every list endpoint serves the same fields.
 */
export const registryMetaDtoSchema = z.object({
  id: z.string().max(200),
  label: z.string().max(200),
  description: z.string().max(2000).optional(),
  icon: pluginIconSchema.optional(),
  docsUrl: z.string().max(500).optional(),
  category: z.string().max(100).optional(),
  order: z.number().optional(),
  deprecated: z
    .object({
      reason: z.string().max(1000),
      since: z.string().max(50).optional(),
      replacedBy: z.string().max(200).optional(),
    })
    .optional(),
  stability: z.enum(["stable", "beta", "experimental"]).optional(),
  since: z.string().max(50).optional(),
  keywords: z.array(z.string().max(100)).max(50).optional(),
  capabilities: z
    .record(
      z.string().max(100),
      z.union([z.boolean(), z.number(), z.string().max(200)]),
    )
    .optional(),
});

export type RegistryMetaDto = z.infer<typeof registryMetaDtoSchema>;

/** The registry metadata fields of a definition (everything but `config`). */
type MetaSource = Pick<
  RegistryDefinition,
  | "id"
  | "label"
  | "description"
  | "icon"
  | "docsUrl"
  | "category"
  | "order"
  | "deprecated"
  | "stability"
  | "since"
  | "keywords"
  | "capabilities"
>;

/**
 * The wire form of a definition's shared metadata. `id` is the id the caller
 * serves (usually the qualified id), not necessarily `definition.id`.
 */
export function toRegistryMetaDto({
  definition,
  id,
}: {
  definition: MetaSource;
  id?: string;
}): RegistryMetaDto {
  return {
    id: id ?? definition.id,
    label: resolveText(definition.label),
    ...(definition.description === undefined
      ? {}
      : { description: resolveText(definition.description) }),
    ...(definition.icon === undefined ? {} : { icon: definition.icon }),
    ...(definition.docsUrl === undefined
      ? {}
      : { docsUrl: definition.docsUrl }),
    ...(definition.category === undefined
      ? {}
      : { category: definition.category }),
    ...(definition.order === undefined ? {} : { order: definition.order }),
    ...(definition.deprecated === undefined
      ? {}
      : {
          deprecated: {
            reason: resolveText(definition.deprecated.reason),
            ...(definition.deprecated.since === undefined
              ? {}
              : { since: definition.deprecated.since }),
            ...(definition.deprecated.replacedBy === undefined
              ? {}
              : { replacedBy: definition.deprecated.replacedBy }),
          },
        }),
    ...(definition.stability === undefined
      ? {}
      : { stability: definition.stability }),
    ...(definition.since === undefined ? {} : { since: definition.since }),
    ...(definition.keywords === undefined
      ? {}
      : {
          keywords: definition.keywords.map((keyword) => resolveText(keyword)),
        }),
    ...(definition.capabilities === undefined
      ? {}
      : { capabilities: { ...definition.capabilities } }),
  };
}

/**
 * Comparator for registry entries (or their DTOs): ascending `order`
 * ({@link DEFAULT_REGISTRY_ORDER} when absent), ties by the resolved label, then
 * by id so the order is total and stable across pods.
 */
export function compareRegistryEntries(
  a: { id: string; label: Text; order?: number },
  b: { id: string; label: Text; order?: number },
): number {
  const byOrder =
    (a.order ?? DEFAULT_REGISTRY_ORDER) - (b.order ?? DEFAULT_REGISTRY_ORDER);
  if (byOrder !== 0) return byOrder;
  const byLabel = resolveText(a.label).localeCompare(resolveText(b.label));
  return byLabel === 0 ? a.id.localeCompare(b.id) : byLabel;
}

/**
 * The readable name of the registry entry with this id, for a stored choice
 * ("the active queue"). An id must never reach a person, so an entry whose
 * plugin is gone reads as `missing`.
 */
export function registryEntryName({
  id,
  entries,
  missing,
}: {
  id: string;
  entries: ReadonlyArray<Pick<RegistryMetaDto, "id" | "label">>;
  /** What to say when no entry has this id, e.g. "a cache that is not installed". */
  missing: string;
}): string {
  return entries.find((entry) => entry.id === id)?.label ?? missing;
}
