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
  alertFilterSummary,
  oncallAccess,
  oncallResourceTypes,
  oncallRoutes,
  type EscalationPolicy,
} from "@checkstack/oncall-common";
import {
  Button,
  DataTable,
  EmptyState,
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
    toast: { ok: doneText({ thing: "Escalation policy", done: "deleted" }), fail: "Could not delete the escalation policy" },
  });
  const requestDelete = async (policy: EscalationPolicy) => {
    const ok = await confirm.confirmDelete({
      type: "escalation policy",
      name: policy.name,
      loses:
        "Systems, groups and teams that use it keep their schedule. If the person on call does not answer, nobody else is alerted.",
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
        header: "Steps",
        priority: "high",
        card: true,
        width: "14rem",
        sortValue: (p) => p.levels.length,
        cell: (p) =>
          `${countLabel({ count: p.levels.length, singular: "step" })}${
            p.repeatCount > 0
              ? `, repeated ${p.repeatCount === 1 ? "once" : countLabel({ count: p.repeatCount, singular: "time" })}`
              : ""
          }`,
      },
      {
        id: "alerts",
        header: "Alerts for",
        priority: "medium",
        card: true,
        width: "18rem",
        sortValue: (p) => alertFilterSummary({ filter: p }) ?? "",
        cell: (p) => alertFilterSummary({ filter: p }) ?? "Every problem",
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

  return (
    <PageLayout
      title="Escalation policies"
      subtitle="Who is alerted first, and who next when nobody answers."
      createAction={
        canCreate ? (
          <Button onClick={() => void navigate(createHref)}>
            <Plus className="mr-2 h-4 w-4" />
            New escalation policy
          </Button>
        ) : undefined
      }
    >
      <QueryBoundary
        query={read}
        resource="escalation policies"
        kind="table"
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
                description="A policy lists steps: first the person on call, then a second schedule or a team after a wait, and so on. Attach it together with a schedule to a system, group or team."
                ownsCreateAction
                actions={
                  canCreate ? (
                    <Button
                      onClick={() => void navigate(createHref)}
                    >
                      <Plus className="mr-2 h-4 w-4" />
                      New escalation policy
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
