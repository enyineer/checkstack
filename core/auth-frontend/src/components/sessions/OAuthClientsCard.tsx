import { countLabel, doneText } from "@checkstack/common";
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
  SettingsLink,
} from "@checkstack/ui";
import { Plug } from "lucide-react";
import { usePluginClient } from "@checkstack/frontend-api";
import { AuthApi, profileSettingsPage, type OAuthClientSummary } from "@checkstack/auth-common";

/**
 * Every AI tool or app that was added (an OAuth client), with who uses it and
 * a delete action. Part of the AI tools settings page, which is only shown to holders of `auth.strategies.manage` (the rule both procedures
 * are gated on).
 */
export const OAuthClientsCard: React.FC = () => {
  const authClient = usePluginClient(AuthApi);
  const confirm = useConfirm();

  const clientsRead = authClient.listOAuthClients.useGatedQuery({});

  const deleteMutation = authClient.deleteOAuthClient.useMutation({
    toast: { ok: doneText({ thing: "AI tool", done: "deleted" }), fail: "Could not delete the AI tool" },
  });
  const requestDelete = async (client: OAuthClientSummary) => {
    const confirmed = await confirm.confirmDelete({
      type: "AI tool",
      name: client.name ?? "this AI tool without a name",
      loses:
        client.connectedUsers === 0
          ? "Nobody uses it. It has to be added again to connect."
          : `${countLabel({ count: client.connectedUsers, singular: "person", plural: "people" })} using it ${client.connectedUsers === 1 ? "is" : "are"} disconnected at once. It has to be added again to connect.`,
    });
    if (confirmed) deleteMutation.mutate({ clientId: client.clientId });
  };

  const columns: ListColumns<OAuthClientSummary> = {
    name: {
      id: "client",
      text: (c) => c.name ?? "App without a name",
      badge: (c) => (
        <>
          {c.dynamicallyRegistered && (
            <Badge variant="secondary">Added itself</Badge>
          )}
          {c.disabled && <Badge variant="secondary">Off</Badge>}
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
        header: "People",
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
          Connected AI tools
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Everybody can disconnect a tool for themselves in{" "}
          <SettingsLink page={profileSettingsPage} section="sessions" />.
          Deleting it here disconnects it for everybody.
        </p>
        <QueryBoundary
          query={clientsRead}
          resource="the connected AI tools"
          loading={
            <div className="flex justify-center py-6">
              <LoadingSpinner />
            </div>
          }
        >
          {(data) => (
        <DataTable
          noun={{ singular: "AI tool", plural: "AI tools" }}
          data={data.clients}
          columns={columns}
          getRowId={(c) => c.clientId}
          defaultSort={{ columnId: "lastActive", direction: "desc" }}
          emptyState={
            <p className="text-muted-foreground">No AI tool has connected yet.</p>
          }
        />
          )}
        </QueryBoundary>
      </CardContent>
    </Card>
  );
};
