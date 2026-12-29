import React from "react";
import { doneText } from "@checkstack/common";
import {
  Button,
  FormRow,
  QueryErrorState,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsSection,
  useConfirm,
} from "@checkstack/ui";
import { KeyRound, X } from "lucide-react";
import { usePluginClient } from "@checkstack/frontend-api";
import { AuthApi } from "@checkstack/auth-common";

export interface TeamApplicationsSectionProps {
  teamId: string;
  teamName: string;
  applications: ReadonlyArray<{ id: string; name: string }>;
  /** A global teams admin or a manager of THIS team may change membership. */
  canManageThisTeam: boolean;
}

/**
 * The API applications of one team. An application in a team can do what the
 * team can, so an API key or an automation's service account gets one team's
 * systems instead of a role on everything.
 */
export const TeamApplicationsSection: React.FC<TeamApplicationsSectionProps> = ({
  teamId,
  teamName,
  applications,
  canManageThisTeam,
}) => {
  const authClient = usePluginClient(AuthApi);
  const confirm = useConfirm();
  const add = authClient.addApplicationToTeam.useGatedMutation({
    gateInput: { teamId },
    toast: { ok: doneText({ thing: "Application", done: "added" }), fail: "Could not add the application" },
  });
  const remove = authClient.removeApplicationFromTeam.useMutation({
    toast: { ok: doneText({ thing: "Application", done: "removed" }), fail: "Could not remove the application" },
  });
  const canAdd = canManageThisTeam && add.allowed;
  const all = authClient.getApplications.useGatedQuery({}, { enabled: canAdd });
  const addable =
    all.state === "ready"
      ? all.data.filter((app) => !applications.some((member) => member.id === app.id))
      : [];

  const removeApplication = async (application: { id: string; name: string }) => {
    const confirmed = await confirm.confirmAction({
      action: "remove",
      type: "application",
      name: `${application.name} from ${teamName}`,
      effect: "It and the automations that run as it lose the access this team gives them.",
    });
    if (confirmed) remove.mutate({ teamId, applicationId: application.id });
  };

  return (
    <SettingsSection
      id="applications"
      title="Applications"
      description="API keys and service accounts that can do what this team can."
    >
      <div className="space-y-3">
        {canAdd &&
          (all.state === "error" ? (
            <QueryErrorState
              error={all.error}
              resource="the applications"
              onRetry={() => void all.refetch()}
            />
          ) : (
            <FormRow
              label="Add an application"
              htmlFor="team-add-application"
              hint={
                all.state === "ready" && addable.length === 0
                  ? "Every application is in this team already, or there is none yet."
                  : undefined
              }
            >
              <Select
                value={null}
                disabled={addable.length === 0 || add.isPending}
                onValueChange={(applicationId) => add.mutate({ teamId, applicationId })}
              >
                <SelectTrigger id="team-add-application">
                  <SelectValue
                    placeholder={add.isPending ? "Adding..." : "Select an application"}
                  />
                </SelectTrigger>
                <SelectContent>
                  {addable.map((app) => (
                    <SelectItem
                      key={app.id}
                      value={app.id}
                      description={app.description ?? undefined}
                    >
                      {app.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormRow>
          ))}
        <div className="divide-y rounded-lg border border-border bg-card">
          {applications.length === 0 ? (
            <p className="py-4 text-center text-muted-foreground">No applications yet</p>
          ) : (
            applications.map((application) => (
              <div
                key={application.id}
                className="flex items-center justify-between gap-3 p-3"
              >
                <span className="flex min-w-0 items-center gap-2 font-medium">
                  <KeyRound className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <span className="truncate">{application.name}</span>
                </span>
                {canManageThisTeam && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={remove.isPending}
                    onClick={() => void removeApplication(application)}
                    aria-label={`Remove ${application.name} from team`}
                  >
                    <X className="mr-1.5 h-4 w-4" />
                    Remove
                  </Button>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </SettingsSection>
  );
};
