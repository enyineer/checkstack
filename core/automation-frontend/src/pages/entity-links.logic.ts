import type {
  AutomationEntityLink,
  AutomationEntityLinkMetadata,
  AutomationEntityLinkResolver,
  AutomationOptionsResolverContext,
  EntityRefKind,
} from "@checkstack/automation-common";

/**
 * The link resolver for `kind` from the {@link AutomationEntityLinkSlot}
 * contributions. The first contribution for a kind wins, so a kind has exactly
 * one owner. Undefined when no plugin resolves the kind.
 */
export function pickEntityLinkResolver({
  extensions,
  kind,
  ctx,
}: {
  extensions: ReadonlyArray<{ metadata?: AutomationEntityLinkMetadata }>;
  kind: EntityRefKind;
  ctx: AutomationOptionsResolverContext;
}): AutomationEntityLinkResolver | undefined {
  for (const extension of extensions) {
    const resolver = extension.metadata?.buildLinkResolvers(ctx)[kind];
    if (resolver) return resolver;
  }
  return undefined;
}

/**
 * Resolve `ids` with `resolver`, keeping only links for requested ids. A
 * failing resolver yields no links (the raw ids stay readable), never an error
 * page.
 */
export async function resolveEntityLinks({
  resolver,
  ids,
}: {
  resolver: AutomationEntityLinkResolver | undefined;
  ids: readonly string[];
}): Promise<Record<string, AutomationEntityLink>> {
  if (!resolver || ids.length === 0) return {};
  try {
    const links = await resolver(ids);
    const wanted = new Set(ids);
    return Object.fromEntries(
      Object.entries(links).filter(([id]) => wanted.has(id)),
    );
  } catch {
    return {};
  }
}
