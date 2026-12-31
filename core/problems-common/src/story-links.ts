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

/**
 * True when `error` is the server REFUSING the caller (HTTP 403 / `FORBIDDEN`,
 * or 401 / `UNAUTHORIZED`). A resolver that probes a read by calling it uses
 * this to tell "the viewer may not read it" (hide the link) from "the call
 * failed" (rethrow, so the page says it could not resolve links instead of
 * silently showing none).
 */
export function isAccessDeniedError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const { code, status } = error as { code?: unknown; status?: unknown };
  return code === "FORBIDDEN" || code === "UNAUTHORIZED" || status === 403 || status === 401;
}

/**
 * `.catch(hideUnavailableTarget)` on one target read: null (hide the link) when the
 * target is unavailable to the viewer, otherwise the error propagates.
 */
export function hideUnavailableTarget(error: unknown): null {
  if (isUnavailableTargetError(error)) return null;
  throw error;
}

/**
 * True when `error` means the target is NOT AVAILABLE TO THE VIEWER: the server
 * refused them ({@link isAccessDeniedError}) or the target is gone (404 /
 * `NOT_FOUND`). Resolvers turn this into "hide the link" and rethrow every other
 * failure, so an outage is reported as unresolved links, never as none.
 */
export function isUnavailableTargetError(error: unknown): boolean {
  if (isAccessDeniedError(error)) return true;
  if (typeof error !== "object" || error === null) return false;
  const { code, status } = error as { code?: unknown; status?: unknown };
  return code === "NOT_FOUND" || status === 404;
}
