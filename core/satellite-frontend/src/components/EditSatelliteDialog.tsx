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
  DurationInput,
  FormError,
  FormRow,
  Input,
  Label,
  Toggle,
  useSeedFormOnOpen,
  DialogCancel,
  SaveChangesButton,
  Panel,
} from "@checkstack/ui";
import {
  userFacingErrorText,
  formatDuration,
  CHANGES_SAVED,
} from "@checkstack/common";
import { OFFLINE_THRESHOLD_MS } from "@checkstack/satellite-common";
import { CapabilityExplainer } from "./CapabilityExplainer";
import { StrategyReadinessList } from "./StrategyReadinessList";
import { unreadyStrategies } from "../lib/strategy-readiness";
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
 * Edit a satellite's name and region. The token is untouched: "Replace token"
 * in the list issues a new one. Open when `satellite`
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
    toast: { ok: CHANGES_SAVED },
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
    ? userFacingErrorText({ error: updateMutation.error, fallback: "Could not save the satellite." })
    : undefined;

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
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
      {/* Top-anchored: the duration input and inline errors appear while the
          dialog is open. */}
      <DialogContent size="md" anchor="top">
        <DialogHeader>
          <DialogTitle>Edit satellite</DialogTitle>
          <DialogDescription>
            Change the satellite&apos;s name, region and when it counts as
            offline. Its token stays the same.
          </DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit}>
          <div className="grid gap-4">
            <FormRow label="Name" htmlFor="edit-sat-name" required error={nameError}>
              <Input
                id="edit-sat-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="EU West Production"
                aria-invalid={nameError ? true : undefined}
                autoFocus
              />
            </FormRow>

            <FormRow
              label="Region"
              htmlFor="edit-sat-region"
              required
              hint="Where the satellite runs, for example eu-west-1 or datacenter-fra."
              error={regionError}
            >
              <Input
                id="edit-sat-region"
                value={region}
                onChange={(e) => setRegion(e.target.value)}
                placeholder="eu-west-1"
                aria-invalid={regionError ? true : undefined}
              />
            </FormRow>

            <div className="grid gap-2">
              <Label htmlFor="edit-sat-threshold">Offline after</Label>
              <p className="text-xs text-muted-foreground">
                How long this satellite may stay silent before it counts as
                offline. Raise it for an unreliable connection: an offline
                satellite gets no health checks, and everyone who follows it is
                notified.
              </p>
              <Panel className="flex items-center justify-between gap-3">
                <span className="text-sm">
                  Use the default ({formatDuration({ ms: OFFLINE_THRESHOLD_MS })})
                </span>
                <Toggle
                  checked={useDefaultThreshold}
                  onCheckedChange={(checked) => {
                    setUseDefaultThreshold(checked);
                    if (!checked && thresholdMs === undefined) {
                      setThresholdMs(5 * 60_000);
                    }
                  }}
                  ariaLabel="Use the default"
                />
              </Panel>
              {!useDefaultThreshold && (
                <DurationInput
                  id="edit-sat-threshold"
                  storedAs="ms"
                  value={thresholdMs ?? null}
                  onValueChange={(next) => setThresholdMs(next ?? undefined)}
                  presets={OFFLINE_THRESHOLD_PRESETS}
                  min={OFFLINE_THRESHOLD_MIN}
                  max={OFFLINE_THRESHOLD_MAX}
                  unitAriaLabel="Offline after unit"
                  invalid={Boolean(thresholdError)}
                  ariaDescribedBy={
                    thresholdError ? "edit-sat-threshold-error" : undefined
                  }
                />
              )}
              <FormError id="edit-sat-threshold-error">{thresholdError}</FormError>
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-muted-foreground">
                  Tell me when this satellite goes offline
                </span>
                <FollowButton
                  target={satelliteTarget}
                  resourceKey={satellite.id}
                  label={satellite.name}
                />
              </div>
            </div>

            <Panel className="grid gap-2">
              <p className="text-sm font-medium">Extra features</p>
              <p className="text-xs text-muted-foreground">
                Reported by the satellite. Turn them on with the environment
                variables you start it with.
              </p>
              <CapabilityExplainer capabilities={satellite.capabilities} />
            </Panel>

            {unreadyStrategies({ satellite }).length > 0 && (
              <Panel className="grid gap-2">
                <p className="text-sm font-medium">Check types this satellite cannot run</p>
                <p className="text-xs text-muted-foreground">
                  Reported by the satellite. You cannot choose it for checks of
                  these types until this is fixed.
                </p>
                <StrategyReadinessList satellite={satellite} />
              </Panel>
            )}

            <FormError>{saveError}</FormError>
          </div>
          <DialogFooter>
            <DialogCancel
              onClick={onClose}
              disabled={updateMutation.isPending}
            >Cancel</DialogCancel>
            <SaveChangesButton
              dirty={
                name !== satellite.name ||
                region !== satellite.region ||
                (useDefaultThreshold ? null : (thresholdMs ?? null)) !==
                  (satellite.offlineThresholdMs ?? null)
              }
              pending={updateMutation.isPending}
            />
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
