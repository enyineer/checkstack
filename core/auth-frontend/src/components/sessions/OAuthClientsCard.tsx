import { doneText } from "@checkstack/common";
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
  type ListColumns,
  timeColumn,
  QueryBoundary,
  IdText,
} from "@checkstack/ui";
import { Plug } from "lucide-react";
import { usePluginClient } from "@checkstack/frontend-api";
import { AuthApi, type OAuthClientSummary } from "@checkstack/auth-common";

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
    toast: { ok: doneText({ thing: "App", done: "deleted" }), fail: "Could not delete the app" },
  });
  const requestDelete = async (client: OAuthClientSummary) => {
    const confirmed = await confirm.confirmDelete({
      type: "app",
      name: client.name ?? "this app without a name",
      loses: `Every user connected through it (${client.connectedUsers}) loses access at once.`,
    });
    if (confirmed) deleteMutation.mutate({ clientId: client.clientId });
  };

  const columns: ListColumns<OAuthClientSummary> = {
    name: {
      id: "client",
      text: (c) => c.name ?? "Unnamed client",
      badge: (c) => (
        <>
          {c.dynamicallyRegistered && (
            <Badge variant="secondary">Self-registered</Badge>
          )}
          {c.disabled && <Badge variant="secondary">Disabled</Badge>}
        </>
      ),
    },
    facts: [
      {
        id: "clientId",
        header: "Client ID",
        priority: "low",
        card: false,
        width: "14rem",
        searchValue: (c) => c.clientId,
        cell: (c) => <IdText value={c.clientId} />,
      },
      {
        id: "users",
        header: "Users",
        priority: "high",
        card: true,
        width: "6rem",
        numeric: true,
        sortValue: (c) => c.connectedUsers,
        cell: (c) => c.connectedUsers,
      },
      timeColumn({
        id: "lastActive",
        header: "Last active",
        value: (c) => c.lastActiveAt,
        empty: "Never",
      }),
    ],
    actions: (c) => ({
      primary: { kind: "delete", onClick: () => void requestDelete(c) },
    }),
  };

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
          noun={{ singular: "connected app", plural: "connected apps" }}
          data={data.clients}
          columns={columns}
          getRowId={(c) => c.clientId}
          defaultSort={{ columnId: "lastActive", direction: "desc" }}
          emptyState={
            <p className="text-muted-foreground">No clients registered yet.</p>
          }
        />
          )}
        </QueryBoundary>
      </CardContent>
    </Card>
  );
};
