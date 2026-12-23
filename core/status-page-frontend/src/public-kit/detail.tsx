import React, { useEffect } from "react";
import { FileQuestion } from "lucide-react";
import {
  BackLink as UiBackLink,
  EmptyState,
  ErrorDetailsProvider,
  LoadingSpinner,
  MarkdownBlock,
  QueryErrorState,
  StillLoading,
  type MentionResolver,
} from "@checkstack/ui";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { StatusPageApi } from "@checkstack/status-page-common";
import { brandColorStyle } from "../utils/brandColorStyle";

/**
 * Layout pieces of a public DETAIL page (one incident, one maintenance, ...).
 * The owning plugin contributes the page through `PublicEventDetailSlot`; these
 * keep every kind's page visually and behaviourally the same (back link, shell,
 * loading / error / not-found states, document title).
 */

export const PublicBackLink: React.FC<{ href: string }> = ({ href }) => (
  <UiBackLink asChild className="mb-6">
    <a href={href}>Back to status page</a>
  </UiBackLink>
);

/**
 * The shell of a detail page. With the page's `slug` (and the `backHref` of
 * its status page) it keeps the status page's identity on the detail view: the
 * page's logo and name lead the page and its brand color styles the links, so
 * a visitor who followed an incident link still knows whose status page this
 * is. The page read is the same one the status page itself makes, so it is
 * already cached; while it loads (or if it fails) the shell simply has no
 * header.
 */
export const DetailShell: React.FC<{
  children: React.ReactNode;
  slug?: string;
  backHref?: string;
}> = ({ children, slug, backHref }) => {
  const client = usePluginClient(StatusPageApi);
  const read = client.getPublishedStatusPage.useGatedQuery(
    { slug: slug ?? "" },
    { enabled: Boolean(slug) },
  );
  const page = slug ? readyData(read) : undefined;
  const style: React.CSSProperties & Record<string, string> = brandColorStyle({
    ...(page?.theme.brandColorHsl === undefined
      ? {}
      : { brandColorHsl: page.theme.brandColorHsl }),
  });
  return (
    <div style={style} className="min-h-dvh bg-background text-foreground">
      <div className="mx-auto w-full max-w-3xl px-4 pb-16 pt-10 sm:px-6">
        {page && (
          <a
            href={backHref}
            className="mb-6 flex items-center gap-3 text-foreground hover:opacity-80"
          >
            {page.theme.logoUrl && (
              <img
                src={page.theme.logoUrl}
                alt=""
                className="h-8 max-w-[160px] object-contain"
              />
            )}
            <span className="text-lg font-semibold tracking-tight">
              {page.title}
            </span>
          </a>
        )}
        {children}
      </div>
    </div>
  );
};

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

/** The one loading frame of a public page; it says so when it takes long. */
export const PublicLoading: React.FC = () => (
  <div className="space-y-3">
    <LoadingSpinner />
    <StillLoading />
  </div>
);

export const LoadingShell: React.FC = () => (
  <div className="flex min-h-dvh items-center justify-center bg-background">
    <PublicLoading />
  </div>
);

/**
 * A read that failed on a public page, whatever the reason: one neutral
 * sentence and "Try again". Never the raw text, not even for a signed-in
 * person who opens the page inside the app.
 */
export const PublicReadError: React.FC<{
  error: Error;
  onRetry: () => void;
}> = ({ error, onRetry }) => (
  <ErrorDetailsProvider show={false}>
    <QueryErrorState
      error={error}
      onRetry={onRetry}
      title="This status page is not available right now."
      className="max-w-md"
    />
  </ErrorDetailsProvider>
);

/** A read that failed is not "not found": say so, with a retry. */
export const ErrorShell: React.FC<{
  backHref: string;
  slug?: string;
  error: Error;
  onRetry: () => void;
}> = ({ backHref, slug, error, onRetry }) => (
  <DetailShell backHref={backHref} {...(slug ? { slug } : {})}>
    <PublicBackLink href={backHref} />
    <PublicReadError error={error} onRetry={onRetry} />
  </DetailShell>
);

export const NotFoundShell: React.FC<{
  backHref: string;
  slug?: string;
  kind: string;
}> = ({ backHref, slug, kind }) => (
  <DetailShell backHref={backHref} {...(slug ? { slug } : {})}>
    <PublicBackLink href={backHref} />
    <EmptyState
      icon={<FileQuestion className="h-12 w-12" />}
      title={`${kind} not found`}
      description="This item does not exist or is not shown on this status page."
    />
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
