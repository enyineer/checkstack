import React, { useMemo, useState } from "react";
import { Link } from "react-router";
import { BellRing } from "lucide-react";
import {
  accessApiRef,
  readyData,
  useApi,
  usePluginClient,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import { catalogRoutes } from "@checkstack/catalog-common";
import { oncallRoutes, type Page } from "@checkstack/oncall-common";
import {
  Button,
  DataTable,
  DateTimeText,
  EmptyState,
  standaloneLinkClass,
  PageLayout,
  QueryBoundary,
  type ListColumns,
  useNow,
  NoValue,
} from "@checkstack/ui";
import { OncallApi } from "../api";
import { PageActions } from "../components/PageActions";
import { PageStatusBadge } from "../components/PageStatus";
import {
  PAGES_VIEW_OPTIONS,
  escalationLine,
  handledBy,
  openFirst,
  stepPlanOf,
  stepPlans,
  type PagesView,
} from "../pages.logic";

const REFRESH_MS = 20_000;

export const pageHref = (pageId: string): string =>
  resolveRoute(oncallRoutes.routes.pageDetail, { pageId });

const PagesPageContent: React.FC = () => {
  const client = usePluginClient(OncallApi);
  const [view, setView] = useState<PagesView>("active");
  const now = useNow({ intervalMs: 15_000 });
  const read = client.listPages.useGatedQuery(
    { filter: view, limit: 100 },
    { refetchInterval: REFRESH_MS, keepPrevious: true },
  );
  const pages = useMemo(
    () => openFirst({ pages: readyData(read) ?? [] }),
    [read],
  );
  // How many steps each policy has ("Step 2 of 3"), and the next step on a
  // fresh instance: an alert only opens by itself for a system that has an
  // escalation policy, so offer to set one up when none exists.
  // false-all-clear-safe: without it a row says "Step 2" and the empty state omits the policy link.
  const policiesRead = client.listPolicies.useGatedQuery();
  const plans = useMemo(
    () => stepPlans({ policies: readyData(policiesRead) ?? [] }),
    [policiesRead],
  );
  const noPolicies = readyData(policiesRead)?.length === 0;
  const accessApi = useApi(accessApiRef);
  const { allowed: canCreatePolicy } = accessApi.useProcedureAccess(
    OncallApi.contract.createPolicy,
  );

  const columns: ListColumns<Page> = {
    status: {
      sortValue: (p) => p.status,
      width: "11rem",
      cell: (p) => (
        <div className="space-y-0.5">
          <PageStatusBadge status={p.status} />
          {p.status === "open" && (
            <div className="text-xs text-muted-foreground">
              {escalationLine({
                page: p,
                now,
                plan: stepPlanOf({ page: p, plans }),
              })}
            </div>
          )}
        </div>
      ),
    },
    name: { id: "title", text: (p) => p.title, to: (p) => pageHref(p.id), width: "14rem" },
    facts: [
      {
        id: "system",
        header: "System",
        priority: "medium",
        card: true,
        width: "8rem",
        sortValue: (p) => p.systemName,
        searchValue: (p) => p.systemName ?? "",
        cell: (p) =>
          p.systemName ? (
            <Link
              to={resolveRoute(catalogRoutes.routes.systemDetail, { systemId: p.systemId })}
              className={standaloneLinkClass}
            >
              {p.systemName}
            </Link>
          ) : (
            <NoValue word="Unknown system" />
          ),
      },
      {
        id: "answered",
        header: "Handled by",
        priority: "medium",
        card: true,
        width: "12rem",
        cell: (p) => handledBy({ page: p }) ?? <NoValue word="Nobody" />,
      },
      {
        id: "opened",
        header: "Opened",
        priority: "medium",
        card: true,
        width: "8rem",
        sortValue: (p) => p.openedAt.getTime(),
        cell: (p) => (
          <>
            <DateTimeText value={p.openedAt} />
            {p.openedBy && (
              <span className="text-muted-foreground">
                {" "}
                by {p.openedBy.name ?? "an unknown person"}
              </span>
            )}
          </>
        ),
      },
    ],
    actions: (p) => ({ controls: <PageActions page={p} /> }),
  };

  return (
    <PageLayout
      title="On-call alerts"
      subtitle="What is alerting now, and who is handling it."
    >
      <QueryBoundary
        query={read}
        resource="on-call alerts"
        kind="table"
      >
        {() => (
          <DataTable
            noun={{ singular: "on-call alert", plural: "on-call alerts" }}
            data={pages}
            view={{
              ariaLabel: "On-call alerts to show",
              options: PAGES_VIEW_OPTIONS,
              value: view,
              onValueChange: setView,
            }}
            columns={columns}
            getRowId={(p) => p.id}
            emptyState={
              <EmptyState
                icon={<BellRing className="size-10" />}
                title={
                  view === "active"
                    ? "No open on-call alerts"
                    : "No ended on-call alerts yet"
                }
                description={
                  view === "active"
                    ? noPolicies
                      ? "An on-call alert notifies the person on call, then the next one, until somebody acknowledges. It opens when a problem hits a system that has an escalation policy, so set one up first."
                      : "One opens when a problem hits a system with an escalation policy, or when somebody alerts the people on call by hand. It moves from step to step until somebody acknowledges."
                    : "On-call alerts stay here after they are resolved or nobody answered."
                }
                {...(view === "active" && noPolicies && canCreatePolicy
                  ? {
                      actions: (
                        <Button asChild size="sm">
                          <Link to={resolveRoute(oncallRoutes.routes.policyCreate)}>
                            Set up an escalation policy
                          </Link>
                        </Button>
                      ),
                    }
                  : {})}
              />
            }
          />
        )}
      </QueryBoundary>
    </PageLayout>
  );
};

export const PagesPage = wrapInSuspense(PagesPageContent);
