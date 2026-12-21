import React from "react";
import { Wrench } from "lucide-react";
import { preloadMarkdownHtml, StatusPill, statusKindStyles } from "@checkstack/ui";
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
  if (!data) return <NotFoundShell backHref={backHref} slug={slug} kind="Maintenance" />;

  return (
    <DetailShell slug={slug} backHref={backHref}>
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
        {formatAtRange({ from: data.startAt, to: data.endAt })}
      </p>
      {data.systems.length > 0 && (
        <p className="mt-1 text-sm text-muted-foreground">
          Affecting: {data.systems.join(", ")}
        </p>
      )}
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
