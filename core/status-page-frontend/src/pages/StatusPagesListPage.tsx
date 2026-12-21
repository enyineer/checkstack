import React from "react";
import { Link, useNavigate } from "react-router";
import {
  PageLayout,
  Button,
  EmptyState,
  DataTable,
  type DataTableColumn,
  ListEmptyState,
  RowActions,
  RowAction,
  LoadingSpinner,
  QueryBoundary,
  useConfirm,
  useToast,
} from "@checkstack/ui";
import { Globe, Plus, ExternalLink, Trash, Pencil, Copy } from "lucide-react";
import {
  emptyStateTitle,
  readyData,
  usePluginClient,
  useApi,
  accessApiRef,
} from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import {
  StatusPageApi,
  statusPageAccess,
  statusPageRoutes,
  statusPublicRoutes,
  statusPageResourceTypes,
  type StatusPageSummary,
} from "@checkstack/status-page-common";
import { statusPageAddress } from "./status-page-address.logic";

export const StatusPagesListPage: React.FC = () => {
  const client = usePluginClient(StatusPageApi);
  const navigate = useNavigate();
  const accessApi = useApi(accessApiRef);
  // Gate the create button on the platform create primitive (global-manage
  // holders and team-scoped creators both pass automatically).
  const { allowed: canCreate } = accessApi.useProcedureAccess(
    StatusPageApi.contract.createStatusPage,
  );

  const listQuery = client.listStatusPages.useGatedQuery({});
  // Only feeds the per-row access lookup; the table below renders the read's
  // error / denied states before any empty state.
  const pages = readyData(listQuery)?.pages ?? [];

  // Per-resource gate: a user may manage a specific page via a team grant on
  // that object even without the global rule (global-manage users pass
  // automatically). Gates each card's Edit / Delete action.
  const { canAccess } = accessApi.useResourceAccess({
    accessRule: statusPageAccess.page.manage,
    objectType: statusPageResourceTypes.page,
    resourceIds: pages.map((p) => p.id),
  });

  const confirm = useConfirm();

  const deleteMutation = client.deleteStatusPage.useMutation({
    toast: { ok: "Status page deleted", fail: "Couldn't delete status page" },
  });
  const requestDelete = async (id: string) => {
    const confirmed = await confirm({
      title: "Delete status page?",
      description: "This permanently deletes the page and unpublishes it.",
      confirmLabel: "Delete",
      variant: "danger",
    });
    if (confirmed) deleteMutation.mutate({ id });
  };

  const publicHref = (page: StatusPageSummary) =>
    resolveRoute(statusPublicRoutes.routes.page, { slug: page.slug });
  const toast = useToast();
  const fullAddress = (page: StatusPageSummary) =>
    statusPageAddress({
      origin: globalThis.location?.origin ?? "",
      path: publicHref(page),
    });
  const copyAddress = (page: StatusPageSummary) => {
    void navigator.clipboard
      .writeText(fullAddress(page))
      .then(() => toast.success("Address copied"))
      .catch(() => toast.error("Could not copy the address"));
  };
  const builderHref = (page: StatusPageSummary) =>
    resolveRoute(statusPageRoutes.routes.builder, { id: page.id });

  const rowActions = (page: StatusPageSummary) => (
    <RowActions>
      <RowAction
        icon={Copy}
        label={`Copy address of ${page.title}`}
        onClick={() => copyAddress(page)}
      />
      {page.published && (
        <RowAction
          icon={ExternalLink}
          label={`Open public page ${page.title}`}
          onClick={() => window.open(publicHref(page), "_blank")}
        />
      )}
      {canAccess(page.id) && (
        <RowAction
          icon={Pencil}
          label={`Edit ${page.title}`}
          onClick={() => navigate(builderHref(page))}
        />
      )}
      {canAccess(page.id) && (
        <RowAction
          icon={Trash}
          label={`Delete ${page.title}`}
          tone="destructive"
          onClick={() => void requestDelete(page.id)}
        />
      )}
    </RowActions>
  );

  const columns: DataTableColumn<StatusPageSummary>[] = [
    {
      id: "title",
      header: "Page",
      sortValue: (page) => page.title,
      searchValue: (page) => `${page.title} ${page.slug}`,
      cell: (page) =>
        canAccess(page.id) ? (
          <Link
            to={builderHref(page)}
            className="font-medium text-foreground hover:underline"
          >
            {page.title}
          </Link>
        ) : (
          <span className="font-medium">{page.title}</span>
        ),
    },
    {
      id: "state",
      header: "State",
      sortValue: (page) => (page.published ? 0 : 1),
      cellClassName: "text-sm",
      // Lifecycle word, deliberately uncoloured.
      cell: (page) => (page.published ? "Published" : "Draft"),
    },
    {
      id: "visibility",
      header: "Visibility",
      sortValue: (page) => page.visibility,
      cellClassName: "text-sm text-muted-foreground",
      cell: (page) =>
        page.visibility === "authenticated" ? "Signed-in users" : "Public",
    },
    {
      id: "url",
      header: "Address",
      cellClassName: "text-sm text-muted-foreground",
      cell: (page) =>
        page.published ? (
          <a
            href={publicHref(page)}
            target="_blank"
            rel="noopener noreferrer"
            className="text-link hover:underline break-all"
          >
            {fullAddress(page)}
          </a>
        ) : (
          <span className="break-all">{fullAddress(page)}</span>
        ),
    },
    {
      id: "actions",
      header: "",
      width: "8rem",
      cell: rowActions,
    },
  ];

  return (
    <PageLayout
      title="Status pages"
      subtitle="Public and internal pages built from health, incident and maintenance blocks"
      createAction={
        canCreate ? (
          <Button
            onClick={() => navigate(resolveRoute(statusPageRoutes.routes.create))}
          >
            <Plus className="mr-1.5 h-4 w-4" /> New status page
          </Button>
        ) : undefined
      }
    >
      <QueryBoundary
        query={listQuery}
        resource="status pages"
        loading={
          <div className="flex justify-center py-12">
            <LoadingSpinner />
          </div>
        }
      >
        {(data) => (
        <DataTable
          data={data.pages}
          columns={columns}
          getRowId={(page) => page.id}
          searchable={data.pages.length > 0}
          searchPlaceholder="Search status pages..."
          emptyState={
            <EmptyState
              // Team-filtered list: an empty result is "none you can see".
              title={emptyStateTitle({
                resource: "status pages",
                scope: listQuery.state === "ready" ? listQuery.scope : "all",
              })}
              icon={<Globe className="h-10 w-10" />}
              description="Build a public page from health, incident and maintenance blocks."
              ownsCreateAction
              actions={
                canCreate ? (
                  <Button
                    onClick={() =>
                      navigate(resolveRoute(statusPageRoutes.routes.create))
                    }
                  >
                    <Plus className="mr-1.5 h-4 w-4" /> New status page
                  </Button>
                ) : undefined
              }
            />
          }
          noResultsState={
            <ListEmptyState
              resource="status pages"
              description="No status pages match your search."
            />
          }
          renderMobileCard={(page) => (
            <div className="rounded-md border border-border bg-card p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-medium">{page.title}</span>
                <span className="text-sm">
                  {page.published ? "Published" : "Draft"}
                </span>
              </div>
              <p className="mt-1 break-all text-xs text-muted-foreground">
                {fullAddress(page)}
              </p>
              <div className="mt-3">{rowActions(page)}</div>
            </div>
          )}
        />
        )}
      </QueryBoundary>
    </PageLayout>
  );
};
