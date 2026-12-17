import React, { useEffect } from "react";
import { useParams } from "react-router";
import {
  EmptyState,
  LoadingSpinner,
  MarkdownBlock,
  preloadMarkdownHtml,
  QueryErrorState,
  StatusPill,
  statusKindStyles,
  type MentionResolver,
} from "@checkstack/ui";
import { ArrowLeft, FileQuestion, Wrench } from "lucide-react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  StatusPageApi,
  statusPublicRoutes,
} from "@checkstack/status-page-common";
import { resolveRoute } from "@checkstack/common";
import type { BuildDetailHref } from "../renderers";
import { usePublicMentions } from "../use-public-mentions";
import { buildInAppDetailHref } from "../public-detail-href";
import { severityStatus } from "../utils/severityStatus";
import { formatAt } from "../utils/formatAt";
import {
  maintenanceStatusLabel,
  maintenanceStatusKind,
} from "../utils/maintenanceStatusKind";
import {
  incidentStatusLabel,
  incidentStatusKind,
} from "../utils/incidentStatusKind";
import {
  UpdatesTimeline,
  INCIDENT_STATUS_PRESENTER,
  MAINTENANCE_STATUS_PRESENTER,
} from "../components/UpdatesTimeline";

// Updates and descriptions may embed HTML: fetch its parser while the page's
// data loads, so the first render is already final.
preloadMarkdownHtml();

/**
 * Public incident / maintenance DETAIL pages. Each renders ENTIRELY from a
 * single public-safe endpoint (`getPublishedIncident` / `getPublishedMaintenance`)
 * which returns the same field-allow-listed DTO the status-page widgets emit and
 * is GATED to the item being surfaced by the page's published widgets (no
 * enumeration, no `createdBy` leak). Driven by `slug` (the page) + `id` (the
 * item), plus a `backHref` for the "back to status page" link.
 */

const BackLink: React.FC<{ href: string }> = ({ href }) => (
  <a
    href={href}
    className="mb-6 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
  >
    <ArrowLeft className="size-4" />
    Back to status page
  </a>
);

const DetailShell: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="min-h-screen bg-background text-foreground">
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
const Description: React.FC<{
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

const LoadingShell: React.FC = () => (
  <div className="flex min-h-screen items-center justify-center bg-background">
    <LoadingSpinner />
  </div>
);

/** A read that failed is not "not found": say so, with a retry. */
const ErrorShell: React.FC<{
  backHref: string;
  error: Error;
  onRetry: () => void;
}> = ({ backHref, error, onRetry }) => (
  <DetailShell>
    <BackLink href={backHref} />
    <QueryErrorState error={error} onRetry={onRetry} />
  </DetailShell>
);

const NotFoundShell: React.FC<{ backHref: string; kind: string }> = ({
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

export const PublicIncidentDetailView: React.FC<{
  slug: string;
  id: string;
  backHref: string;
  /**
   * Builds hrefs for mentions pointing at OTHER items on this page. The
   * custom-domain bundle passes its own (the page lives at the host root
   * there); the in-app wrapper below uses the shared admin-origin builder.
   */
  buildDetailHref?: BuildDetailHref;
}> = ({ slug, id, backHref, buildDetailHref }) => {
  const client = usePluginClient(StatusPageApi);
  const read = client.getPublishedIncident.useGatedQuery({ slug, id });
  const data = readyData(read) ?? undefined;
  // Same page scope as the status page itself: a `#` reference in this
  // incident's description or updates links only to another item the SAME page
  // publishes.
  const resolveMention = usePublicMentions({
    slug,
    content: data,
    buildDetailHref: buildDetailHref ?? buildInAppDetailHref({ slug }),
  });

  useEffect(() => {
    if (!data?.title) return;
    const previous = document.title;
    document.title = data.title;
    return () => {
      document.title = previous;
    };
  }, [data?.title]);

  if (read.state === "loading") return <LoadingShell />;
  if (read.state === "error") {
    return (
      <ErrorShell
        backHref={backHref}
        error={read.error}
        onRetry={() => void read.refetch()}
      />
    );
  }
  // Denied (published pages switched off for anonymous) or no such item.
  if (!data) return <NotFoundShell backHref={backHref} kind="Incident" />;

  return (
    <DetailShell>
      <BackLink href={backHref} />
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-bold tracking-tight">{data.title}</h1>
        <StatusPill
          status={severityStatus(data.severity)}
          size="sm"
          className="capitalize"
        >
          {data.severityLabel ?? data.severity}
        </StatusPill>
        {/* The lifecycle status, COLOURED by its status (was a neutral grey
            pill) so a reader can see the incident's current stage at a glance. */}
        <StatusPill status={incidentStatusKind(data.status)} size="sm">
          {incidentStatusLabel(data.status)}
        </StatusPill>
      </div>
      <p className="mt-2 text-sm tabular-nums text-muted-foreground">
        Started {formatAt(data.startedAt)}
        {data.resolvedAt ? ` - resolved ${formatAt(data.resolvedAt)}` : ""}
      </p>
      {data.systems.length > 0 && (
        <p className="mt-1 text-sm text-muted-foreground">
          Affected: {data.systems.join(", ")}
        </p>
      )}
      <Description
        description={data.description}
        resolveMention={resolveMention}
      />
      <UpdatesTimeline
        updates={data.updates}
        status={INCIDENT_STATUS_PRESENTER}
        fallbackStatus={severityStatus(data.severity)}
        resolveMention={resolveMention}
        className="mt-5"
      />
    </DetailShell>
  );
};

export const PublicMaintenanceDetailView: React.FC<{
  slug: string;
  id: string;
  backHref: string;
  /** See PublicIncidentDetailView. */
  buildDetailHref?: BuildDetailHref;
}> = ({ slug, id, backHref, buildDetailHref }) => {
  const client = usePluginClient(StatusPageApi);
  const read = client.getPublishedMaintenance.useGatedQuery({ slug, id });
  const data = readyData(read) ?? undefined;
  // See PublicIncidentDetailView.
  const resolveMention = usePublicMentions({
    slug,
    content: data,
    buildDetailHref: buildDetailHref ?? buildInAppDetailHref({ slug }),
  });

  useEffect(() => {
    if (!data?.title) return;
    const previous = document.title;
    document.title = data.title;
    return () => {
      document.title = previous;
    };
  }, [data?.title]);

  if (read.state === "loading") return <LoadingShell />;
  if (read.state === "error") {
    return (
      <ErrorShell
        backHref={backHref}
        error={read.error}
        onRetry={() => void read.refetch()}
      />
    );
  }
  // Denied (published pages switched off for anonymous) or no such item.
  if (!data) return <NotFoundShell backHref={backHref} kind="Maintenance" />;

  return (
    <DetailShell>
      <BackLink href={backHref} />
      <div className="flex flex-wrap items-center gap-2">
        <Wrench
          className={`size-5 ${statusKindStyles[maintenanceStatusKind(data.status)].text}`}
        />
        <h1 className="text-2xl font-bold tracking-tight">{data.title}</h1>
        {/* Maintenance carries no severity, so its LIFECYCLE gets the hue -
            one coloured dimension per row (see `StatusPill`). */}
        <StatusPill status={maintenanceStatusKind(data.status)} size="sm">
          {maintenanceStatusLabel(data.status)}
        </StatusPill>
      </div>
      <p className="mt-2 text-sm tabular-nums text-muted-foreground">
        {formatAt(data.startAt)} - {formatAt(data.endAt)}
      </p>
      {data.systems.length > 0 && (
        <p className="mt-1 text-sm text-muted-foreground">
          Affecting: {data.systems.join(", ")}
        </p>
      )}
      {/* What the maintenance involves - previously the page showed only the
          title, window, and affected systems. */}
      <Description
        description={data.description}
        resolveMention={resolveMention}
      />
      <UpdatesTimeline
        updates={data.updates}
        status={MAINTENANCE_STATUS_PRESENTER}
        fallbackStatus={maintenanceStatusKind(data.status)}
        resolveMention={resolveMention}
        className="mt-5"
      />
    </DetailShell>
  );
};

/** In-app standalone route wrapper: reads slug+id from the URL. */
export const PublicIncidentDetailPage: React.FC = () => {
  const { slug = "", id = "" } = useParams();
  const backHref = resolveRoute(statusPublicRoutes.routes.page, { slug });
  return <PublicIncidentDetailView slug={slug} id={id} backHref={backHref} />;
};

export const PublicMaintenanceDetailPage: React.FC = () => {
  const { slug = "", id = "" } = useParams();
  const backHref = resolveRoute(statusPublicRoutes.routes.page, { slug });
  return <PublicMaintenanceDetailView slug={slug} id={id} backHref={backHref} />;
};
