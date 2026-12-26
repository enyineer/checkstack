import React from "react";
import { Link, useParams } from "react-router";
import {
  isObjectMissing,
  readyData,
  useBreadcrumbLabel,
  usePluginClient,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import { catalogRoutes } from "@checkstack/catalog-common";
import { IncidentApi, incidentRoutes } from "@checkstack/incident-common";
import { ProblemsApi, problemsRoutes } from "@checkstack/problems-common";
import { oncallRoutes, type Page } from "@checkstack/oncall-common";
import {
  NotFound,
  Card,
  FactList,
  MetaLine,
  PageLayout,
  QueryBoundary,
  SectionCard,
  formatRelativeTime,
  useDateFormatters,
  standaloneLinkClass,
  useNow,
} from "@checkstack/ui";
import { OncallApi } from "../api";
import { PageActions } from "../components/PageActions";
import { pageStatus } from "../components/PageStatus";
import { PageTimeline } from "../components/PageTimeline";
import {
  describeSyncLink,
  escalationLine,
  handledBy,
  positionLabel,
  stepPlanOf,
  stepPlans,
  type StepPlan,
} from "../pages.logic";

/**
 * A link that carries the name of what it opens. While the name is not known
 * (or could not be read) the alert's own title stands in: an alert about a
 * problem or an incident takes its title from it. Plain text for somebody who
 * may not open the target.
 */
const NamedLink: React.FC<{
  canOpen: boolean;
  to: string;
  name: string | undefined;
  fallback: string;
}> = ({ canOpen, to, name, fallback }) =>
  canOpen ? (
    <Link to={to} className={standaloneLinkClass}>
      {name ?? fallback}
    </Link>
  ) : (
    <>{fallback}</>
  );

/** The step count and the readable policy of an alert ("Step 2 of 3"). */
function usePolicyOf({ page }: { page: Page | undefined }) {
  const client = usePluginClient(OncallApi);
  const read = client.getPolicy.useGatedQuery(
    { id: page?.policyId ?? "" },
    { enabled: !!page?.policyId },
  );
  const policy = readyData(read) ?? undefined;
  const plan = page
    ? stepPlanOf({
        page,
        plans: stepPlans({ policies: policy ? [policy] : [] }),
      })
    : undefined;
  return { policy, plan };
}

const Facts: React.FC<{
  page: Page;
  plan: StepPlan | undefined;
  canOpenPolicy: boolean;
}> = ({ page, plan, canOpenPolicy }) => {
  const now = useNow({ intervalMs: 15_000 });
  const { dateTime: stamp } = useDateFormatters();
  const problemRead = usePluginClient(ProblemsApi).getProblem.useGatedQuery(
    { id: page.problemId ?? "" },
    { enabled: !!page.problemId, retry: false },
  );
  const incidentRead = usePluginClient(IncidentApi).getIncident.useGatedQuery(
    { id: page.incidentId ?? "" },
    { enabled: !!page.incidentId, retry: false },
  );
  const handler = handledBy({ page });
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
                className={standaloneLinkClass}
              >
                {page.systemName ?? "Unknown system"}
              </Link>
            ),
          },
          !!page.problemId && {
            label: "Problem",
            value: (
              <NamedLink
                canOpen={!isObjectMissing(problemRead)}
                to={resolveRoute(problemsRoutes.routes.detail, {
                  problemId: page.problemId,
                })}
                name={readyData(problemRead)?.title}
                fallback={page.title}
              />
            ),
          },
          !!page.incidentId && {
            label: "Incident",
            value: (
              <NamedLink
                canOpen={!isObjectMissing(incidentRead)}
                to={resolveRoute(incidentRoutes.routes.detail, {
                  incidentId: page.incidentId,
                })}
                name={readyData(incidentRead)?.title}
                fallback={page.title}
              />
            ),
          },
          {
            label: "Escalation policy",
            value: page.policyId ? (
              canOpenPolicy ? (
                <Link
                  to={resolveRoute(oncallRoutes.routes.policyEdit, {
                    policyId: page.policyId,
                  })}
                  className={standaloneLinkClass}
                >
                  {page.policyName ?? "Unknown policy"}
                </Link>
              ) : (
                (page.policyName ?? "Unknown policy")
              )
            ) : (
              "None, only the people on the schedule"
            ),
          },
          {
            label: page.status === "open" ? "Current step" : "Reached",
            value:
              page.status === "open"
                ? escalationLine({ page, now, plan })
                : positionLabel({ page, plan }),
          },
          {
            label: "Opened",
            value: `${stamp(page.openedAt)} (${formatRelativeTime(page.openedAt)})${
              page.openedBy
                ? ` by ${page.openedBy.name ?? "an unknown person"}`
                : ""
            }`,
          },
          !!handler &&
            !!page.acknowledgedAt && {
              label: "Handled by",
              value: `${handler}, since ${stamp(page.acknowledgedAt)}`,
            },
          !!page.resolvedAt && { label: "Resolved", value: stamp(page.resolvedAt) },
          !!page.expiredAt && { label: "Ended without an answer", value: stamp(page.expiredAt) },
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
    { refetchInterval: 15_000, keepPrevious: true },
  );
  const detail = readyData(read) ?? null;
  const { policy, plan } = usePolicyOf({ page: detail?.page });
  const now = useNow({ intervalMs: 15_000 });
  useBreadcrumbLabel({
    routeId: oncallRoutes.routes.pageDetail.id,
    label: detail?.page.title,
  });

  if (isObjectMissing(read)) {
    return (
      <NotFound
        subject="on-call alert"
        backTo={{ label: "on-call alerts", to: resolveRoute(oncallRoutes.routes.pages) }}
      />
    );
  }

  return (
    <PageLayout
      title={detail?.page.title ?? "On-call alert"}
      loadingKind="detail"
      actions={
        detail ? <PageActions page={detail.page} size="md" /> : undefined
      }
      status={detail ? pageStatus({ status: detail.page.status }) : undefined}
      meta={
        detail ? (
          <MetaLine
            facts={[
              detail.page.systemName,
              detail.page.status === "open" &&
                escalationLine({ page: detail.page, now, plan }),
              detail.page.status === "acknowledged" &&
                `${detail.page.acknowledgedBy?.name ?? "Somebody"} is handling it`,
            ]}
          />
        ) : undefined
      }
    >
      <QueryBoundary
        query={read}
        resource="on-call alert"
        kind="detail"
      >
        {(data) =>
          data && (
            <div className="space-y-6">
              <Facts
                page={data.page}
                plan={plan}
                canOpenPolicy={policy !== undefined}
              />
              {data.syncLinks.length > 0 && (
                <SectionCard title="Sent to other tools">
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
                            className={standaloneLinkClass}
                          >
                            Open in {link.providerLabel}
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
          )
        }
      </QueryBoundary>
    </PageLayout>
  );
};

export const PageDetailPage = wrapInSuspense(PageDetailPageContent);
