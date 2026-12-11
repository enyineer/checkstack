import React from "react";
import {
  HealthCheckApi,
  notificationDefaultsSettings,
} from "@checkstack/healthcheck-common";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  SettingsForm,
} from "@checkstack/ui";

interface PlatformDefaultsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Modal editor for platform-wide notification defaults, rendered from the
 * `notificationDefaultsSettings` schema (the same one the per-assignment
 * policy and `setPlatformNotificationDefaults` validate with).
 *
 * Once saved, every assignment with `notificationPolicy = null`
 * (the "Use platform defaults" state) picks up the new values on the
 * next read. In-flight auto-incidents are unaffected - their cooldown
 * was snapshotted at open time.
 */
export const PlatformDefaultsDialog: React.FC<PlatformDefaultsDialogProps> = ({
  open,
  onOpenChange,
}) => {
  const client = usePluginClient(HealthCheckApi);

  // `gcTime: 0`: the form seeds from this query once per open (the dialog
  // content unmounts on close), so a reopened dialog never shows a pre-save
  // cache entry and a realtime refetch never wipes an edit in progress.
  const { data } = client.getPlatformNotificationDefaults.useQuery(undefined, {
    enabled: open,
    gcTime: 0,
  });

  const setMutation = client.setPlatformNotificationDefaults.useMutation({
    toast: { ok: "Platform notification defaults saved", fail: "Failed to save defaults" },
    onSuccess: () => {
      onOpenChange(false);
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>Platform notification defaults</DialogTitle>
          <DialogDescription>
            Edits here apply to every health-check assignment that is set
            to &quot;Use platform defaults&quot;. Assignments with a custom
            override are unaffected.
          </DialogDescription>
        </DialogHeader>

        <SettingsForm
          settings={notificationDefaultsSettings}
          value={data}
          onSave={(value) =>
            setMutation.mutateAsync(notificationDefaultsSettings.schema.parse(value))
          }
          saving={setMutation.isPending}
          saveLabel="Save defaults"
        />
      </DialogContent>
    </Dialog>
  );
};
