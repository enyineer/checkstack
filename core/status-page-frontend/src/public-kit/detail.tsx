import React, { useEffect } from "react";
import {
  BackLink as UiBackLink,
  MarkdownBlock,
  type MentionResolver,
} from "@checkstack/ui";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { StatusPageApi } from "@checkstack/status-page-common";
import {
  PublicMessage,
  PublicShell,
  PublicSkeleton,
  PublicSignIn,
  PublicUnavailable,
  isPageClosed,
} from "./PublicShell";

/**
 * Layout pieces of a public DETAIL page (one incident, one maintenance, ...).
 * The owning plugin contributes the page through `PublicEventDetailSlot`; these
 * keep every kind's page visually and behaviorally the same (back link, shell,
 * heading, loading / error / not-found states, document title).
 */

export const PublicBackLink: React.FC<{ href: string }> = ({ href }) => (
  <UiBackLink asChild className="mb-6">
    <a href={href}>Back to status page</a>
  </UiBackLink>
);

/** Which status page a detail page belongs to. */
export interface DetailPageRef {
  slug: string;
  /** The address of the status page. */
  backHref: string;
}

/**
 * The shell of a detail page: the status page's own frame with its logo, name
 * and brand color, so a visitor who followed an incident link still knows whose
 * status page this is. The page read is the same one the status page itself
 * makes, so it is already cached; if it fails the shell simply has no header.
 */
export const DetailShell: React.FC<
  DetailPageRef & { children: React.ReactNode }
> = ({ children, slug, backHref }) => {
  const client = usePluginClient(StatusPageApi);
  const read = client.getPublishedStatusPage.useGatedQuery({ slug });
  if (isPageClosed(read)) {
    return (
      <PublicShell>
        <PublicSignIn />
      </PublicShell>
    );
  }
  const page = readyData(read);
  return (
    <PublicShell homeHref={backHref} {...(page ? { identity: page } : {})}>
      <PublicBackLink href={backHref} />
      {children}
    </PublicShell>
  );
};

/**
 * The top of a detail page: what it is, its title, its badges and the facts
 * about it, one per line. Titles and names wrap, nothing is cut.
 */
export const DetailHeading: React.FC<{
  /** What the page is about: "Incident", "Scheduled maintenance". */
  kind: string;
  title: string;
  badges?: React.ReactNode;
  /** When it happened, which systems it affects. */
  children?: React.ReactNode;
}> = ({ kind, title, badges, children }) => (
  <header className="space-y-2">
    <p className="text-sm font-medium text-muted-foreground">{kind}</p>
    <h1 className="text-balance text-2xl font-bold tracking-tight [overflow-wrap:anywhere]">
      {title}
    </h1>
    {badges && <div className="flex flex-wrap items-center gap-2">{badges}</div>}
    <div className="space-y-1 pt-1 text-sm text-muted-foreground">{children}</div>
  </header>
);

/**
 * The event's long-form description, rendered as BLOCK markdown when present.
 *
 * Block, not the inline `<Markdown>`: a description is authored prose that can
 * carry headings, lists, and multiple paragraphs, and the inline renderer
 * collapses every one of those into a `<span>` - which read as "markdown is not
 * rendered at all" on this page.
 */
export const Description: React.FC<{
  description?: string;
  resolveMention: MentionResolver;
}> = ({ description, resolveMention }) =>
  description && description.trim().length > 0 ? (
    <MarkdownBlock
      size="sm"
      className="mt-4 text-foreground"
      resolveMention={resolveMention}
    >
      {description}
    </MarkdownBlock>
  ) : null;

export const LoadingShell: React.FC<DetailPageRef> = ({ slug, backHref }) => (
  <DetailShell slug={slug} backHref={backHref}>
    <PublicSkeleton kind="detail" />
  </DetailShell>
);

/** A read that failed is not "not found": say so, with a retry. */
export const ErrorShell: React.FC<DetailPageRef & { onRetry: () => void }> = ({
  slug,
  backHref,
  onRetry,
}) => (
  <DetailShell slug={slug} backHref={backHref}>
    <PublicUnavailable onRetry={onRetry} />
  </DetailShell>
);

export const NotFoundShell: React.FC<
  DetailPageRef & {
    /** What was looked for: "Incident". Left out when that is not known. */
    kind?: string;
  }
> = ({ slug, backHref, kind }) => (
  <DetailShell slug={slug} backHref={backHref}>
    <PublicMessage title={kind ? `${kind} not found` : "Not found"}>
      It does not exist or is no longer shown on this status page.
    </PublicMessage>
  </DetailShell>
);

/** Reflect the item's title in the browser tab (restored on unmount). */
export function useDocumentTitle({ title }: { title: string | undefined }): void {
  useEffect(() => {
    if (!title) return;
    const previous = document.title;
    document.title = title;
    return () => {
      document.title = previous;
    };
  }, [title]);
}
