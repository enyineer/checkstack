import React, { useEffect } from "react";
import { ArrowLeft, FileQuestion } from "lucide-react";
import {
  EmptyState,
  LoadingSpinner,
  MarkdownBlock,
  QueryErrorState,
  type MentionResolver,
} from "@checkstack/ui";

/**
 * Layout pieces of a public DETAIL page (one incident, one maintenance, ...).
 * The owning plugin contributes the page through `PublicEventDetailSlot`; these
 * keep every kind's page visually and behaviourally the same (back link, shell,
 * loading / error / not-found states, document title).
 */

export const BackLink: React.FC<{ href: string }> = ({ href }) => (
  <a
    href={href}
    className="mb-6 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
  >
    <ArrowLeft className="size-4" />
    Back to status page
  </a>
);

export const DetailShell: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => (
  <div className="min-h-dvh bg-background text-foreground">
    <div className="mx-auto w-full max-w-3xl px-4 pb-16 pt-14 sm:px-6">
      {children}
    </div>
  </div>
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

export const LoadingShell: React.FC = () => (
  <div className="flex min-h-dvh items-center justify-center bg-background">
    <LoadingSpinner />
  </div>
);

/** A read that failed is not "not found": say so, with a retry. */
export const ErrorShell: React.FC<{
  backHref: string;
  error: Error;
  onRetry: () => void;
}> = ({ backHref, error, onRetry }) => (
  <DetailShell>
    <BackLink href={backHref} />
    <QueryErrorState error={error} onRetry={onRetry} />
  </DetailShell>
);

export const NotFoundShell: React.FC<{ backHref: string; kind: string }> = ({
  backHref,
  kind,
}) => (
  <DetailShell>
    <BackLink href={backHref} />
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
