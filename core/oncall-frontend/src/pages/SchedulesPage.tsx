import React, { useMemo } from "react";
import { formatTimeZone } from "../time-zone-label";
import { Link, useNavigate } from "react-router";
import { Edit2, PhoneCall, Plus, Trash } from "lucide-react";
import {
  accessApiRef,
  readyData,
  useApi,
  usePluginClient,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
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
    toast: { ok: "Schedule deleted", fail: "Failed to delete the schedule" },
  });
  const requestDelete = async (schedule: ScheduleSummary) => {
    const ok = await confirm({
      title: "Delete schedule",
      description: `Delete "${schedule.name}"? Systems, groups and teams attached to it have nobody on call afterwards, and escalation levels that name it lose that target. This cannot be undone.`,
      confirmLabel: "Delete",
      variant: "danger",
    });
    if (ok) remove.mutate({ id: schedule.id });
  };

  const createHref = resolveRoute(oncallRoutes.routes.scheduleCreate);
  const editHref = (id: string) =>
    resolveRoute(oncallRoutes.routes.scheduleEdit, { scheduleId: id });

  const rowActions = (schedule: ScheduleSummary) =>
    canAccess(schedule.id) ? (
      <RowActions>
        <RowAction
          icon={Edit2}
          label={`Edit ${schedule.name}`}
          onClick={() => void navigate(editHref(schedule.id))}
        />
        <RowAction
          icon={Trash}
          label={`Delete ${schedule.name}`}
          tone="destructive"
          onClick={() => void requestDelete(schedule)}
        />
      </RowActions>
    ) : null;

  const columns: DataTableColumn<ScheduleSummary>[] = [
    {
      id: "name",
      header: "Schedule",
      sortValue: (s) => s.name,
      searchValue: (s) => s.name,
      cell: (s) => (
        <Link to={editHref(s.id)} className="font-medium hover:underline">
          {s.name}
        </Link>
      ),
    },
    {
      id: "zone",
      header: "Time zone",
      sortValue: (s) => s.timeZone,
      cell: (s) => <span className="text-sm">{formatTimeZone({ timeZone: s.timeZone })}</span>,
    },
    {
      id: "source",
      header: "Rotation",
      cell: (s) =>
        s.providerId === NATIVE_PROVIDER ? (
          <span className="text-sm">
            {s.layerCount} {s.layerCount === 1 ? "layer" : "layers"}
          </span>
        ) : (
          <span className="text-sm text-muted-foreground">
            Mirrors {providerLabel({ providerId: s.providerId, providers })}
          </span>
        ),
    },
    { id: "actions", header: "", width: "6rem", cell: rowActions },
  ];

  const listEmpty = read.state === "ready" && schedules.length === 0;

  return (
    <PageLayout
      title="On-call"
      subtitle="Who answers for your systems, and when"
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
            data={schedules}
            searchable={schedules.length > 0}
            columns={columns}
            getRowId={(s) => s.id}
            searchPlaceholder="Search schedules..."
            emptyState={
              <EmptyState
                icon={<PhoneCall className="size-10" />}
                title="No on-call schedules yet"
                description="A schedule says who is on call and when: a rotation of people, optional business-hours windows and overrides for swaps. Attach it to a system, a group or a team and their pages show who to reach."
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
            noResultsState={
              <ListEmptyState
                resource="schedules"
                description="No schedules match your search."
              />
            }
            renderMobileCard={(s) => (
              <div className="rounded-md border border-border bg-card p-3">
                <Link
                  to={editHref(s.id)}
                  className="font-medium hover:underline"
                >
                  {s.name}
                </Link>
                <div className="mt-1 text-xs text-muted-foreground">
                  {formatTimeZone({ timeZone: s.timeZone })}
                  {" - "}
                  {s.providerId === NATIVE_PROVIDER
                    ? `${s.layerCount} ${s.layerCount === 1 ? "layer" : "layers"}`
                    : `Mirrors ${providerLabel({ providerId: s.providerId, providers })}`}
                </div>
                <div className="mt-2">{rowActions(s)}</div>
              </div>
            )}
          />
        )}
      </QueryBoundary>
      <p className="text-sm text-muted-foreground">
        Escalation policies decide who is reached next when nobody answers:{" "}
        <Link
          to={resolveRoute(oncallRoutes.routes.policies)}
          className="underline underline-offset-2"
        >
          manage escalation policies
        </Link>
        .
      </p>
    </PageLayout>
  );
};

export const SchedulesPage = wrapInSuspense(SchedulesPageContent);
