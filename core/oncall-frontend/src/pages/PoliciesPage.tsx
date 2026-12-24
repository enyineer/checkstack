import React, { useMemo } from "react";
import { useNavigate } from "react-router";
import { ListOrdered, Plus } from "lucide-react";
import {
  accessApiRef,
  readyData,
  useApi,
  usePluginClient,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import { countLabel, resolveRoute, doneText } from "@checkstack/common";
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
  LoadingSpinner,
  PageLayout,
  QueryBoundary,
  useConfirm,
  type ListColumns,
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
    toast: { ok: doneText({ thing: "Policy", done: "deleted" }), fail: "Could not delete the policy" },
  });
  const requestDelete = async (policy: EscalationPolicy) => {
    const ok = await confirm.confirmDelete({
      type: "escalation policy",
      name: policy.name,
      loses:
        "Systems, groups and teams that use it keep their schedule and fall back to one step.",
    });
    if (ok) remove.mutate({ id: policy.id });
  };

  const createHref = resolveRoute(oncallRoutes.routes.policyCreate);
  const editHref = (id: string) =>
    resolveRoute(oncallRoutes.routes.policyEdit, { policyId: id });

  const columns: ListColumns<EscalationPolicy> = {
    name: { text: (p) => p.name, to: (p) => editHref(p.id) },
    facts: [
      {
        id: "levels",
        header: "Levels",
        priority: "high",
        card: true,
        width: "14rem",
        sortValue: (p) => p.levels.length,
        cell: (p) =>
          `${countLabel({ count: p.levels.length, singular: "level" })}${
            p.repeatCount > 0
              ? `, repeated ${p.repeatCount === 1 ? "once" : countLabel({ count: p.repeatCount, singular: "time" })}`
              : ""
          }`,
      },
    ],
    actions: (p) =>
      canAccess(p.id)
        ? {
            primary: { kind: "edit", to: editHref(p.id) },
            more: [{ kind: "delete", onClick: () => void requestDelete(p) }],
          }
        : undefined,
  };

  const listEmpty = read.state === "ready" && policies.length === 0;

  return (
    <PageLayout
      title="Escalation policies"
      subtitle="Who is reached, in which order, when nobody answers."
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
            noun={{ singular: "escalation policy", plural: "escalation policies" }}
            data={policies}
            columns={columns}
            getRowId={(p) => p.id}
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
          />
        )}
      </QueryBoundary>
    </PageLayout>
  );
};

export const PoliciesPage = wrapInSuspense(PoliciesPageContent);
