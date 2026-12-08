import React, { useState } from "react";
import {
  DEFAULT_NOTIFICATION_POLICY,
  HealthCheckApi,
  type NotificationPolicy,
} from "@checkstack/healthcheck-common";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  LoadingSpinner,
  useToast,
  toastError,
  toastSuccess,
} from "@checkstack/ui";
import { NotificationsPanel } from "./assignments/NotificationsPanel";

/**
 * The Configure tab of the Health checks index: platform-wide notification
 * defaults every assignment inherits unless it overrides them. Same editor
 * as the per-assignment notifications panel and the editor's defaults
 * dialog. The page shows this tab only when `useProcedureAccess` on
 * `setPlatformNotificationDefaults` allows it, i.e. to callers the backend
 * lets write (the global manage rule; a team grant does not authorize an
 * instance-wide change).
 */
export const PlatformDefaultsPanel: React.FC = () => {
  const client = usePluginClient(HealthCheckApi);
  const toast = useToast();

  const { data, isLoading } =
    client.getPlatformNotificationDefaults.useQuery();

  const setMutation = client.setPlatformNotificationDefaults.useMutation({
    onSuccess: () => {
      toastSuccess(toast, "Notification defaults saved");
    },
    onError: (error) => toastError(toast, "Failed to save defaults", error),
  });

  const [draft, setDraft] = useState<NotificationPolicy>(
    DEFAULT_NOTIFICATION_POLICY,
  );
  // Seed the draft ONCE from the first loaded value: re-seeding on every
  // background refetch would wipe in-progress edits.
  const [seeded, setSeeded] = useState(false);
  if (data && !seeded) {
    setSeeded(true);
    setDraft(data);
  }

  return (
    <section className="space-y-3 rounded-md border border-border bg-card p-4">
      <div>
        <h2 className="text-sm font-semibold text-foreground">
          Notification defaults
        </h2>
        <p className="text-sm text-muted-foreground">
          Applies to every health check assignment set to use the platform
          defaults. Assignments with their own settings are unaffected.
        </p>
      </div>
      {isLoading ? (
        <LoadingSpinner />
      ) : (
        <NotificationsPanel
          policy={draft}
          onChange={setDraft}
          onSave={() => setMutation.mutate(draft)}
          saving={setMutation.isPending}
        />
      )}
    </section>
  );
};
