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
  QueryErrorState,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  useToast,
  toastSuccess,
  toastError,
  ConfirmationModal,
} from "@checkstack/ui";
import { Plus, ExternalLink, Trash2, Pencil } from "lucide-react";
import {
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
  const toast = useToast();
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

  const listQuery = client.listStatusPages.useQuery({});
  const { data, isLoading, isError } = listQuery;
  const pages = data?.pages ?? [];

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
  const [deleteId, setDeleteId] = useState<string | null>(null);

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
    onSuccess: () => {
      toastSuccess(toast, "Status page deleted");
      setDeleteId(null);
    },
    onError: (e) => toastError(toast, "Couldn't delete status page", e),
  });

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
          onClick={() => setDeleteId(page.id)}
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
      headClassName: "w-32",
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
      {isLoading ? (
        <div className="flex justify-center py-12">
          <LoadingSpinner />
        </div>
      ) : isError ? (
        <QueryErrorState
          error={listQuery.error}
          onRetry={() => listQuery.refetch()}
          resource="status pages"
        />
      ) : (
        <DataTable
          data={pages}
          columns={columns}
          getRowId={(page) => page.id}
          searchPlaceholder="Search status pages..."
          emptyState={
            <EmptyState
              title="No status pages yet"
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
            <Button variant="outline" onClick={() => setCreating(false)}>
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

      <ConfirmationModal
        isOpen={deleteId !== null}
        onClose={() => setDeleteId(null)}
        title="Delete status page?"
        message="This permanently deletes the page and unpublishes it."
        confirmText="Delete"
        variant="danger"
        isLoading={deleteMutation.isPending}
        onConfirm={() => deleteId && deleteMutation.mutate({ id: deleteId })}
      />
    </PageLayout>
  );
};
