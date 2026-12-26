import React from "react";
import { useNavigate } from "react-router";
import {
  PageLayout,
  Button,
  EmptyState,
  DataTable,
  type ListColumns,
  QueryBoundary,
  useConfirm,
  useCopyToClipboard,
  standaloneLinkClass,
  cn,
} from "@checkstack/ui";
import { Globe, Plus, ExternalLink, Copy } from "lucide-react";
import {
  emptyStateTitle,
  readyData,
  usePluginClient,
  useApi,
  accessApiRef,
} from "@checkstack/frontend-api";
import { resolveRoute, doneText } from "@checkstack/common";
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
    toast: { ok: doneText({ thing: "Status page", done: "deleted" }), fail: "Could not delete the status page" },
  });
  const requestDelete = async (id: string) => {
    const confirmed = await confirm.confirmDelete({
      type: "status page",
      name: pages.find((page) => page.id === id)?.title ?? "this status page",
      loses: "Visitors will see a not found page.",
    });
    if (confirmed) deleteMutation.mutate({ id });
  };

  const publicHref = (page: StatusPageSummary) =>
    resolveRoute(statusPublicRoutes.routes.page, { slug: page.slug });
  const { copy: copyAddressText } = useCopyToClipboard({ noun: "Address" });
  const fullAddress = (page: StatusPageSummary) =>
    statusPageAddress({
      origin: globalThis.location?.origin ?? "",
      path: publicHref(page),
    });
  const copyAddress = (page: StatusPageSummary) => {
    void copyAddressText(fullAddress(page));
  };
  const builderHref = (page: StatusPageSummary) =>
    resolveRoute(statusPageRoutes.routes.builder, { id: page.id });

  const columns: ListColumns<StatusPageSummary> = {
    status: {
      id: "state",
      sortValue: (page) => (page.published ? 0 : 1),
      // Lifecycle word, deliberately uncolored.
      value: (page) => ({
        status: "neutral",
        word: page.published ? "Published" : "Draft",
      }),
    },
    name: {
      id: "title",
      text: (page) => page.title,
      to: (page) => (canAccess(page.id) ? builderHref(page) : undefined),
    },
    facts: [
      {
        id: "visibility",
        header: "Visibility",
        priority: "medium",
        card: true,
        width: "9rem",
        sortValue: (page) => page.visibility,
        cell: (page) =>
          page.visibility === "authenticated" ? "Signed-in users" : "Public",
      },
      {
        id: "url",
        header: "Address",
        priority: "low",
        card: true,
        width: "18rem",
        searchValue: (page) => `${page.slug} ${fullAddress(page)}`,
        cell: (page) =>
          page.published ? (
            <a
              href={publicHref(page)}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(standaloneLinkClass, "[overflow-wrap:anywhere]")}
            >
              {fullAddress(page)}
              <ExternalLink aria-hidden className="ml-1 inline size-3.5 align-text-bottom" />
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          ) : (
            <span className="[overflow-wrap:anywhere]">{fullAddress(page)}</span>
          ),
      },
    ],
    actions: (page) => {
      const copy = {
        label: "Copy address",
        icon: Copy,
        onClick: () => copyAddress(page),
      } as const;
      const open = page.published
        ? ([
            {
              label: "Open public page",
              icon: ExternalLink,
              onClick: () => {
                window.open(publicHref(page), "_blank");
              },
            },
          ] as const)
        : [];
      if (!canAccess(page.id)) {
        return { primary: copy, more: open };
      }
      return {
        primary: { kind: "edit", to: builderHref(page) },
        more: [
          copy,
          ...open,
          { kind: "delete", onClick: () => void requestDelete(page.id) },
        ],
      };
    },
  };

  return (
    <PageLayout
      title="Status pages"
      subtitle="Public and internal pages built from health, incident and maintenance blocks."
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
        kind="table"
      >
        {(data) => (
        <DataTable
          noun={{ singular: "status page", plural: "status pages" }}
          data={data.pages}
          columns={columns}
          getRowId={(page) => page.id}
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
        />
        )}
      </QueryBoundary>
    </PageLayout>
  );
};
