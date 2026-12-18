import React from "react";
import { Link, useParams } from "react-router";
import {
  readyData,
  usePluginClient,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import { catalogRoutes } from "@checkstack/catalog-common";
import { incidentRoutes } from "@checkstack/incident-common";
import { problemsRoutes } from "@checkstack/problems-common";
import { oncallRoutes, type Page } from "@checkstack/oncall-common";
import {
  EmptyState,
  LoadingSpinner,
  PageLayout,
  QueryBoundary,
  formatRelativeTime,
} from "@checkstack/ui";
import { OncallApi } from "../api";
import { PageActions } from "../components/PageActions";
import { PageStatusBadge } from "../components/PageStatus";
import { PageTimeline } from "../components/PageTimeline";
import { useNow } from "../hooks";
import {
  acknowledgementLine,
  describeSyncLink,
  escalationCountdown,
  positionLabel,
} from "../pages.logic";

const stamp = (at: Date): string =>
  new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(at);

const Fact: React.FC<{ label: string; children: React.ReactNode }> = ({
  label,
  children,
}) => (
  <div>
    <dt className="text-xs text-muted-foreground">{label}</dt>
    <dd className="text-sm">{children}</dd>
  </div>
);

const Facts: React.FC<{ page: Page }> = ({ page }) => {
  const now = useNow();
  const countdown = escalationCountdown({ page, now });
  const ack = acknowledgementLine({ page });
  return (
    <dl className="grid gap-4 rounded-md border border-border bg-card p-4 sm:grid-cols-2 lg:grid-cols-3">
      <Fact label="System">
        <Link
          to={resolveRoute(catalogRoutes.routes.systemDetail, {
            systemId: page.systemId,
          })}
          className="text-link hover:underline"
        >
          {page.systemName ?? "Unknown system"}
        </Link>
      </Fact>
      {page.problemId && (
        <Fact label="Problem">
          <Link
            to={resolveRoute(problemsRoutes.routes.detail, {
              problemId: page.problemId,
            })}
            className="text-link hover:underline"
          >
            Open the problem
          </Link>
        </Fact>
      )}
      {page.incidentId && (
        <Fact label="Incident">
          <Link
            to={resolveRoute(incidentRoutes.routes.detail, {
              incidentId: page.incidentId,
            })}
            className="text-link hover:underline"
          >
            Open the incident
          </Link>
        </Fact>
      )}
      <Fact label="Escalation policy">
        {page.policyName ?? "Schedule only"}
      </Fact>
      <Fact label="Where it is">
        {positionLabel({ page })}
        {countdown ? `. ${countdown}` : ""}
      </Fact>
      <Fact label="Opened">
        {stamp(page.openedAt)} ({formatRelativeTime(page.openedAt)})
        {page.openedBy
          ? ` by ${page.openedBy.name ?? page.openedBy.userId}`
          : ""}
      </Fact>
      {ack && page.acknowledgedAt && (
        <Fact label="Acknowledged">
          {ack}, {stamp(page.acknowledgedAt)}
        </Fact>
      )}
      {page.resolvedAt && (
        <Fact label="Resolved">{stamp(page.resolvedAt)}</Fact>
      )}
      {page.expiredAt && <Fact label="Expired">{stamp(page.expiredAt)}</Fact>}
    </dl>
  );
};

const PageDetailPageContent: React.FC = () => {
  const { pageId } = useParams<{ pageId: string }>();
  const client = usePluginClient(OncallApi);
  const read = client.getPage.useGatedQuery(
    { pageId: pageId ?? "" },
    { refetchInterval: 15_000, placeholderData: (previous) => previous },
  );
  const detail = readyData(read) ?? null;
  const backHref = resolveRoute(oncallRoutes.routes.pages);

  return (
    <PageLayout
      title={detail?.page.title ?? "Page"}
      subtitle="On-call page"
      actions={
        detail ? <PageActions page={detail.page} size="default" /> : undefined
      }
      meta={
        detail ? <PageStatusBadge status={detail.page.status} /> : undefined
      }
      breadcrumbs={[{ label: "Pages", to: backHref }]}
    >
      <QueryBoundary
        query={read}
        resource="page"
        loading={
          <div className="flex justify-center p-12">
            <LoadingSpinner />
          </div>
        }
      >
        {(data) =>
          data ? (
            <div className="space-y-6">
              <Facts page={data.page} />
              {data.syncLinks.length > 0 && (
                <section
                  aria-labelledby="page-sync-heading"
                  className="space-y-3"
                >
                  <h2
                    id="page-sync-heading"
                    className="text-base font-semibold"
                  >
                    Mirrored to
                  </h2>
                  <ul className="divide-y divide-border rounded-md border border-border bg-card">
                    {data.syncLinks.map((link) => (
                      <li
                        key={link.targetId}
                        className="flex flex-wrap items-center gap-x-4 gap-y-1 p-3 text-sm"
                      >
                        <span className="font-medium">
                          {link.providerLabel} ({link.targetName})
                        </span>
                        <span
                          className={
                            link.state === "failed"
                              ? "text-destructive"
                              : "text-muted-foreground"
                          }
                        >
                          {describeSyncLink({ link })}
                        </span>
                        {link.url && (
                          <a
                            href={link.url}
                            target="_blank"
                            rel="noreferrer noopener"
                            className="text-link hover:underline"
                          >
                            Open there
                          </a>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              <section
                aria-labelledby="page-timeline-heading"
                className="space-y-3"
              >
                <h2
                  id="page-timeline-heading"
                  className="text-base font-semibold"
                >
                  Timeline
                </h2>
                <div className="rounded-md border border-border bg-card p-4">
                  <PageTimeline events={data.events} />
                </div>
              </section>
            </div>
          ) : (
            <EmptyState
              title="Page not found"
              description="It may have been removed, or you cannot read its system."
            />
          )
        }
      </QueryBoundary>
    </PageLayout>
  );
};

export const PageDetailPage = wrapInSuspense(PageDetailPageContent);
