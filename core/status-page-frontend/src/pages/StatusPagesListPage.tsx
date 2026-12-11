import React, { useState } from "react";
import { Link, useNavigate } from "react-router";
import {
  PageLayout,
  Button,
  Input,
  Label,
  EmptyState,
  DataTable,
  type DataTableColumn,
  ListEmptyState,
  RowActions,
  RowAction,
  LoadingSpinner,
  QueryBoundary,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  useConfirm,
} from "@checkstack/ui";
import { Plus, ExternalLink, Trash2, Pencil } from "lucide-react";
import {
  emptyStateTitle,
  readyData,
  usePluginClient,
  useApi,
  accessApiRef,
} from "@checkstack/frontend-api";
import { resolveRoute, extractErrorMessage } from "@checkstack/common";
import {
  StatusPageApi,
  statusPageAccess,
  statusPageRoutes,
  statusPublicRoutes,
  statusPageResourceTypes,
  type StatusPageSummary,
} from "@checkstack/status-page-common";
import { TeamOwnershipPicker } from "@checkstack/auth-frontend";
import { slugify } from "../utils/slugify";

export const StatusPagesListPage: React.FC = () => {
  const client = usePluginClient(StatusPageApi);
  const navigate = useNavigate();
  const accessApi = useApi(accessApiRef);
  // `allowGlobal` on the ownership picker needs the true global-manage grant,
  // so keep the raw access check for it.
  const { allowed: canCreateGlobal } = accessApi.useAccess(
    statusPageAccess.page.manage,
  );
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

  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  // The slug auto-follows the title UNTIL the user edits the slug themselves.
  const [slugEdited, setSlugEdited] = useState(false);
  const [teamId, setTeamId] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const confirm = useConfirm();

  const createMutation = client.createStatusPage.useMutation({
    onSuccess: (page) => {
      setCreating(false);
      setTitle("");
      setSlug("");
      setSlugEdited(false);
      navigate(resolveRoute(statusPageRoutes.routes.builder, { id: page.id }));
    },
    onError: (e) => setCreateError(extractErrorMessage(e, "Couldn't create page")),
  });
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
  const builderHref = (page: StatusPageSummary) =>
    resolveRoute(statusPageRoutes.routes.builder, { id: page.id });

  const rowActions = (page: StatusPageSummary) => (
    <RowActions>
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
          icon={Trash2}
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
      cellClassName: "font-mono text-sm text-muted-foreground",
      cell: (page) => publicHref(page),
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
      subtitle="Public and internal pages built from health, incident and maintenance widgets"
      actions={
        canCreate ? (
          <Button
            onClick={() => {
              setTitle("");
              setSlug("");
              setSlugEdited(false);
              setTeamId(null);
              setCreateError(null);
              setCreating(true);
            }}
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
          searchPlaceholder="Search status pages..."
          emptyState={
            <EmptyState
              // Team-filtered list: an empty result is "none you can see".
              title={emptyStateTitle({
                resource: "status pages",
                scope: listQuery.state === "ready" ? listQuery.scope : "all",
              })}
              description="Build a public page from health, incident and maintenance widgets."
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
              <p className="mt-1 font-mono text-xs text-muted-foreground">
                {publicHref(page)}
              </p>
              <div className="mt-3">{rowActions(page)}</div>
            </div>
          )}
        />
        )}
      </QueryBoundary>

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New status page</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label>Title</Label>
              <Input
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (!slugEdited) setSlug(slugify(e.target.value));
                }}
                placeholder="Acme Status"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Slug</Label>
              <Input
                value={slug}
                onChange={(e) => {
                  setSlugEdited(true);
                  setSlug(slugify(e.target.value));
                }}
                placeholder="acme"
              />
              <p className="text-xs text-muted-foreground">
                Public URL: /statuspage/view/{slug || "your-slug"}
              </p>
            </div>
            <TeamOwnershipPicker
              value={teamId}
              onChange={setTeamId}
              allowGlobal={canCreateGlobal}
            />
            {createError && (
              <p className="text-sm text-destructive">{createError}</p>
            )}
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setCreating(false)}>
              Cancel
            </Button>
            <Button
              disabled={!title || !slug || createMutation.isPending}
              onClick={() => {
                setCreateError(null);
                createMutation.mutate({
                  title,
                  slug,
                  ...(teamId ? { teamId } : {}),
                });
              }}
            >
              Create
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageLayout>
  );
};
