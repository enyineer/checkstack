import React from "react";
import { Link } from "react-router";
import { useText } from "@checkstack/frontend-api";
import {
  QueryErrorState,
  Skeleton,
  Panel,
  Subheading,
  standaloneLinkClass,
  cn,
} from "@checkstack/ui";
import type { ResolvedStoryLink } from "@checkstack/problems-common";

/**
 * "Where to look": links the owner resolved and the viewer may read. A link the
 * viewer cannot read is simply not here; a namespace that could not be resolved
 * is said out loud (never a silent empty list).
 */
export const WhereToLook: React.FC<{
  state: "loading" | "ready" | "error" | "idle";
  links: ResolvedStoryLink[];
  incomplete: boolean;
  /** Why the links failed; a partial answer has no error of its own. */
  error?: unknown;
  onRetry: () => void;
  /** How many "related" links the story has (before the viewer's access hides some). */
  expected: number;
}> = ({ state, links, incomplete, error, onRetry, expected }) => {
  const t = useText();
  if (expected === 0) return null;
  const hasAny = links.length > 0;
  if (state === "ready" && !hasAny && !incomplete) return null;
  return (
    <Panel as="section" aria-labelledby="problem-where-title" data-testid="problem-where-to-look">
      <Subheading id="problem-where-title" headingLevel={2} className="mb-2">
        Where to look
      </Subheading>
      {state === "loading" && <Skeleton variant="text" className="h-5 w-40" />}
      {hasAny && (
        <ul className="space-y-1.5 text-sm">
          {links.map(({ link, name, href }) => (
            <li key={`${link.namespace}:${link.kindId}:${link.resourceId}`} className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-muted-foreground">{t(link.label)}</span>
              <Link className={cn(standaloneLinkClass, "[overflow-wrap:anywhere]")} to={href}>
                {name}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {(state === "error" || incomplete) && (
        <QueryErrorState compact className="mt-1 text-xs" error={error} resource="some links" onRetry={onRetry} />
      )}
    </Panel>
  );
};
