import React from "react";
import {
  Badge,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  useConfirm,
  DataTable,
  LoadingSpinner,
  RowAction,
  RowActions,
  type DataTableColumn,
  QueryBoundary,
  IdText,
} from "@checkstack/ui";
import { Plug, Trash} from "lucide-react";
import { usePluginClient } from "@checkstack/frontend-api";
import { AuthApi, type OAuthClientSummary } from "@checkstack/auth-common";
import { formatRelativeTime } from "./sessions.logic";

/**
 * Every OAuth / MCP client registered with the Authorization Server, with
 * usage stats and a delete action. Mounted inside the MCP Server tab, which is
 * only shown to holders of `auth.strategies.manage` (the rule both procedures
 * are gated on).
 */
export const OAuthClientsCard: React.FC = () => {
  const authClient = usePluginClient(AuthApi);
  const confirm = useConfirm();

  const clientsRead = authClient.listOAuthClients.useGatedQuery({});

  const deleteMutation = authClient.deleteOAuthClient.useMutation({
    toast: { ok: "Client deleted", fail: "Failed to delete client" },
  });
  const requestDelete = async (client: OAuthClientSummary) => {
    const confirmed = await confirm({
      title: `Delete ${client.name ?? "Unnamed client"}?`,
      description: `Every user connected through this client (${client.connectedUsers}) loses access immediately, and the registration is removed. This cannot be undone.`,
      confirmLabel: "Delete client",
      variant: "danger",
    });
    if (confirmed) deleteMutation.mutate({ clientId: client.clientId });
  };

  const columns: DataTableColumn<OAuthClientSummary>[] = [
    {
      id: "client",
      header: "Client",
      sortValue: (c) => c.name ?? "Unnamed client",
      searchValue: (c) => `${c.name ?? ""} ${c.clientId}`,
      cell: (c) => (
        <div className="flex min-w-0 flex-col">
          <span className="flex items-center gap-2 text-sm font-medium">
            {c.name ?? "Unnamed client"}
            {c.dynamicallyRegistered && (
              <Badge variant="secondary">Self-registered</Badge>
            )}
            {c.disabled && <Badge variant="secondary">Disabled</Badge>}
          </span>
          <span className="truncate font-mono text-xs text-muted-foreground">
            <IdText value={c.clientId} />
          </span>
        </div>
      ),
    },
    {
      id: "users",
      header: "Users",
      sortValue: (c) => c.connectedUsers,
      cell: (c) => <span className="text-sm">{c.connectedUsers}</span>,
    },
    {
      id: "lastActive",
      header: "Last active",
      sortValue: (c) => c.lastActiveAt?.getTime() ?? 0,
      cell: (c) => (
        <span className="text-sm text-muted-foreground">
          {c.lastActiveAt
            ? formatRelativeTime({ date: c.lastActiveAt })
            : "Never"}
        </span>
      ),
    },
    {
      id: "actions",
      header: "Actions",
      headClassName: "text-right",
      cellClassName: "text-right",
      cell: (c) => (
        <RowActions>
          <RowAction
            icon={Trash}
            label={`Delete ${c.name ?? "Unnamed client"}`}
            tone="destructive"
            onClick={() => void requestDelete(c)}
          />
        </RowActions>
      ),
    },
  ];

  return (
    <Card className="bg-card">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Plug className="h-5 w-5" />
          Connected clients
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          OAuth / MCP clients registered with this instance. Deleting a client
          signs it out for every user and removes its registration; it has to
          register again to reconnect. Users can revoke a single client for
          themselves under Profile, Sessions and connected apps.
        </p>
        <QueryBoundary
          query={clientsRead}
          resource="connected clients"
          loading={
            <div className="flex justify-center py-6">
              <LoadingSpinner />
            </div>
          }
        >
          {(data) => (
        <DataTable
          data={data.clients}
          columns={columns}
          getRowId={(c) => c.clientId}
          searchPlaceholder="Search clients..."
          defaultSort={{ columnId: "lastActive", direction: "desc" }}
          emptyState={
            <p className="text-muted-foreground">No clients registered yet.</p>
          }
          noResultsState={
            <p className="text-muted-foreground">No clients match your search.</p>
          }
        />
          )}
        </QueryBoundary>
      </CardContent>
    </Card>
  );
};
