import React from "react";
import { standaloneLinkClass, SectionCard, StatusGlyph, Subheading } from "@checkstack/ui";
import { shortDate } from "./format-at";

/**
 * The building blocks every public widget renderer draws with. They are PURE
 * presentation (no data access), shared through the kit so a widget shipped by
 * its owning plugin looks like the rest of the page.
 */

/** Wrap children in a plain link when an href is available, else render as-is. */
export const MaybeLink: React.FC<{
  href?: string;
  className?: string;
  children: React.ReactNode;
}> = ({ href, className, children }) =>
  href ? (
    <a href={href} className={className}>
      {children}
    </a>
  ) : (
    <>{children}</>
  );

/** A titled card section: the building block for most widgets. */
export const Section: React.FC<{
  label?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}> = ({ label, action, children }) => (
  <SectionCard
    title={label ?? ""}
    headingLevel={2}
    hideTitle={!label && !action}
    action={action}
  >
    <div className="@container p-4 sm:p-5">{children}</div>
  </SectionCard>
);

/**
 * Card for an ACTIVE event (incident / maintenance item): a flat opaque
 * surface. The status pill inside (glyph + word) carries the severity or
 * lifecycle; there is no colored stripe.
 */
export const ActiveEventCard: React.FC<{
  children: React.ReactNode;
}> = ({ children }) => (
  <article className="space-y-1.5 rounded-lg border border-border bg-card p-4">
    {children}
  </article>
);

/** Section divider label for the "recently resolved / past" subsection. */
export const PastHeader: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => (
  <Subheading headingLevel={3} className="border-t border-border pt-4 text-muted-foreground">
    {children}
  </Subheading>
);

/**
 * The title line of an event card: the title (a link when the event has its own
 * page) and its badges. Long titles wrap, badges stay whole.
 */
export const EventHeading: React.FC<{
  title: string;
  href?: string;
  badges?: React.ReactNode;
}> = ({ title, href, badges }) => (
  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
    <Subheading headingLevel={3} className="max-w-full text-base">
      <span className="min-w-0 [overflow-wrap:anywhere]">
        <MaybeLink href={href} className={standaloneLinkClass}>
          {title}
        </MaybeLink>
      </span>
    </Subheading>
    {badges && <div className="flex flex-wrap items-center gap-2">{badges}</div>}
  </div>
);

/** Which systems an event is about. Nothing when none of them has a public name. */
export const AffectedSystems: React.FC<{ systems: readonly string[] }> = ({ systems }) =>
  systems.length === 0 ? null : (
    <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
      Affected systems: {systems.join(", ")}
    </p>
  );

/** A compact past (resolved/completed) row: sign, title and day. */
export const PastRow: React.FC<{
  title: string;
  at?: string;
  href?: string;
}> = ({ title, at, href }) => (
  <div className="flex items-baseline justify-between gap-3 py-1.5 text-sm">
    <span className="flex min-w-0 items-baseline gap-2">
      <StatusGlyph status="up" size={10} />
      <span className="min-w-0 [overflow-wrap:anywhere]">
        <MaybeLink href={href} className={standaloneLinkClass}>
          {title}
        </MaybeLink>
      </span>
    </span>
    {at && (
      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
        {shortDate(at)}
      </span>
    )}
  </div>
);
