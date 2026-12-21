import type { PluginClientFactory } from "@checkstack/frontend-api";
import type { StoryLink } from "./story";

/** The identity of one link target within a resolver namespace. */
export function storyLinkKey({
  kindId,
  resourceType,
  resourceId,
}: Pick<StoryLink, "kindId" | "resourceType" | "resourceId">): string {
  return `${kindId}|${resourceType}|${resourceId}`;
}

/** What the owning plugin knows about a link target right now. */
export interface ResolvedLinkTarget {
  /** The target's CURRENT name (a check name, a stream name). */
  name: string;
  /** The in-app path of the target. */
  href: string;
}

/**
 * A resolver of story links, contributed by the plugin that owns `namespace`
 * (problems never imports a domain package). It answers for MANY links with
 * ONE call. A key it omits, or maps to null, is a target that is gone OR that
 * the viewer may not read: the page hides that link.
 */
export interface StoryLinkResolver {
  namespace: string;
  resolve: (args: {
    links: Array<Pick<StoryLink, "kindId" | "resourceType" | "resourceId">>;
    client: PluginClientFactory;
  }) => Promise<Record<string, ResolvedLinkTarget | null>>;
}

export interface ResolvedStoryLink {
  link: StoryLink;
  name: string;
  href: string;
}

export interface ResolveStoryLinksResult {
  /** Links the viewer may open, in story order. */
  links: ResolvedStoryLink[];
  /** True when a namespace could not be resolved (its links are hidden; say so, never show "none"). */
  incomplete: boolean;
}

/**
 * Resolve a story's links in ONE batched pass: one resolver call per
 * namespace, never per link. A link whose namespace has no resolver, whose
 * resolver failed, or that the resolver omits or nulls is hidden.
 */
export async function resolveStoryLinks({
  links,
  resolvers,
  client,
}: {
  links: StoryLink[];
  resolvers: ReadonlyMap<string, StoryLinkResolver["resolve"]>;
  client: PluginClientFactory;
}): Promise<ResolveStoryLinksResult> {
  const byNamespace = new Map<string, StoryLink[]>();
  for (const link of links) {
    const group = byNamespace.get(link.namespace);
    if (group) group.push(link);
    else byNamespace.set(link.namespace, [link]);
  }
  let incomplete = false;
  const answers = new Map<string, Record<string, ResolvedLinkTarget | null>>();
  await Promise.all(
    [...byNamespace.entries()].map(async ([namespace, group]) => {
      const resolve = resolvers.get(namespace);
      if (!resolve) {
        incomplete = true;
        return;
      }
      try {
        answers.set(namespace, await resolve({ links: group, client }));
      } catch {
        incomplete = true;
      }
    }),
  );
  const out: ResolvedStoryLink[] = [];
  for (const link of links) {
    const target = answers.get(link.namespace)?.[storyLinkKey(link)];
    if (target) out.push({ link, name: target.name, href: target.href });
  }
  return { links: out, incomplete };
}
