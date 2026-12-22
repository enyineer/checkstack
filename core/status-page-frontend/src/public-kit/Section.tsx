import React from "react";
import { SectionCard, StatusGlyph } from "@checkstack/ui";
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
    headingLevel={3}
    hideTitle={!label && !action}
    action={action}
  >
    <div className="p-5">{children}</div>
  </SectionCard>
);

/**
 * Card for an ACTIVE event (incident / maintenance item): a flat opaque
 * surface. The status pill inside (glyph + word) carries the severity or
 * lifecycle; there is no coloured stripe.
 */
export const ActiveEventCard: React.FC<{
  children: React.ReactNode;
}> = ({ children }) => (
  <article className="relative overflow-hidden rounded-lg border border-border/70 bg-card p-[var(--d-pad)]">
    {children}
  </article>
);

/** Section divider label for the "recently resolved / past" subsection. */
export const PastHeader: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => (
  <p className="border-t border-border pt-4 text-sm font-semibold text-muted-foreground">
    {children}
  </p>
);

/** A compact past (resolved/completed) row: check + title + when. */
export const PastRow: React.FC<{
  title: string;
  at?: string;
  href?: string;
}> = ({ title, at, href }) => (
  <div className="flex items-center justify-between gap-2 py-1.5 text-sm">
    <span className="flex min-w-0 items-center gap-2">
      <StatusGlyph status="up" size={16} />
      <MaybeLink
        href={href}
        className="truncate text-muted-foreground hover:text-link hover:underline"
      >
        <span className="truncate text-muted-foreground">{title}</span>
      </MaybeLink>
    </span>
    {at && (
      <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
        {shortDate(at)}
      </span>
    )}
  </div>
);
