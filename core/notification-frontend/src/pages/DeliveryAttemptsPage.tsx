import { useState } from "react";
import { Send } from "lucide-react";
import {
  Button,
  Card,
  cn,
  DataTable,
  type DataTableColumn,
  Alert,
  LoadingSpinner,
  EmptyState,
  KpiValue,
  StatusBadge,
} from "@checkstack/ui";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  NotificationApi,
  deliveryAttemptToKind,
} from "@checkstack/notification-common";
import type { DeliveryAttempt } from "@checkstack/notification-common";
import { extractErrorMessage } from "@checkstack/common";
import { summarizeDeliveryAttempts } from "../components/notificationDisplay.logic";

const PAGE_SIZE = 25;
const ERROR_MESSAGE_MAX = 120;

/**
 * Truncate a sanitised error message to keep the table column tidy.
 * The full message is still available on hover via `title`.
 */
const truncate = (value: string, max: number): string =>
  value.length > max ? `${value.slice(0, max - 1)}…` : value;

/**
 * Format an attempt timestamp as local-time with a relative hint.
 * Mirrors `NotificationsPage`'s `formatDate` voice without depending
 * on it (a tiny helper, not worth a shared util yet).
 */
const formatAttemptedAt = (raw: Date | string): string => {
  const d = new Date(raw);
  return d.toLocaleString();
};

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

  const { data, isLoading, isError, error, refetch } =
    notificationClient.getDeliveryAttempts.useQuery({
      limit: PAGE_SIZE,
      offset: page * PAGE_SIZE,
    });

  const attempts = data?.items ?? [];
  const total = data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const { successes, failures } = summarizeDeliveryAttempts({ attempts });

  const columns: DataTableColumn<DeliveryAttempt>[] = [
    {
      id: "attemptedAt",
      header: "Attempted at",
      sortValue: (attempt) => new Date(attempt.attemptedAt).getTime(),
      cellClassName: "whitespace-nowrap",
      cell: (attempt) => formatAttemptedAt(attempt.attemptedAt),
    },
    {
      id: "strategy",
      header: "Strategy",
      sortValue: (attempt) => attempt.strategyQualifiedId,
      cellClassName: "font-mono text-xs",
      cell: (attempt) => attempt.strategyQualifiedId,
    },
    {
      id: "status",
      header: "Status",
      sortValue: (attempt) => attempt.status,
      cell: (attempt) => <AttemptStatus status={attempt.status} />,
    },
    {
      id: "duration",
      header: "Duration",
      sortValue: (attempt) => attempt.durationMs,
      cellClassName: "whitespace-nowrap text-muted-foreground",
      cell: (attempt) => `${attempt.durationMs}ms`,
    },
    {
      id: "error",
      header: "Error",
      cellClassName: "max-w-md text-xs text-muted-foreground",
      cell: (attempt) => (
        <span title={attempt.errorMessage ?? undefined}>
          {attempt.errorMessage
            ? truncate(attempt.errorMessage, ERROR_MESSAGE_MAX)
            : "-"}
        </span>
      ),
    },
  ];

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
        Per-channel outcomes from the external notification dispatch loop.
        Failures are surfaced here so silent delivery breakage (misconfigured
        webhooks, dead channels) becomes actionable. Retries are not implemented
        yet - this is visibility only.
      </p>

      {isLoading ? (
        <Card className="p-8">
          <div className="flex justify-center">
            <LoadingSpinner size="md" />
          </div>
        </Card>
      ) : isError ? (
        <Alert variant="error">
          <div className="flex items-center justify-between gap-4">
            <span>
              Failed to load delivery attempts:{" "}
              {extractErrorMessage(error, "Unknown error")}
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void refetch();
              }}
            >
              Retry
            </Button>
          </div>
        </Alert>
      ) : attempts.length === 0 ? (
        <EmptyState
          icon={<Send className="h-12 w-12" />}
          title="No delivery attempts yet"
          description="Once notifications are dispatched via an external channel, each attempt will appear here."
        />
      ) : (
        <>
          {/* Number-led summary: this page exists to surface failures, so
                lead with the failure/success counts on the current page. */}
          <div className="grid grid-cols-2 gap-3 rounded-lg border border-border bg-card p-[var(--d-pad)] sm:max-w-md">
            <div>
              <KpiValue
                value={failures}
                status={failures > 0 ? "down" : undefined}
              />
              <p className="mt-1 text-xs text-muted-foreground">failures</p>
            </div>
            <div>
              <KpiValue value={successes} />
              <p className="mt-1 text-xs text-muted-foreground">successes</p>
            </div>
          </div>

          <DataTable
            data={attempts}
            columns={columns}
            getRowId={(attempt) => attempt.id}
            searchable={false}
            getRowProps={(attempt) => ({
              className: cn(
                "transition-colors hover:bg-surface-inset",
                attempt.status !== "success" && "bg-status-down/5",
              ),
            })}
            renderMobileCard={(attempt) => {
              const isFailure = attempt.status !== "success";
              return (
                <Card
                  className={cn(
                    "relative overflow-hidden p-3",
                    isFailure && "border-status-down",
                  )}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-mono text-xs break-all">
                        {attempt.strategyQualifiedId}
                      </span>
                      <AttemptStatus status={attempt.status} />
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      {formatAttemptedAt(attempt.attemptedAt)} -{" "}
                      {attempt.durationMs}ms
                    </div>
                    {attempt.errorMessage && (
                      <div
                        className="mt-1 text-xs text-muted-foreground"
                        title={attempt.errorMessage}
                      >
                        {truncate(attempt.errorMessage, ERROR_MESSAGE_MAX)}
                      </div>
                    )}
                  </div>
                </Card>
              );
            }}
          />
        </>
      )}

      {total > PAGE_SIZE && (
        <div className="flex items-center justify-center gap-2">
          <Button
            variant="outline"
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
            variant="outline"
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
