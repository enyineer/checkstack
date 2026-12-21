import React, { useMemo } from "react";
import { Link, useNavigate } from "react-router";
import { Edit2, ListOrdered, Plus, Trash } from "lucide-react";
import {
  accessApiRef,
  readyData,
  useApi,
  usePluginClient,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import { countLabel, resolveRoute } from "@checkstack/common";
import {
  oncallAccess,
  oncallResourceTypes,
  oncallRoutes,
  type EscalationPolicy,
} from "@checkstack/oncall-common";
import {
  Button,
  DataTable,
  EmptyState,
  ListEmptyState,
  LoadingSpinner,
  PageLayout,
  QueryBoundary,
  RowAction,
  RowActions,
  useConfirm,
  type DataTableColumn,
} from "@checkstack/ui";
import { OncallApi } from "../api";

const PoliciesPageContent: React.FC = () => {
  const client = usePluginClient(OncallApi);
  const accessApi = useApi(accessApiRef);
  const navigate = useNavigate();
  const confirm = useConfirm();

  const { allowed: canCreate } = accessApi.useProcedureAccess(
    OncallApi.contract.createPolicy,
  );
  const read = client.listPolicies.useGatedQuery();
  const policies = useMemo(() => readyData(read) ?? [], [read]);
  const { canAccess } = accessApi.useResourceAccess({
    accessRule: oncallAccess.policy.manage,
    objectType: oncallResourceTypes.policy,
    resourceIds: policies.map((p) => p.id),
  });

  const remove = client.deletePolicy.useMutation({
    toast: { ok: "Policy deleted", fail: "Failed to delete the policy" },
  });
  const requestDelete = async (policy: EscalationPolicy) => {
    const ok = await confirm({
      title: "Delete escalation policy",
      description: `Delete "${policy.name}"? Systems, groups and teams that use it keep their schedule and fall back to one level. This cannot be undone.`,
      confirmLabel: "Delete",
      variant: "danger",
    });
    if (ok) remove.mutate({ id: policy.id });
  };

  const createHref = resolveRoute(oncallRoutes.routes.policyCreate);
  const editHref = (id: string) =>
    resolveRoute(oncallRoutes.routes.policyEdit, { policyId: id });

  const rowActions = (policy: EscalationPolicy) =>
    canAccess(policy.id) ? (
      <RowActions>
        <RowAction
          icon={Edit2}
          label={`Edit ${policy.name}`}
          onClick={() => void navigate(editHref(policy.id))}
        />
        <RowAction
          icon={Trash}
          label={`Delete ${policy.name}`}
          tone="destructive"
          onClick={() => void requestDelete(policy)}
        />
      </RowActions>
    ) : null;

  const columns: DataTableColumn<EscalationPolicy>[] = [
    {
      id: "name",
      header: "Policy",
      sortValue: (p) => p.name,
      searchValue: (p) => p.name,
      cell: (p) => (
        <Link to={editHref(p.id)} className="font-medium hover:underline">
          {p.name}
        </Link>
      ),
    },
    {
      id: "levels",
      header: "Levels",
      sortValue: (p) => p.levels.length,
      cell: (p) => (
        <span className="text-sm">
          {p.levels.length} {p.levels.length === 1 ? "level" : "levels"}
          {p.repeatCount > 0
            ? `, repeated ${p.repeatCount === 1 ? "once" : countLabel({ count: p.repeatCount, singular: "time" })}`
            : ""}
        </span>
      ),
    },
    { id: "actions", header: "", width: "6rem", cell: rowActions },
  ];

  const listEmpty = read.state === "ready" && policies.length === 0;

  return (
    <PageLayout
      title="Escalation policies"
      subtitle="Who is reached, in which order, when nobody answers"
      actions={
        canCreate && !listEmpty ? (
          <Button onClick={() => void navigate(createHref)}>
            <Plus className="mr-2 h-4 w-4" />
            New policy
          </Button>
        ) : undefined
      }
    >
      <QueryBoundary
        query={read}
        resource="escalation policies"
        loading={
          <div className="flex justify-center p-12">
            <LoadingSpinner />
          </div>
        }
      >
        {() => (
          <DataTable
            data={policies}
            searchable={policies.length > 0}
            columns={columns}
            getRowId={(p) => p.id}
            searchPlaceholder="Search policies..."
            emptyState={
              <EmptyState
                icon={<ListOrdered className="size-10" />}
                title="No escalation policies yet"
                description="A policy lists levels: first the person on call, then a second schedule or a team after a wait, and so on. Attach it together with a schedule to a system, group or team."
                actions={
                  canCreate ? (
                    <Button
                      onClick={() => void navigate(createHref)}
                    >
                      <Plus className="mr-2 h-4 w-4" />
                      New policy
                    </Button>
                  ) : undefined
                }
              />
            }
            noResultsState={
              <ListEmptyState
                resource="policies"
                description="No policies match your search."
              />
            }
            renderMobileCard={(p) => (
              <div className="rounded-md border border-border bg-card p-3">
                <Link
                  to={editHref(p.id)}
                  className="font-medium hover:underline"
                >
                  {p.name}
                </Link>
                <div className="mt-2">{rowActions(p)}</div>
              </div>
            )}
          />
        )}
      </QueryBoundary>
    </PageLayout>
  );
};

export const PoliciesPage = wrapInSuspense(PoliciesPageContent);
