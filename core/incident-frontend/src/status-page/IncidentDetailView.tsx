import React from "react";
import { preloadMarkdownHtml, StatusPill } from "@checkstack/ui";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  StatusPageApi,
  type PublicEventDetailContext,
} from "@checkstack/status-page-common";
import {
  BackLink,
  Description,
  DetailShell,
  ErrorShell,
  LoadingShell,
  NotFoundShell,
  UpdatesTimeline,
  formatAt,
  useDocumentTitle,
  usePublicMentions,
} from "@checkstack/status-page-frontend/public-kit";
import {
  INCIDENT_STATUS_PRESENTER,
  incidentStatusLabel,
  severityStatus,
} from "./public-status";

// Updates and descriptions may embed HTML: fetch its parser while the page's
// data loads, so the first render is already final.
preloadMarkdownHtml();

/**
 * The public incident DETAIL page. Renders ENTIRELY from the single public-safe
 * endpoint `getPublishedIncident`, which returns the same field-allow-listed
 * DTO the status-page widget emits and is GATED to the item being surfaced by
 * the page's published widgets (no enumeration, no `createdBy` leak). Driven by
 * `slug` (the page) + `id` (the incident), plus a `backHref` for the "back to
 * status page" link; contributed through `PublicEventDetailSlot`.
 */
export const PublicIncidentDetailView: React.FC<PublicEventDetailContext> = ({
  slug,
  id,
  backHref,
  buildDetailHref,
}) => {
  const client = usePluginClient(StatusPageApi);
  const read = client.getPublishedIncident.useGatedQuery({ slug, id });
  const data = readyData(read) ?? undefined;
  // Same page scope as the status page itself: a `#` reference in this
  // incident's description or updates links only to another item the SAME page
  // publishes.
  const resolveMention = usePublicMentions({
    slug,
    content: data,
    buildDetailHref,
  });

  useDocumentTitle({ title: data?.title });

  if (read.state === "loading") return <LoadingShell />;
  if (read.state === "error") {
    return (
      <ErrorShell
        backHref={backHref}
        slug={slug}
        error={read.error}
        onRetry={() => void read.refetch()}
      />
    );
  }
  // Denied (published pages switched off for anonymous) or no such item.
  if (!data) return <NotFoundShell backHref={backHref} slug={slug} kind="Incident" />;

  return (
    <DetailShell slug={slug} backHref={backHref}>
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
        {/* Same two pills as the status page's incident block: severity owns
            the hue, the lifecycle is a neutral word (one coloured dimension). */}
        <StatusPill status="neutral" size="sm">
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
