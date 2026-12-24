import React from "react";
import { Link } from "react-router";
import { cn, focusRing, touchTargetHeight } from "../utils";
import { FactList, type Fact } from "./FactList";
import { SectionCard } from "./SectionCard";
import { StatTile } from "./charts/StatTile";

export interface EventDetailLayoutProps {
  /** Why the reader can only look: "ask an Owner of team Payments". Comes first. */
  notice?: React.ReactNode;
  /** The one figure to read first: how long it lasted, or how long it still runs. */
  figure: { label: string; value: string };
  /** A mark next to the figure, such as the severity. */
  badge?: React.ReactNode;
  /** The points in time and other facts, next to the figure. */
  facts: ReadonlyArray<Fact | null | undefined | false>;
  /** The authored text, and what it refers to. */
  description?: React.ReactNode;
  /** The status updates, as a `SectionCard`. */
  updates: React.ReactNode;
  /** Further sections of the event, each a `SectionCard` (problems behind it). */
  related?: React.ReactNode;
  /** The attached links, as a `SectionCard`. */
  links?: React.ReactNode;
  systems: ReadonlyArray<{ id: string; label: string; to: string }>;
  /** Who can manage the event. Always the last thing on the page. */
  access?: React.ReactNode;
}

/**
 * The page of something that happens to systems for a while: an incident, a
 * maintenance. One order for all of them: what it is and since when, the
 * updates, what is behind it, links, the affected systems, and last who can
 * manage it. Wrap it in a `PageLayout`, which carries the name, the status and
 * the actions.
 */
export function EventDetailLayout({
  notice,
  figure,
  badge,
  facts,
  description,
  updates,
  related,
  links,
  systems,
  access,
}: EventDetailLayoutProps): React.ReactElement {
  return (
    <div className="space-y-4">
      {notice}
      <SectionCard title="Summary">
        <div className="space-y-4 p-4">
          <div className="flex flex-wrap items-start gap-x-10 gap-y-4">
            <div className="min-w-0 space-y-2">
              <StatTile variant="plain" label={figure.label} value={figure.value} />
              {badge}
            </div>
            <FactList layout="stacked" columns={2} facts={facts} className="min-w-0 flex-1 basis-60" />
          </div>
          {/* What the text refers to may turn out to be nothing: then no line either. */}
          <div className="space-y-3 border-t border-border pt-4 empty:hidden">{description}</div>
        </div>
      </SectionCard>
      {updates}
      {related}
      {links}
      <SectionCard title={systems.length === 1 ? "Affected system" : "Affected systems"}>
        <div className="space-y-4 p-4">
          {systems.length === 0 ? (
            <p className="text-sm text-muted-foreground">No systems.</p>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {systems.map((system) => (
                <li key={system.id} className="max-w-full">
                  <Link
                    to={system.to}
                    className={cn(
                      "inline-flex max-w-full items-center rounded border border-border bg-card px-2 py-1 text-sm text-foreground [overflow-wrap:anywhere] hover:bg-hover",
                      focusRing,
                      touchTargetHeight,
                    )}
                  >
                    {system.label}
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {access}
        </div>
      </SectionCard>
    </div>
  );
}
