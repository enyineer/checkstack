import { countLabel } from "@checkstack/common";
import React, { useState } from "react";
import { Check, X } from "lucide-react";
import {
  Alert,
  AlertDescription,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardHeaderRow,
  CardTitle,
  Checkbox,
  DataTable,
  type DataTableColumn,
  RowAction,
  RowActions,
  SegmentedControl,
  StatusBadge,
  useConfirm,
  DateTimeText,
  EmptyState,
  formatDateTime,
  LoadingSpinner,
  QueryBoundary,
  QueryErrorState,
  DefinitionName,
  IdText,
} from "@checkstack/ui";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  AuthApi,
  type AccountLinkRequest,
  type IdentityAuditAction,
  type LinkRequestStatus,
} from "@checkstack/auth-common";
import {
  decisionToastText,
  decidableRequestIds,
} from "./link-requests.logic";

const STATUS_PILL = {
  pending: { status: "degraded", label: "Pending" },
  approved: { status: "up", label: "Approved" },
  denied: { status: "neutral", label: "Denied" },
} as const;

const AUDIT_LABEL: Record<IdentityAuditAction, string> = {
  "email-marked-verified": "Marked email verified",
  "link-request-approved": "Approved link request",
  "link-request-denied": "Denied link request",
  "link-request-approved-by-owner": "Account owner approved a link request with a code",
  "link-request-reported-not-me": "Account owner reported a link request as not theirs",
  "sign-in-method-connected": "Connected a sign-in method",
  "linked-invited-user": "Invited user signed in for the first time",
  "password-login-re-enabled": "Re-enabled password login (break-glass)",
  "admin-set-password-removed":
    "Took over an account from its administrator-set password (password, sessions and tokens revoked)",
  "email-deduplicated": "Renamed a duplicate email address (case variant)",
  "channel-identity-vouched": "Vouched a channel identity for a user",
  "channel-identity-disconnected": "Disconnected a channel identity",
  "team-sync-applied": "Applied a directory team sync",
};

/**
 * Settings > Teams and access > Link requests: external sign-ins whose email
 * matched an existing user. Checkstack never links them on its own; an admin
 * approves (links the identity) or denies each one. Every decision is audited.
 */
export const LinkRequestsTab: React.FC = () => {
  const authClient = usePluginClient(AuthApi);
  const confirm = useConfirm();
  const [status, setStatus] = useState<LinkRequestStatus>("pending");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const requestsRead = authClient.listAccountLinkRequests.useGatedQuery({
    status,
  });
  const auditRead = authClient.getIdentityAuditLog.useGatedQuery({
    limit: 50,
  });
  const decideMutation = authClient.decideAccountLinkRequests.useGatedMutation(
    {
      toast: {
        ok: ({ results }) => decisionToastText({ results }),
        fail: "Could not decide the link requests",
      },
    },
  );

  // Rows of a ready read only; the table below renders for that state alone.
  const requests = readyData(requestsRead)?.requests ?? [];
  const decidable = decidableRequestIds({ requests, selectedIds });

  const decide = async ({
    ids,
    decision,
  }: {
    ids: string[];
    decision: "approve" | "deny";
  }) => {
    if (ids.length === 0) return;
    if (decision === "approve") {
      const confirmed = await confirm.confirmAction({
        action: "approve",
        type: ids.length === 1 ? "link request" : "link requests",
        name: ids.length === 1 ? "this link request" : countLabel({ count: ids.length, singular: "link request" }),
        effect:
          "The external account can then sign in as this person. Only approve when you know it belongs to them: a matching email is not proof.",
      });
      if (!confirmed) return;
    }
    decideMutation.mutate(
      { ids, decision },
      { onSuccess: () => setSelectedIds(new Set()) },
    );
  };

  const columns: DataTableColumn<AccountLinkRequest>[] = [
    ...(status === "pending" && decideMutation.allowed
      ? [
          {
            id: "select",
            header: "",
            cell: (r: AccountLinkRequest) => (
              <Checkbox
                aria-label={`Select request for ${r.targetUserEmail}`}
                checked={selectedIds.has(r.id)}
                disabled={r.expired}
                onCheckedChange={() =>
                  setSelectedIds((prev) => {
                    const next = new Set(prev);
                    if (next.has(r.id)) next.delete(r.id);
                    else next.add(r.id);
                    return next;
                  })
                }
              />
            ),
          },
        ]
      : []),
    {
      id: "external",
      header: "External sign-in",
      searchValue: (r) => `${r.providerId} ${r.accountId} ${r.assertedEmail}`,
      cell: (r) => (
        <div className="flex min-w-0 flex-col">
          <span className="text-sm font-medium">
            <DefinitionName namespace="authProvider" id={r.providerId} />: <IdText value={r.accountId} />
          </span>
          <span className="text-xs text-muted-foreground">
            asserts {r.assertedEmail}
            {r.assertedName ? ` (${r.assertedName})` : ""}
          </span>
        </div>
      ),
    },
    {
      id: "target",
      header: "Would sign in as",
      searchValue: (r) => `${r.targetUserName} ${r.targetUserEmail}`,
      cell: (r) => (
        <div className="flex min-w-0 flex-col">
          <span className="text-sm">{r.targetUserName}</span>
          <span className="text-xs text-muted-foreground">
            {r.targetUserEmail}
          </span>
        </div>
      ),
    },
    {
      id: "status",
      header: "Status",
      sortValue: (r) => new Date(r.createdAt).getTime(),
      cell: (r) => (
        <div className="flex flex-col gap-1">
          <StatusBadge status={STATUS_PILL[r.status].status} size="sm" label={r.expired ? "Expired" : STATUS_PILL[r.status].label} />
          <DateTimeText
            value={r.updatedAt}
            mode="datetime"
            className="text-xs text-muted-foreground"
          />
        </div>
      ),
    },
    {
      id: "actions",
      header: "Actions",
      headClassName: "text-right",
      cellClassName: "text-right",
      cell: (r) =>
        r.status === "pending" && !r.expired && decideMutation.allowed ? (
          <RowActions>
            <RowAction
              icon={Check}
              label={`Approve sign-in for ${r.targetUserEmail}`}
              onClick={() => void decide({ ids: [r.id], decision: "approve" })}
            />
            <RowAction
              icon={X}
              label={`Deny sign-in for ${r.targetUserEmail}`}
              tone="danger"
              onClick={() => void decide({ ids: [r.id], decision: "deny" })}
            />
          </RowActions>
        ) : undefined,
    },
  ];

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardHeaderRow>
            <CardTitle>Link requests</CardTitle>
            <div className="flex items-center gap-2">
              {selectedIds.size > 0 && (
                <>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={decidable.length === 0}
                    onClick={() =>
                      void decide({ ids: decidable, decision: "deny" })
                    }
                  >
                    Deny {decidable.length}
                  </Button>
                  <Button
                    size="sm"
                    disabled={decidable.length === 0}
                    onClick={() =>
                      void decide({ ids: decidable, decision: "approve" })
                    }
                  >
                    Approve {decidable.length}
                  </Button>
                </>
              )}
              <SegmentedControl<LinkRequestStatus>
                ariaLabel="Request status"
                size="sm"
                value={status}
                onValueChange={(value) => {
                  setStatus(value);
                  setSelectedIds(new Set());
                }}
                options={[
                  { value: "pending", label: "Pending" },
                  { value: "approved", label: "Approved" },
                  { value: "denied", label: "Denied" },
                ]}
              />
            </div>
          </CardHeaderRow>
        </CardHeader>
        <CardContent>
          <Alert tone="info" className="mb-4">
            <AlertDescription>
              Checkstack never connects a sign-in to an existing account
              because the email matches. Approve a request only when you know
              the external account belongs to that person.
            </AlertDescription>
          </Alert>
          {requestsRead.state === "error" ? (
            <QueryErrorState
              error={requestsRead.error}
              onRetry={() => void requestsRead.refetch()}
              resource="link requests"
            />
          ) : requestsRead.state === "loading" ? (
            <div className="flex justify-center py-4">
              <LoadingSpinner />
            </div>
          ) : requestsRead.state === "ready" ? (
          <DataTable
            noun={{ singular: "link request", plural: "link requests" }}
            data={requests}
            columns={columns}
            getRowId={(r) => r.id}
            searchPlaceholder="Search requests..."
            defaultSort={{ columnId: "status", direction: "desc" }}
            emptyState={
              <EmptyState
                footprint="inline"
                title={`No ${status} link requests`}
                description="Requests appear here when someone asks to link a sign-in method to an existing account."
              />
            }
          />
          ) : undefined}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Identity audit log</CardTitle>
        </CardHeader>
        <CardContent>
          <QueryBoundary
            query={auditRead}
            resource="the identity audit log"
            loading={
              <div className="flex justify-center py-4">
                <LoadingSpinner />
              </div>
            }
            isEmpty={(audit) => audit.events.length === 0}
            empty={
              <EmptyState
                footprint="inline"
                title="No identity changes yet"
                description="Sign-in links, role changes and similar events are listed here."
              />
            }
          >
            {(audit) => (
            <ul className="divide-y divide-border rounded-md border border-border bg-card">
              {audit.events.map((event) => (
                <li
                  key={event.id}
                  className="flex flex-wrap items-baseline justify-between gap-2 px-3 py-2 text-sm"
                >
                  <span>
                    <span className="font-medium">
                      {event.actorName ?? "Unknown user"}
                    </span>{" "}
                    {AUDIT_LABEL[event.action].toLowerCase()}
                    {event.targetUserName ? ` for ${event.targetUserName}` : ""}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {formatDateTime(event.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
            )}
          </QueryBoundary>
        </CardContent>
      </Card>
    </div>
  );
};
