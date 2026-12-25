import React from "react";
import { preloadMarkdownHtml, StatusBadge } from "@checkstack/ui";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  StatusPageApi,
  type PublicEventDetailContext,
} from "@checkstack/status-page-common";
import {
  AffectedSystems,
  Description,
  DetailHeading,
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
import { publicSeverityLabel } from "../utils/badges.logic";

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

  const at = { slug, backHref };
  if (read.state === "loading") return <LoadingShell {...at} />;
  if (read.state === "error") {
    return <ErrorShell {...at} onRetry={() => void read.refetch()} />;
  }
  // Denied (published pages switched off for anonymous) or no such item.
  if (!data) return <NotFoundShell {...at} kind="Incident" />;

  return (
    <DetailShell {...at}>
      <DetailHeading
        kind="Incident"
        title={data.title}
        badges={
          <>
            {/* Same two pills as the status page's incident block: severity owns
                the hue, the lifecycle is a neutral word (one colored dimension). */}
            <StatusBadge
              status={severityStatus(data.severity)}
              size="sm"
              label={publicSeverityLabel(data)}
            />
            <StatusBadge status="neutral" size="sm" label={incidentStatusLabel(data.status)} />
          </>
        }
      >
        <p>Started {formatAt(data.startedAt)}</p>
        {data.resolvedAt && <p>Resolved {formatAt(data.resolvedAt)}</p>}
        <AffectedSystems systems={data.systems} />
      </DetailHeading>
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
