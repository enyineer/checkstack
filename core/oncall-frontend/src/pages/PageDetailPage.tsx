import React from "react";
import { Link, useParams } from "react-router";
import {
  readyData,
  useBreadcrumbLabel,
  usePluginClient,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import { catalogRoutes } from "@checkstack/catalog-common";
import { incidentRoutes } from "@checkstack/incident-common";
import { problemsRoutes } from "@checkstack/problems-common";
import { oncallRoutes, type Page } from "@checkstack/oncall-common";
import {
  Card,
  EmptyState,
  FactList,
  LoadingSpinner,
  PageLayout,
  QueryBoundary,
  SectionCard,
  formatRelativeTime,
  useDateFormatters,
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

const Facts: React.FC<{ page: Page }> = ({ page }) => {
  const now = useNow();
  const { dateTime: stamp } = useDateFormatters();
  const countdown = escalationCountdown({ page, now });
  const ack = acknowledgementLine({ page });
  return (
    <Card className="p-4">
      <FactList
        layout="stacked"
        columns={3}
        facts={[
          {
            label: "System",
            value: (
              <Link
                to={resolveRoute(catalogRoutes.routes.systemDetail, {
                  systemId: page.systemId,
                })}
                className="text-link hover:underline"
              >
                {page.systemName ?? "Unknown system"}
              </Link>
            ),
          },
          !!page.problemId && {
            label: "Problem",
            value: (
              <Link
                to={resolveRoute(problemsRoutes.routes.detail, {
                  problemId: page.problemId,
                })}
                className="text-link hover:underline"
              >
                Open the problem
              </Link>
            ),
          },
          !!page.incidentId && {
            label: "Incident",
            value: (
              <Link
                to={resolveRoute(incidentRoutes.routes.detail, {
                  incidentId: page.incidentId,
                })}
                className="text-link hover:underline"
              >
                Open the incident
              </Link>
            ),
          },
          {
            label: "Escalation policy",
            value: page.policyName ?? "Schedule only",
          },
          {
            label: "Where it is",
            value: `${positionLabel({ page })}${countdown ? `. ${countdown}` : ""}`,
          },
          {
            label: "Opened",
            value: `${stamp(page.openedAt)} (${formatRelativeTime(page.openedAt)})${
              page.openedBy
                ? ` by ${page.openedBy.name ?? "an unknown person"}`
                : ""
            }`,
          },
          !!ack &&
            !!page.acknowledgedAt && {
              label: "Acknowledged",
              value: `${ack}, ${stamp(page.acknowledgedAt)}`,
            },
          !!page.resolvedAt && { label: "Resolved", value: stamp(page.resolvedAt) },
          !!page.expiredAt && { label: "Expired", value: stamp(page.expiredAt) },
        ]}
      />
    </Card>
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
  useBreadcrumbLabel({
    routeId: oncallRoutes.routes.pageDetail.id,
    label: detail?.page.title,
  });

  return (
    <PageLayout
      title={detail?.page.title ?? "Page"}
      actions={
        detail ? <PageActions page={detail.page} size="default" /> : undefined
      }
      meta={
        detail ? <PageStatusBadge status={detail.page.status} /> : undefined
      }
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
                <SectionCard title="Mirrored to">
                  <ul className="divide-y divide-border">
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
                </SectionCard>
              )}
              <SectionCard title="Timeline">
                <div className="p-4">
                  <PageTimeline events={data.events} />
                </div>
              </SectionCard>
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
