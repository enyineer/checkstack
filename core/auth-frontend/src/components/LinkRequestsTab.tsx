import React, { useState } from "react";
import { Check, X } from "lucide-react";
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  DataTable,
  type ListColumns,
  timeColumn,
  useConfirm,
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
  type LinkRequestStatus,
} from "@checkstack/auth-common";
import {
  accountHistorySentence,
  linkAccountsQuestion,
  decisionToastText,
  decidableRequestIds,
} from "./link-requests.logic";

const STATUS_PILL = {
  pending: { status: "degraded", label: "Pending" },
  approved: { status: "up", label: "Approved" },
  denied: { status: "neutral", label: "Denied" },
} as const;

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
        fail: "Could not save your decision",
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
      const confirmed = await confirm.confirmAction(linkAccountsQuestion({ count: ids.length }));
      if (!confirmed) return;
    }
    decideMutation.mutate(
      { ids, decision },
      { onSuccess: () => setSelectedIds(new Set()) },
    );
  };

  const columns: ListColumns<AccountLinkRequest> = {
    status: {
      value: (r) => ({
        status: STATUS_PILL[r.status].status,
        word: r.expired ? "Expired" : STATUS_PILL[r.status].label,
      }),
      // Newest first by default: the request's own age, not its status word.
      sortValue: (r) => new Date(r.createdAt).getTime(),
    },
    name: {
      id: "external",
      nameOf: "Outside account",
      text: (r) => r.assertedEmail,
      description: (r) => r.assertedName ?? undefined,
    },
    facts: [
      {
        id: "provider",
        header: "Provider",
        priority: "medium",
        card: true,
        width: "9rem",
        searchValue: (r) => `${r.providerId} ${r.accountId}`,
        cell: (r) => <DefinitionName namespace="authProvider" id={r.providerId} />,
      },
      {
        id: "account",
        header: "Account",
        priority: "low",
        card: false,
        width: "10rem",
        cell: (r) => <IdText value={r.accountId} />,
      },
      {
        id: "target",
        header: "Would sign in as",
        priority: "high",
        card: true,
        width: "16rem",
        searchValue: (r) => `${r.targetUserName} ${r.targetUserEmail}`,
        cell: (r) => (
          <div className="flex min-w-0 flex-col">
            <span>{r.targetUserName}</span>
            <span className="text-xs text-muted-foreground">
              {r.targetUserEmail}
            </span>
          </div>
        ),
      },
      timeColumn({
        id: "updated",
        header: "Updated",
        value: (r) => r.updatedAt,
        mode: "datetime",
        width: "10rem",
      }),
    ],
    actions: (r) =>
      r.status === "pending" && !r.expired && decideMutation.allowed
        ? {
            primary: {
              label: "Approve",
              icon: Check,
              tone: "success",
              onClick: () => void decide({ ids: [r.id], decision: "approve" }),
            },
            more: [
              {
                label: "Deny",
                icon: X,
                tone: "danger",
                onClick: () => void decide({ ids: [r.id], decision: "deny" }),
              },
            ],
          }
        : undefined,
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Somebody signed in from outside with an email that already belongs to an
        account here. Approve only when you know it is the same person.
      </p>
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
          defaultSort={{ columnId: "status", direction: "desc" }}
          view={{
            ariaLabel: "Request status",
            value: status,
            onValueChange: (value) => {
              setStatus(value);
              setSelectedIds(new Set());
            },
            options: [
              { value: "pending", label: "Pending" },
              { value: "approved", label: "Approved" },
              { value: "denied", label: "Denied" },
            ],
          }}
          selection={
            status === "pending" && decideMutation.allowed
              ? {
                  selected: selectedIds,
                  onSelectedChange: setSelectedIds,
                  canSelect: (r) => !r.expired,
                }
              : undefined
          }
          toolbar={
            selectedIds.size > 0 ? (
              <>
                <Button
                  variant="secondary"
                  disabled={decidable.length === 0}
                  onClick={() => void decide({ ids: decidable, decision: "deny" })}
                >
                  Deny {decidable.length}
                </Button>
                <Button
                  disabled={decidable.length === 0}
                  onClick={() =>
                    void decide({ ids: decidable, decision: "approve" })
                  }
                >
                  Approve {decidable.length}
                </Button>
              </>
            ) : undefined
          }
          emptyState={
            <EmptyState
              footprint="inline"
              title={`No ${status} link requests`}
              description="Requests appear here when somebody signs in from outside with an email that already belongs to an account here."
            />
          }
        />
      ) : undefined}

      <Card>
        <CardHeader>
          <CardTitle>Account history</CardTitle>
        </CardHeader>
        <CardContent>
          <QueryBoundary
            query={auditRead}
            resource="the account history"
            loading={
              <div className="flex justify-center py-4">
                <LoadingSpinner />
              </div>
            }
            isEmpty={(audit) => audit.events.length === 0}
            empty={
              <EmptyState
                footprint="inline"
                title="Nothing happened yet"
                description="Linked accounts and confirmed emails are listed here."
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
                    {accountHistorySentence({
                      action: event.action,
                      actorName: event.actorName ?? undefined,
                      targetName: event.targetUserName ?? undefined,
                    })}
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
