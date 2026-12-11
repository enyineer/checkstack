import React, { useState } from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  SatelliteApi,
  satelliteTarget,
  type SatelliteWithStatus,
} from "@checkstack/satellite-common";
import { FollowButton } from "@checkstack/notification-frontend";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  Button,
  DurationInput,
  FormError,
  Input,
  Label,
  Toggle,
  useSeedFormOnOpen,
} from "@checkstack/ui";
import {
  extractErrorMessage,
  formatDuration,
} from "@checkstack/common";
import { OFFLINE_THRESHOLD_MS } from "@checkstack/satellite-common";
import { CapabilityExplainer } from "./CapabilityExplainer";
import {
  OFFLINE_THRESHOLD_MAX,
  OFFLINE_THRESHOLD_MIN,
  OFFLINE_THRESHOLD_PRESETS,
  deriveSatelliteFormErrors,
  hasSatelliteFormErrors,
} from "./offline-threshold.logic";

interface Props {
  satellite: SatelliteWithStatus | undefined;
  onClose: () => void;
  onUpdated: () => void;
}

/**
 * Edit a satellite's name and region. The token is untouched - use
 * `RotateSatelliteTokenDialog` to issue a new one. Open when `satellite`
 * is defined; the fields re-seed whenever the target satellite changes.
 */
export const EditSatelliteDialog: React.FC<Props> = ({
  satellite,
  onClose,
  onUpdated,
}) => {
  const satelliteClient = usePluginClient(SatelliteApi);

  const [name, setName] = useState("");
  const [region, setRegion] = useState("");
  // Offline tolerance: the platform default, or an override (milliseconds).
  const [useDefaultThreshold, setUseDefaultThreshold] = useState(true);
  const [thresholdMs, setThresholdMs] = useState<number | undefined>();
  const [submitAttempted, setSubmitAttempted] = useState(false);

  // Seed once when the dialog opens (satellite becomes defined) so an
  // in-flight background refetch of `satellite` doesn't wipe in-progress edits.
  useSeedFormOnOpen(!!satellite, () => {
    if (satellite) {
      setName(satellite.name);
      setRegion(satellite.region);
      const stored = satellite.offlineThresholdMs ?? undefined;
      setUseDefaultThreshold(stored === undefined);
      setThresholdMs(stored);
      setSubmitAttempted(false);
    }
  });

  const updateMutation = satelliteClient.updateSatellite.useMutation({
    // A failed save is shown inline in the dialog.
    toast: { ok: "Satellite updated" },
    onSuccess: () => {
      onUpdated();
      onClose();
    },
  });

  const errors = deriveSatelliteFormErrors({
    name,
    region,
    threshold: useDefaultThreshold
      ? { useDefault: true }
      : { useDefault: false, ms: thresholdMs },
  });
  const nameError = submitAttempted ? errors.name : undefined;
  const regionError = submitAttempted ? errors.region : undefined;
  const thresholdError = submitAttempted ? errors.offlineThreshold : undefined;
  const saveError = updateMutation.error
    ? extractErrorMessage(updateMutation.error, "Could not save the satellite.")
    : undefined;

  const handleSubmit = () => {
    if (!satellite) return;
    setSubmitAttempted(true);
    if (hasSatelliteFormErrors(errors)) return;

    updateMutation.mutate({
      id: satellite.id,
      name: name.trim(),
      region: region.trim(),
      // `null` clears the override back to the platform default - distinct
      // from omitting the field, which would leave it unchanged.
      offlineThresholdMs: useDefaultThreshold ? null : thresholdMs,
    });
  };

  if (!satellite) return null;

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit satellite</DialogTitle>
          <DialogDescription>
            Update the satellite&apos;s name and region. The token is not
            affected.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 py-4">
          <div className="grid gap-2">
            <Label htmlFor="edit-sat-name" required>
              Name
            </Label>
            <Input
              id="edit-sat-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="EU West Production"
              aria-invalid={nameError ? true : undefined}
              aria-describedby={nameError ? "edit-sat-name-error" : undefined}
            />
            <FormError id="edit-sat-name-error">{nameError}</FormError>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="edit-sat-region" required>
              Region
            </Label>
            <Input
              id="edit-sat-region"
              value={region}
              onChange={(e) => setRegion(e.target.value)}
              placeholder="eu-west-1"
              aria-invalid={regionError ? true : undefined}
              aria-describedby={regionError ? "edit-sat-region-error" : undefined}
            />
            <FormError id="edit-sat-region-error">{regionError}</FormError>
            <p className="text-xs text-muted-foreground">
              A descriptive identifier for the geographic location, e.g.
              &quot;eu-west-1&quot;, &quot;us-east-2&quot;, or
              &quot;datacenter-fra&quot;.
            </p>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="edit-sat-threshold">Offline after</Label>
            <div className="flex items-center justify-between gap-3 rounded-lg border bg-card p-3">
              <span className="text-sm">
                Use the platform default ({formatDuration({ ms: OFFLINE_THRESHOLD_MS })})
              </span>
              <Toggle
                checked={useDefaultThreshold}
                onCheckedChange={(checked) => {
                  setUseDefaultThreshold(checked);
                  if (!checked && thresholdMs === undefined) {
                    setThresholdMs(5 * 60_000);
                  }
                }}
                aria-label="Use the platform default"
              />
            </div>
            {!useDefaultThreshold && (
              <DurationInput
                id="edit-sat-threshold"
                storedAs="ms"
                value={thresholdMs}
                onChange={setThresholdMs}
                presets={OFFLINE_THRESHOLD_PRESETS}
                min={OFFLINE_THRESHOLD_MIN}
                max={OFFLINE_THRESHOLD_MAX}
                unitAriaLabel="Offline after unit"
                invalid={Boolean(thresholdError)}
                aria-describedby={
                  thresholdError ? "edit-sat-threshold-error" : undefined
                }
              />
            )}
            <FormError id="edit-sat-threshold-error">{thresholdError}</FormError>
            <p className="text-xs text-muted-foreground">
              How long this satellite may go without a heartbeat before it is
              reported offline. Raise it for a link known to be flaky; a
              satellite reported offline stops being sent health checks, and
              notifies everyone who follows it.
            </p>
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-muted-foreground">
                Your connectivity alerts for this satellite
              </span>
              <FollowButton
                target={satelliteTarget}
                resourceKey={satellite.id}
                label={satellite.name}
              />
            </div>
          </div>

          <div className="grid gap-2 rounded-lg border bg-card p-3">
            <Label>Capabilities</Label>
            <p className="text-xs text-muted-foreground">
              Advertised by the satellite agent on connect. Read-only - enable
              them via the agent&apos;s environment configuration.
            </p>
            <CapabilityExplainer capabilities={satellite.capabilities} />
          </div>
        </div>

        <FormError>{saveError}</FormError>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={handleSubmit} disabled={updateMutation.isPending}>
            {updateMutation.isPending ? "Saving..." : "Save changes"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
