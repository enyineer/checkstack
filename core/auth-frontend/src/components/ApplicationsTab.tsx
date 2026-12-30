import React, { useState } from "react";
import {
  DataTable,
  type ListColumns,
  timeColumn,
  Button,
  Input,
  Spinner,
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
  QueryErrorState,
  EmptyState,
  DialogCancel,
  ShownOnceDialog,
  usePageCreateAction,
  useToast,
} from "@checkstack/ui";
import { CHANGES_SAVED, userFacingErrorText, doneText, requiredMessage } from "@checkstack/common";
import { Plus, RotateCcw } from "lucide-react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { AuthApi, type ApplicationUsage } from "@checkstack/auth-common";
import { applicationDeleteFacts } from "./applicationUsage.logic";
import { ApplicationUses } from "./ApplicationUses";
import type { Role } from "../api";
import { RolesCell } from "./RolesCell";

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
  
  const confirm = useConfirm();
  const toast = useToast();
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
    // A failure shows in the dialog that is still open.
  });

  const deleteApplicationMutation = authClient.deleteApplication.useMutation({
    toast: { ok: doneText({ thing: "Application", done: "deleted" }), fail: "Could not delete the application" },
  });

  const regenerateSecretMutation =
    authClient.regenerateApplicationSecret.useMutation({
      toast: { fail: "Could not replace the secret" },
    });

  const appNameError =
    createAttempted && !newAppName.trim() ? requiredMessage({ field: "name" }) : undefined;
  const createError = createApplicationMutation.error
    ? userFacingErrorText({ error: createApplicationMutation.error, fallback: "Could not create the application." })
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

  const handleDeleteApplication = async (id: string) => {
    let usage: ApplicationUsage | undefined;
    try {
      usage = await authClient.getApplicationUsage.call({ id });
    } catch {
      usage = undefined;
    }
    const { loses, shown, more } = applicationDeleteFacts({ usage });
    const confirmed = await confirm.confirmDelete({
      type: "application",
      name: applications.find((entry) => entry.id === id)?.name ?? "this application",
      loses,
      ...(shown.length > 0 || more
        ? { details: <ApplicationUses shown={shown} more={more} /> }
        : {}),
    });
    if (confirmed) deleteApplicationMutation.mutate({ id });
  };

  const handleRegenerateSecret = async (application: {
    id: string;
    name: string;
  }) => {
    const confirmed = await confirm.confirmAction({
      action: "replace",
      type: "secret",
      name: `the secret of ${application.name}`,
      effect: "The current secret stops working at once. Whatever uses it fails until it has the new one.",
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

  usePageCreateAction(
    canManageApplications && (
      <Button onClick={() => setCreateAppDialogOpen(true)}>
        <Plus className="h-4 w-4" />
        New application
      </Button>
    ),
  );

  const columns: ListColumns<Application> = {
    name: {
      id: "application",
      text: (app) => app.name,
      description: (app) => app.description,
      searchValue: (app) => app.description,
    },
    facts: [
      {
        id: "roles",
        header: "Roles",
        priority: "high",
        card: true,
        width: "14rem",
        cell: (app) => (
          <RolesCell
            name={app.name}
            roleIds={app.roles}
            roles={roles.filter((role) => role.isAssignable !== false)}
            emptyText="No roles. It cannot do anything."
            editable={canManageApplications}
            onSave={async (roleIds) => {
              await updateApplicationMutation.mutateAsync({ id: app.id, roles: roleIds });
              toast.success(CHANGES_SAVED);
            }}
          />
        ),
      },
      timeColumn({
        id: "lastUsed",
        header: "Last used",
        value: (app) => app.lastUsedAt,
        empty: "Never",
      }),
    ],
    actions: (app) => ({
      primary: {
        label: "Replace secret",
        icon: RotateCcw,
        onClick: () => void handleRegenerateSecret({ id: app.id, name: app.name }),
      },
      more: [{ kind: "delete", onClick: () => void handleDeleteApplication(app.id) }],
    }),
  };

  return (
    <>
      <p className="mb-3 text-sm text-muted-foreground">
        Applications let scripts and other tools use the Checkstack API with a
        secret of their own.
      </p>

      {applicationsRead.state === "loading" ? (
        <Spinner label="Loading applications..." />
      ) : applicationsRead.state === "error" ? (
        <QueryErrorState
          error={applicationsRead.error}
          onRetry={() => void applicationsRead.refetch()}
          resource="applications"
        />
      ) : applicationsRead.state === "ready" ? (
        <DataTable
          noun={{ singular: "application", plural: "applications" }}
          data={appList}
          columns={columns}
          getRowId={(app) => app.id}
          defaultSort={{ columnId: "application", direction: "asc" }}
          emptyState={
            <EmptyState
              title="No applications yet"
              description="Applications let scripts and other tools use the Checkstack API with their own secret."
            />
          }
        />
      ) : undefined}

      {!canManageApplications && (
        <p className="text-xs text-muted-foreground mt-4">
          Your role does not let you see the applications.
        </p>
      )}

      <ShownOnceDialog
        open={newSecretDialog.open}
        onOpenChange={(open) => {
          if (!open) {
            setNewSecretDialog({ open: false, secret: "", applicationName: "" });
          }
        }}
        noun="secret"
        value={newSecretDialog.secret}
        hint={`${newSecretDialog.applicationName} sends it with every request to the Checkstack API.`}
      />

      {/* Create application dialog */}
      <Dialog
        open={createAppDialogOpen}
        onOpenChange={(open) => {
          if (!open) closeCreateDialog();
        }}
      >
        {/* Top-anchored: inline errors appear while the dialog is open. */}
        <DialogContent size="md" anchor="top">
          <DialogHeader>
            <DialogTitle>New application</DialogTitle>
            <DialogDescription>
              It uses the Checkstack API with a secret of its own, which you see
              once after creating it.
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
                optional
                hint="What the application does, so others know why it has access."
              >
                <Input
                  id="create-application-description"
                  type="text"
                  value={newAppDescription}
                  onChange={(e) => setNewAppDescription(e.target.value)}
                  placeholder="What does this application do?"
                />
              </FormRow>
              <Alert tone="info">
                <AlertDescription>
                  New applications get the &quot;Applications&quot; role. You
                  can change their roles after creating them.
                </AlertDescription>
              </Alert>
              <FormError>{createError}</FormError>
            </div>
            <DialogFooter>
              <DialogCancel
                onClick={closeCreateDialog}
                disabled={createApplicationMutation.isPending}
              >Cancel</DialogCancel>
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

