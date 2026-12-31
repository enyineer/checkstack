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
  formatAtRange,
  useDocumentTitle,
  usePublicMentions,
} from "@checkstack/status-page-frontend/public-kit";
import {
  MAINTENANCE_STATUS_PRESENTER,
  maintenanceStatusKind,
  maintenanceStatusLabel,
} from "./public-status";

// Updates and descriptions may embed HTML: fetch its parser while the page's
// data loads, so the first render is already final.
preloadMarkdownHtml();

/**
 * The public maintenance DETAIL page. Renders ENTIRELY from the single
 * public-safe endpoint `getPublishedMaintenance`, which returns the same
 * field-allow-listed DTO the status-page widget emits and is GATED to the item
 * being surfaced by the page's published widgets. Contributed through
 * `PublicEventDetailSlot`.
 */
export const PublicMaintenanceDetailView: React.FC<PublicEventDetailContext> = ({
  slug,
  id,
  backHref,
  buildDetailHref,
}) => {
  const client = usePluginClient(StatusPageApi);
  const read = client.getPublishedMaintenance.useGatedQuery({ slug, id });
  const data = readyData(read) ?? undefined;
  // Same page scope as the status page itself (see the incident page).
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
  if (!data) return <NotFoundShell {...at} kind="Maintenance" />;

  return (
    <DetailShell {...at}>
      <DetailHeading
        kind="Scheduled maintenance"
        title={data.title}
        badges={
          // Maintenance carries no severity, so its LIFECYCLE gets the hue -
          // one colored dimension per row (see `StatusBadge`).
          <StatusBadge
            status={maintenanceStatusKind(data.status)}
            size="sm"
            label={maintenanceStatusLabel(data.status)}
          />
        }
      >
        <p>{formatAtRange({ from: data.startAt, to: data.endAt })}</p>
        <AffectedSystems systems={data.systems} />
      </DetailHeading>
      {/* What the maintenance involves. */}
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
