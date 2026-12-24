import React, { useMemo } from "react";
import { formatTimeZone } from "../time-zone-label";
import { Link, useNavigate } from "react-router";
import { PhoneCall, Plus } from "lucide-react";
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
  type ScheduleSummary,
} from "@checkstack/oncall-common";
import {
  Button,
  DataTable,
  EmptyState,
  LoadingSpinner,
  linkClass,
  PageLayout,
  QueryBoundary,
  useConfirm,
  type ListColumns,
} from "@checkstack/ui";
import { OncallApi } from "../api";
import { NATIVE_PROVIDER, providerLabel } from "../external-source.logic";
import { useScheduleProviders } from "../hooks";

const SchedulesPageContent: React.FC = () => {
  const client = usePluginClient(OncallApi);
  const accessApi = useApi(accessApiRef);
  const navigate = useNavigate();
  const confirm = useConfirm();

  const { allowed: canCreate } = accessApi.useProcedureAccess(
    OncallApi.contract.createSchedule,
  );
  const read = client.listSchedules.useGatedQuery();
  const providers = useScheduleProviders();
  const schedules = useMemo(() => readyData(read) ?? [], [read]);
  const { canAccess } = accessApi.useResourceAccess({
    accessRule: oncallAccess.schedule.manage,
    objectType: oncallResourceTypes.schedule,
    resourceIds: schedules.map((s) => s.id),
  });

  const remove = client.deleteSchedule.useMutation({
    toast: { ok: doneText({ thing: "Schedule", done: "deleted" }), fail: "Could not delete the schedule" },
  });
  const requestDelete = async (schedule: ScheduleSummary) => {
    const ok = await confirm.confirmDelete({
      type: "schedule",
      name: schedule.name,
      loses:
        "Systems, groups and teams attached to it have nobody on call afterwards, and escalation steps that name it lose that target.",
    });
    if (ok) remove.mutate({ id: schedule.id });
  };

  const createHref = resolveRoute(oncallRoutes.routes.scheduleCreate);
  const editHref = (id: string) =>
    resolveRoute(oncallRoutes.routes.scheduleEdit, { scheduleId: id });

  const columns: ListColumns<ScheduleSummary> = {
    name: { text: (s) => s.name, to: (s) => editHref(s.id) },
    facts: [
      {
        id: "source",
        header: "Rotation",
        priority: "high",
        card: true,
        width: "12rem",
        cell: (s) =>
          s.providerId === NATIVE_PROVIDER
            ? countLabel({ count: s.layerCount, singular: "layer" })
            : `Mirrors ${providerLabel({ providerId: s.providerId, providers })}`,
      },
      {
        id: "zone",
        header: "Time zone",
        priority: "medium",
        card: true,
        width: "14rem",
        sortValue: (s) => s.timeZone,
        cell: (s) => formatTimeZone({ timeZone: s.timeZone }),
      },
    ],
    actions: (s) =>
      canAccess(s.id)
        ? {
            primary: { kind: "edit", to: editHref(s.id) },
            more: [{ kind: "delete", onClick: () => void requestDelete(s) }],
          }
        : undefined,
  };

  const listEmpty = read.state === "ready" && schedules.length === 0;

  return (
    <PageLayout
      title="On-call"
      subtitle="Who answers for your systems, and when."
      actions={
        canCreate && !listEmpty ? (
          <Button onClick={() => void navigate(createHref)}>
            <Plus className="mr-2 h-4 w-4" />
            New schedule
          </Button>
        ) : undefined
      }
    >
      <QueryBoundary
        query={read}
        resource="schedules"
        loading={
          <div className="flex justify-center p-12">
            <LoadingSpinner />
          </div>
        }
      >
        {() => (
          <DataTable
            noun={{ singular: "on-call schedule", plural: "on-call schedules" }}
            data={schedules}
            columns={columns}
            getRowId={(s) => s.id}
            emptyState={
              <EmptyState
                icon={<PhoneCall className="size-10" />}
                title="No on-call schedules yet"
                description="A schedule says who is on call and when: a rotation of people, business-hours windows and overrides for swaps. Attach it to a system, a group or a team and their pages show who to reach."
                actions={
                  canCreate ? (
                    <Button
                      onClick={() => void navigate(createHref)}
                    >
                      <Plus className="mr-2 h-4 w-4" />
                      New schedule
                    </Button>
                  ) : undefined
                }
              />
            }
          />
        )}
      </QueryBoundary>
      <p className="text-sm text-muted-foreground">
        Escalation policies decide who is reached next when nobody answers:{" "}
        <Link
          to={resolveRoute(oncallRoutes.routes.policies)}
          className={linkClass}
        >
          manage escalation policies
        </Link>
        .
      </p>
    </PageLayout>
  );
};

export const SchedulesPage = wrapInSuspense(SchedulesPageContent);
