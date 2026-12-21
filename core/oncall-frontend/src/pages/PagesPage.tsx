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
  EmptyState,
  ListEmptyState,
  LoadingSpinner,
  PageLayout,
  QueryBoundary,
  SegmentedControl,
  formatRelativeTime,
  type DataTableColumn,
} from "@checkstack/ui";
import { OncallApi } from "../api";
import { PageActions } from "../components/PageActions";
import { PageStatusBadge } from "../components/PageStatus";
import { useNow } from "../hooks";
import {
  PAGES_VIEW_OPTIONS,
  acknowledgementLine,
  escalationCountdown,
  positionLabel,
  type PagesView,
} from "../pages.logic";

const REFRESH_MS = 20_000;

export const pageHref = (pageId: string): string =>
  resolveRoute(oncallRoutes.routes.pageDetail, { pageId });

const PagesPageContent: React.FC = () => {
  const client = usePluginClient(OncallApi);
  const [view, setView] = useState<PagesView>("active");
  const now = useNow();
  const read = client.listPages.useGatedQuery(
    { filter: view, limit: 100 },
    { refetchInterval: REFRESH_MS, placeholderData: (previous) => previous },
  );
  const pages = useMemo(() => readyData(read) ?? [], [read]);
  // The next step on a fresh instance: a page only opens for a system that
  // has an escalation policy, so offer to set one up when none exists.
  // false-all-clear-safe: only decides whether the empty state also offers a policy link; a failed read just omits it.
  const policiesRead = client.listPolicies.useGatedQuery();
  const noPolicies = readyData(policiesRead)?.length === 0;
  const accessApi = useApi(accessApiRef);
  const { allowed: canCreatePolicy } = accessApi.useProcedureAccess(
    OncallApi.contract.createPolicy,
  );

  const columns: DataTableColumn<Page>[] = [
    {
      id: "title",
      header: "Page",
      sortValue: (p) => p.title,
      searchValue: (p) => `${p.title} ${p.systemName ?? ""}`,
      cell: (p) => (
        <div className="min-w-0">
          <Link to={pageHref(p.id)} className="font-medium hover:underline">
            {p.title}
          </Link>
          <div className="text-xs text-muted-foreground">
            {p.systemName ? (
              <Link
                to={resolveRoute(catalogRoutes.routes.systemDetail, {
                  systemId: p.systemId,
                })}
                className="hover:underline"
              >
                {p.systemName}
              </Link>
            ) : (
              "Unknown system"
            )}
          </div>
        </div>
      ),
    },
    {
      id: "status",
      header: "Status",
      sortValue: (p) => p.status,
      cell: (p) => (
        <div className="space-y-0.5">
          <PageStatusBadge status={p.status} />
          {p.status === "open" && (
            <div className="whitespace-nowrap text-xs text-muted-foreground">
              {positionLabel({ page: p })}
              {escalationCountdown({ page: p, now })
                ? `. ${escalationCountdown({ page: p, now })}`
                : ""}
            </div>
          )}
        </div>
      ),
    },
    {
      id: "answered",
      header: "Answered",
      cell: (p) => (
        <span className="text-sm text-muted-foreground">
          {acknowledgementLine({ page: p }) ?? "-"}
        </span>
      ),
    },
    {
      id: "opened",
      header: "Opened",
      sortValue: (p) => p.openedAt.getTime(),
      cell: (p) => (
        <span className="whitespace-nowrap text-sm">
          {formatRelativeTime(p.openedAt)}
          {p.openedBy && (
            <span className="text-muted-foreground">
              {" "}
              by {p.openedBy.name ?? "an unknown person"}
            </span>
          )}
        </span>
      ),
    },
    {
      id: "actions",
      header: "",
      width: "16rem",
      cell: (p) => <PageActions page={p} />,
    },
  ];

  return (
    <PageLayout
      title="On-call pages"
      subtitle="On-call alerts that must be acknowledged, and who was reached"
      actions={
        <SegmentedControl
          ariaLabel="Pages to show"
          options={PAGES_VIEW_OPTIONS}
          value={view}
          onValueChange={setView}
        />
      }
    >
      <QueryBoundary
        query={read}
        resource="pages"
        loading={
          <div className="flex justify-center p-12">
            <LoadingSpinner />
          </div>
        }
      >
        {() => (
          <DataTable
            data={pages}
            searchable={pages.length > 0}
            columns={columns}
            getRowId={(p) => p.id}
            searchPlaceholder="Search pages..."
            emptyState={
              <EmptyState
                icon={<BellRing className="size-10" />}
                title={
                  view === "active"
                    ? "No active pages"
                    : "No resolved or expired pages yet"
                }
                description={
                  view === "active"
                    ? noPolicies
                      ? "A page alerts the person on call and escalates until somebody acknowledges. Pages open when a problem hits a system that has an escalation policy, so set one up first."
                      : "A page opens when a problem hits a system with an escalation policy, or when someone uses the Page on-call button. It escalates until somebody acknowledges."
                    : "Pages stay here after they are resolved or nobody answered."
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
            noResultsState={
              <ListEmptyState
                resource="pages"
                description="No pages match your search."
              />
            }
            renderMobileCard={(p) => (
              <div className="space-y-2 rounded-md border border-border bg-card p-3">
                <Link
                  to={pageHref(p.id)}
                  className="font-medium hover:underline"
                >
                  {p.title}
                </Link>
                <div className="text-xs text-muted-foreground">
                  {p.systemName ?? "Unknown system"} ·{" "}
                  {formatRelativeTime(p.openedAt)}
                </div>
                <PageStatusBadge status={p.status} />
                {p.status === "open" && (
                  <div className="text-xs text-muted-foreground">
                    {positionLabel({ page: p })}
                    {escalationCountdown({ page: p, now })
                      ? `. ${escalationCountdown({ page: p, now })}`
                      : ""}
                  </div>
                )}
                <PageActions page={p} />
              </div>
            )}
          />
        )}
      </QueryBoundary>
    </PageLayout>
  );
};

export const PagesPage = wrapInSuspense(PagesPageContent);
