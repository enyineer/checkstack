import React, { useState } from "react";
import {
  Card,
  CardHeader,
  CardHeaderRow,
  CardTitle,
  CardContent,
  DataTable,
  type DataTableColumn,
  RowActions,
  RowAction,
  Button,
  Checkbox,
  Input,
  LoadingSpinner,
  Alert,
  AlertDescription,
  useConfirm,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  FormError,
  FormRow,
  useToast,
  formatDate,
  QueryErrorState,
  Label,
  EmptyState,
} from "@checkstack/ui";
import { extractErrorMessage } from "@checkstack/common";
import { Plus, Trash, RotateCcw, Copy } from "lucide-react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { AuthApi } from "@checkstack/auth-common";
import type { Role } from "../api";
import { sortRolesForAssignment } from "./access/role-order.logic";

export interface Application {
  id: string;
  name: string;
  description?: string | null;
  roles: string[];
  createdById: string;
  createdAt: Date;
  lastUsedAt?: Date | null;
}

export interface ApplicationsTabProps {
  roles: Role[];
  canManageApplications: boolean;
}

export const ApplicationsTab: React.FC<ApplicationsTabProps> = ({
  roles,
  canManageApplications,
}) => {
  const authClient = usePluginClient(AuthApi);
  const toast = useToast();

  const confirm = useConfirm();
  const [newSecretDialog, setNewSecretDialog] = useState<{
    open: boolean;
    secret: string;
    applicationName: string;
  }>({ open: false, secret: "", applicationName: "" });
  const [createAppDialogOpen, setCreateAppDialogOpen] = useState(false);
  const [newAppName, setNewAppName] = useState("");
  const [newAppDescription, setNewAppDescription] = useState("");
  // Inline errors of the create dialog (never toast-only).
  const [createAttempted, setCreateAttempted] = useState(false);

  // Query: Applications list
  const applicationsRead = authClient.getApplications.useGatedQuery(
    {},
    { enabled: canManageApplications },
  );
  const applications = readyData(applicationsRead) ?? [];

  // Mutations
  const createApplicationMutation = authClient.createApplication.useMutation({
    onSuccess: (result) => {
      setCreateAppDialogOpen(false);
      setCreateAttempted(false);
      setNewAppName("");
      setNewAppDescription("");
      setNewSecretDialog({
        open: true,
        secret: result.secret,
        applicationName: result.application.name,
      });
    },
  });

  const updateApplicationMutation = authClient.updateApplication.useMutation({
    toast: { fail: "Failed to update application" },
  });

  const deleteApplicationMutation = authClient.deleteApplication.useMutation({
    toast: { ok: "Application deleted successfully", fail: "Failed to delete application" },
  });

  const regenerateSecretMutation =
    authClient.regenerateApplicationSecret.useMutation({
      toast: { fail: "Failed to regenerate secret" },
    });

  const appNameError =
    createAttempted && !newAppName.trim() ? "Enter a name." : undefined;
  const createError = createApplicationMutation.error
    ? extractErrorMessage(
        createApplicationMutation.error,
        "Could not create the application.",
      )
    : undefined;

  const closeCreateDialog = () => {
    setCreateAppDialogOpen(false);
    setCreateAttempted(false);
    setNewAppName("");
    setNewAppDescription("");
    // A reopened dialog must not show the last attempt's server error.
    createApplicationMutation.reset();
  };

  const handleCreateApplication = (e: React.FormEvent) => {
    e.preventDefault();
    setCreateAttempted(true);
    if (!newAppName.trim()) return;
    createApplicationMutation.mutate({
      name: newAppName.trim(),
      description: newAppDescription.trim() || undefined,
    });
  };

  const handleToggleApplicationRole = (
    appId: string,
    roleId: string,
    currentRoles: string[],
  ) => {
    const newRoles = currentRoles.includes(roleId)
      ? currentRoles.filter((r) => r !== roleId)
      : [...currentRoles, roleId];

    updateApplicationMutation.mutate({
      id: appId,
      roles: newRoles,
    });
  };

  const handleDeleteApplication = async (id: string) => {
    const confirmed = await confirm({
      title: "Delete application",
      description:
        "Are you sure you want to delete this application? Its API key will stop working immediately.",
    });
    if (confirmed) deleteApplicationMutation.mutate({ id });
  };

  const handleRegenerateSecret = async (application: {
    id: string;
    name: string;
  }) => {
    const confirmed = await confirm({
      title: "Regenerate application secret",
      description: `Are you sure you want to regenerate the secret for "${application.name}"? The current secret will stop working immediately and all calling applications will break until updated.`,
    });
    if (!confirmed) return;
    regenerateSecretMutation.mutate(
      { id: application.id },
      {
        onSuccess: (result) =>
          setNewSecretDialog({
            open: true,
            secret: result.secret,
            applicationName: application.name,
          }),
      },
    );
  };

  const appList = applications as Application[];

  const columns: DataTableColumn<Application>[] = [
    {
      id: "application",
      header: "Application",
      sortValue: (app) => app.name,
      searchValue: (app) => `${app.name} ${app.description ?? ""}`,
      cell: (app) => <ApplicationIdentity app={app} />,
    },
    {
      id: "roles",
      header: "Roles",
      cell: (app) => (
        <ApplicationRoles
          app={app}
          roles={roles}
          canManageApplications={canManageApplications}
          onToggleRole={handleToggleApplicationRole}
        />
      ),
    },
    {
      id: "lastUsed",
      header: "Last used",
      sortValue: (app) =>
        app.lastUsedAt ? new Date(app.lastUsedAt).getTime() : null,
      cell: (app) => <ApplicationLastUsed lastUsedAt={app.lastUsedAt} />,
    },
    {
      id: "actions",
      header: "Actions",
      headClassName: "text-right",
      cellClassName: "text-right",
      cell: (app) => (
        <ApplicationActions
          app={app}
          onRegenerate={(app) => void handleRegenerateSecret(app)}
          onDelete={(id) => void handleDeleteApplication(id)}
        />
      ),
    },
  ];

  return (
    <>
      <Card>
        <CardHeader>
          <CardHeaderRow>
            <CardTitle>External applications</CardTitle>
            {canManageApplications && (
              <Button onClick={() => setCreateAppDialogOpen(true)} size="sm">
                <Plus className="h-4 w-4 mr-2" />
                New application
              </Button>
            )}
          </CardHeaderRow>
        </CardHeader>
        <CardContent>
          <Alert variant="info" className="mb-4">
            <AlertDescription>
              External applications use API keys to authenticate with the
              Checkstack API. The secret is shown only once, when you
              create it. Store it securely.
            </AlertDescription>
          </Alert>

          {applicationsRead.state === "loading" ? (
            <div className="flex justify-center py-4">
              <LoadingSpinner />
            </div>
          ) : applicationsRead.state === "error" ? (
            <QueryErrorState
              error={applicationsRead.error}
              onRetry={() => void applicationsRead.refetch()}
              resource="applications"
            />
          ) : applicationsRead.state === "ready" ? (
            <DataTable
              data={appList}
              columns={columns}
              getRowId={(app) => app.id}
              searchPlaceholder="Search applications..."
              defaultSort={{ columnId: "application", direction: "asc" }}
              emptyState={
                <EmptyState
                  title="No applications yet"
                  description="Applications let scripts and other tools use the Checkstack API with their own secret."
                />
              }
              noResultsState={
                <p className="text-muted-foreground">
                  No applications match your search.
                </p>
              }
              renderMobileCard={(app) => (
                <Card className="p-3">
                  <div className="flex items-start justify-between gap-2">
                    <ApplicationIdentity app={app} />
                    <ApplicationLastUsed lastUsedAt={app.lastUsedAt} />
                  </div>
                  <div className="mt-3">
                    <ApplicationRoles
                      app={app}
                      roles={roles}
                      canManageApplications={canManageApplications}
                      onToggleRole={handleToggleApplicationRole}
                    />
                  </div>
                  <div className="mt-3">
                    <ApplicationActions
                      app={app}
                      onRegenerate={(app) => void handleRegenerateSecret(app)}
                      onDelete={(id) => void handleDeleteApplication(id)}
                    />
                  </div>
                </Card>
              )}
            />
          ) : undefined}

          {!canManageApplications && (
            <p className="text-xs text-muted-foreground mt-4">
              You don't have access to manage applications.
            </p>
          )}
        </CardContent>
      </Card>

      {/* New Secret Display Dialog */}
      <Dialog
        open={newSecretDialog.open}
        onOpenChange={(open) => {
          if (!open) {
            setNewSecretDialog({
              open: false,
              secret: "",
              applicationName: "",
            });
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Application secret: {newSecretDialog.applicationName}
            </DialogTitle>
            <DialogDescription className="sr-only">
              Copy your application secret - it will only be shown once
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <Alert variant="warning">
              <AlertDescription>
                Copy this secret now. It will never be shown again.
              </AlertDescription>
            </Alert>
            <div className="flex items-center gap-2">
              <code className="flex-1 bg-surface-inset p-2 rounded font-mono text-sm break-all">
                {newSecretDialog.secret}
              </code>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  void navigator.clipboard.writeText(newSecretDialog.secret);
                  toast.success("Secret copied to clipboard");
                }}
              >
                <Copy className="h-4 w-4" />
              </Button>
            </div>
          </div>
          <DialogFooter>
            <Button
              onClick={() =>
                setNewSecretDialog({
                  open: false,
                  secret: "",
                  applicationName: "",
                })
              }
            >
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create application dialog */}
      <Dialog
        open={createAppDialogOpen}
        onOpenChange={(open) => {
          if (!open) closeCreateDialog();
        }}
      >
        {/* Top-anchored: inline errors appear while the dialog is open. */}
        <DialogContent size="default" anchor="top">
          <DialogHeader>
            <DialogTitle>New application</DialogTitle>
            <DialogDescription>
              An application calls the API with its own key instead of a
              person&apos;s session. Its secret is shown once, after creating.
            </DialogDescription>
          </DialogHeader>
          <form noValidate onSubmit={handleCreateApplication}>
            <div className="space-y-4">
              <FormRow
                label="Name"
                htmlFor="create-application-name"
                required
                error={appNameError}
              >
                <Input
                  id="create-application-name"
                  type="text"
                  value={newAppName}
                  onChange={(e) => setNewAppName(e.target.value)}
                  placeholder="e.g. Deploy pipeline"
                  aria-invalid={appNameError ? true : undefined}
                  autoFocus
                />
              </FormRow>
              <FormRow
                label="Description"
                htmlFor="create-application-description"
                hint="Optional. What the application does, so others know why it has access."
              >
                <Input
                  id="create-application-description"
                  type="text"
                  value={newAppDescription}
                  onChange={(e) => setNewAppDescription(e.target.value)}
                  placeholder="What does this application do?"
                />
              </FormRow>
              <Alert variant="info">
                <AlertDescription>
                  New applications get the &quot;Applications&quot; role. You
                  can change their roles after creating them.
                </AlertDescription>
              </Alert>
              <FormError>{createError}</FormError>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                onClick={closeCreateDialog}
                disabled={createApplicationMutation.isPending}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={createApplicationMutation.isPending}
              >
                {createApplicationMutation.isPending
                  ? "Creating..."
                  : "Create application"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
};

const ApplicationIdentity: React.FC<{ app: Application }> = ({ app }) => (
  <div className="flex flex-col min-w-0">
    <span className="font-medium truncate">{app.name}</span>
    {app.description && (
      <span className="text-xs text-muted-foreground truncate">
        {app.description}
      </span>
    )}
  </div>
);

const ApplicationLastUsed: React.FC<{
  lastUsedAt?: Date | null;
}> = ({ lastUsedAt }) =>
  lastUsedAt ? (
    <span className="text-sm whitespace-nowrap">
      {formatDate(lastUsedAt)}
    </span>
  ) : (
    <span className="text-xs text-muted-foreground">Never</span>
  );

const ApplicationRoles: React.FC<{
  app: Application;
  roles: Role[];
  canManageApplications: boolean;
  onToggleRole: (appId: string, roleId: string, currentRoles: string[]) => void;
}> = ({ app, roles, canManageApplications, onToggleRole }) => (
  <div className="flex flex-wrap flex-col gap-2">
    {sortRolesForAssignment({
      roles: roles.filter((role) => role.isAssignable !== false),
    }).map((role) => (
        <div key={role.id} className="flex items-center space-x-2">
          <Checkbox
            id={`app-role-${app.id}-${role.id}`}
            checked={app.roles.includes(role.id)}
            disabled={!canManageApplications}
            onCheckedChange={() => onToggleRole(app.id, role.id, app.roles)}
          />
          <Label
            htmlFor={`app-role-${app.id}-${role.id}`}
            className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
          >
            {role.name}
          </Label>
        </div>
      ))}
  </div>
);

const ApplicationActions: React.FC<{
  app: Application;
  onRegenerate: (target: { id: string; name: string }) => void;
  onDelete: (id: string) => void;
}> = ({ app, onRegenerate, onDelete }) => (
  <RowActions>
    <RowAction
      icon={RotateCcw}
      label={`Regenerate secret for ${app.name}`}
      title="Regenerate secret"
      onClick={() => onRegenerate({ id: app.id, name: app.name })}
    />
    <RowAction
      icon={Trash}
      label={`Delete ${app.name}`}
      tone="destructive"
      onClick={() => onDelete(app.id)}
    />
  </RowActions>
);
