import { useMemo, useState } from "react";
import { Send } from "lucide-react";
import {
  Button,
  cn,
  DataTable,
  type ListColumns,
  StatTile,
  timeColumn,
  LoadingSkeleton,
  QueryErrorState,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  EmptyState,
  StatusBadge,
  FormGrid,
  FormRow,
  FormGridAction,
  NoValue,
} from "@checkstack/ui";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  NotificationApi,
  deliveryAttemptToKind,
} from "@checkstack/notification-common";
import type { DeliveryAttempt } from "@checkstack/notification-common";
import { summarizeDeliveryAttempts } from "../components/notificationDisplay.logic";
import {
  ATTEMPT_PAGE_SIZE,
  buildAttemptsQuery,
  buildChannelNameLookup,
  DEFAULT_ATTEMPT_FILTERS,
  emptyStateCopy,
  formatAttemptDuration,
  hasActiveFilters,
  RANGE_LABEL,
  type AttemptFilters,
  type AttemptRangeFilter,
  type AttemptStatusFilter,
} from "../components/deliveryAttemptsFilter.logic";

const PAGE_SIZE = ATTEMPT_PAGE_SIZE;
const ERROR_MESSAGE_MAX = 120;

/**
 * Truncate a sanitized error message to keep the table column tidy.
 * The full message is still available on hover via `title`.
 */
const truncate = (value: string, max: number): string =>
  value.length > max ? `${value.slice(0, max - 1)}…` : value;

const AttemptStatus = ({ status }: { status: DeliveryAttempt["status"] }) => (
  <StatusBadge
    size="sm"
    status={deliveryAttemptToKind({ status })}
    label={status === "success" ? "Success" : "Failure"}
  />
);

/**
 * Admin-only visibility surface for per-channel notification delivery
 * attempts. Shows the most recent attempts (newest first); failures
 * expose the silent-failure mode the dispatch loop swallowed pre-v1.
 *
 * Scope is intentionally minimal — no filter chips, charts, or
 * exports. Retries are deferred to v1.1; this is visibility only.
 */
/** Settings > Notification routing > Delivery attempts. */
export const DeliveryAttemptsSection = () => {
  const notificationClient = usePluginClient(NotificationApi);
  const [page, setPage] = useState(0);
  // Filters are applied server-side before paging. `anchor` fixes "now" for
  // the relative time range, so paging does not shift the window; it is
  // refreshed whenever a filter changes.
  const [filters, setFilters] = useState<AttemptFilters>(DEFAULT_ATTEMPT_FILTERS);
  const [anchor, setAnchor] = useState(() => new Date());
  const changeFilters = (patch: Partial<AttemptFilters>) => {
    setFilters((current) => ({ ...current, ...patch }));
    setAnchor(new Date());
    setPage(0);
  };

  // Channel names and the filter's options: without them the raw ids show.
  const strategiesData = readyData(notificationClient.getDeliveryStrategies.useGatedQuery({}));
  const strategies = useMemo(() => strategiesData ?? [], [strategiesData]);

  const query = useMemo(
    () => buildAttemptsQuery({ filters, page, now: anchor }),
    [filters, page, anchor],
  );
  const attemptsRead = notificationClient.getDeliveryAttempts.useGatedQuery(query);
  // Summary and table only render below for a READY read.
  const data = readyData(attemptsRead);

  const attempts = data?.items ?? [];
  const total = data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  // Prefer the server's exact counts across every page; fall back to the
  // visible page only for an older backend that does not send them.
  const pageSummary = summarizeDeliveryAttempts({ attempts });
  const successes = data?.statusCounts?.success ?? pageSummary.successes;
  const failures = data?.statusCounts?.failure ?? pageSummary.failures;
  const channelName = useMemo(
    () => buildChannelNameLookup({ strategies }),
    [strategies],
  );

  const columns: ListColumns<DeliveryAttempt> = {
    status: {
      sortValue: (attempt) => attempt.status,
      cell: (attempt) => <AttemptStatus status={attempt.status} />,
    },
    name: {
      id: "strategy",
      nameOf: "Channel",
      text: (attempt) => channelName(attempt.strategyQualifiedId),
    },
    facts: [
      {
        id: "duration",
        header: "Duration",
        priority: "medium",
        card: true,
        width: "7rem",
        numeric: true,
        sortValue: (attempt) => attempt.durationMs,
        cell: (attempt) => (
          <span className="text-muted-foreground">
            {formatAttemptDuration({ durationMs: attempt.durationMs })}
          </span>
        ),
      },
      {
        id: "error",
        header: "Error",
        priority: "low",
        card: true,
        width: "20rem",
        cell: (attempt) => (
          <span
            className="text-xs text-muted-foreground"
            title={attempt.errorMessage ?? undefined}
          >
            {attempt.errorMessage ? (
              truncate(attempt.errorMessage, ERROR_MESSAGE_MAX)
            ) : (
              <NoValue />
            )}
          </span>
        ),
      },
      timeColumn<DeliveryAttempt>({
        id: "attemptedAt",
        header: "Attempted",
        mode: "datetime",
        width: "11rem",
        value: (attempt) => attempt.attemptedAt,
      }),
    ],
  };

  // No client-side `isAdmin` gate: the `getDeliveryAttempts` procedure
  // is locked behind `notificationAccess.admin` at the contract layer
  // (see `core/notification-common/src/rpc-contract.ts`). A caller
  // without the `notification:manage` access rule receives FORBIDDEN
  // from the server, which we render below via the standard
  // error-state branch. The nav entry is hidden cosmetically by the
  // existing access check on `NotificationSettingsPage` — security is
  // enforced by the contract, not the UI.
  return (
    <div id="section-attempts" className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Every attempt to deliver a notification to an outside channel. Filter
        by channel, outcome and time to find channels that are failing.
      </p>

      <FormGrid columns={4} className="rounded-lg border border-border bg-card p-[var(--d-pad)]">
        <FormRow label="Channel">
          <Select
            value={filters.channel}
            onValueChange={(channel) => {
              changeFilters({ channel });
            }}
          >
            <SelectTrigger className="w-52">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Any channel</SelectItem>
              {strategies.map((strategy) => (
                <SelectItem key={strategy.qualifiedId} value={strategy.qualifiedId}>
                  {strategy.displayName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormRow>
        <FormRow label="Status">
          <Select
            value={filters.status}
            onValueChange={(status) => {
              changeFilters({ status: status as AttemptStatusFilter });
            }}
          >
            <SelectTrigger className="w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Any status</SelectItem>
              <SelectItem value="failure">Failures</SelectItem>
              <SelectItem value="success">Successes</SelectItem>
            </SelectContent>
          </Select>
        </FormRow>
        <FormRow label="Time range">
          <Select
            value={filters.range}
            onValueChange={(range) => {
              changeFilters({ range: range as AttemptRangeFilter });
            }}
          >
            <SelectTrigger className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(RANGE_LABEL) as AttemptRangeFilter[]).map((range) => (
                <SelectItem key={range} value={range}>
                  {RANGE_LABEL[range]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormRow>
        {hasActiveFilters({ filters }) && (
        <FormGridAction>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              changeFilters(DEFAULT_ATTEMPT_FILTERS);
            }}
          >
            Clear filters
          </Button>
        </FormGridAction>
        )}
        {data && (
        <FormGridAction>
          <p className="ml-auto text-xs text-muted-foreground">
            {total} attempt{total === 1 ? "" : "s"}
          </p>
        </FormGridAction>
        )}

      </FormGrid>

      {attemptsRead.state === "denied" || attemptsRead.state === "idle" ? null : attemptsRead.state ===
        "loading" ? (
        <LoadingSkeleton kind="table" />
      ) : attemptsRead.state === "error" ? (
        <QueryErrorState
          error={attemptsRead.error}
          onRetry={() => void attemptsRead.refetch()}
          resource="delivery attempts"
        />
      ) : attempts.length === 0 ? (
        <EmptyState
          icon={<Send className="h-12 w-12" />}
          title={emptyStateCopy({ filters }).title}
          description={emptyStateCopy({ filters }).description}
        />
      ) : (
        <>
          {/* Number-led summary: this page exists to surface failures, so
                lead with the failure/success counts on the current page. */}
          <div className="grid grid-cols-2 gap-3">
            <StatTile
              label="Failures"
              value={failures}
              tone={failures > 0 ? "danger" : "neutral"}
            />
            <StatTile label="Successes" value={successes} />
          </div>

          <DataTable
            noun={{ singular: "delivery", plural: "deliveries" }}
            data={attempts}
            columns={columns}
            getRowId={(attempt) => attempt.id}
            searchable={false}
            getRowProps={(attempt) => ({
              className: cn(
                "transition-colors hover:bg-surface-inset",
                attempt.status !== "success" && "bg-surface-inset",
              ),
            })}
          />
        </>
      )}

      {total > PAGE_SIZE && (
        <div className="flex items-center justify-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={page === 0}
            onClick={() => {
              setPage((p) => Math.max(0, p - 1));
            }}
          >
            Previous
          </Button>
          <span className="text-sm text-muted-foreground">
            Page {page + 1} of {pageCount}
          </span>
          <Button
            variant="secondary"
            size="sm"
            disabled={(page + 1) * PAGE_SIZE >= total}
            onClick={() => {
              setPage((p) => p + 1);
            }}
          >
            Next
          </Button>
        </div>
      )}
    </div>
  );
};
