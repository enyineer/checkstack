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
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  useToast,
  useSeedFormOnOpen,
} from "@checkstack/ui";
import { CapabilityExplainer } from "./CapabilityExplainer";
import {
  DEFAULT_THRESHOLD_VALUE,
  fromSelectValue,
  optionsWithCurrent,
  toSelectValue,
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
  const toast = useToast();

  const [name, setName] = useState("");
  const [region, setRegion] = useState("");
  const [thresholdValue, setThresholdValue] = useState(DEFAULT_THRESHOLD_VALUE);

  // Seed once when the dialog opens (satellite becomes defined) so an
  // in-flight background refetch of `satellite` doesn't wipe in-progress edits.
  useSeedFormOnOpen(!!satellite, () => {
    if (satellite) {
      setName(satellite.name);
      setRegion(satellite.region);
      setThresholdValue(
        toSelectValue({ offlineThresholdMs: satellite.offlineThresholdMs }),
      );
    }
  });

  const updateMutation = satelliteClient.updateSatellite.useMutation({
    toast: { ok: "Satellite updated", fail: "Failed to update satellite" },
    onSuccess: () => {
      onUpdated();
      onClose();
    },
  });

  const handleSubmit = () => {
    if (!satellite) return;
    if (!name.trim()) {
      toast.error("Name is required");
      return;
    }
    if (!region.trim()) {
      toast.error("Region is required");
      return;
    }

    updateMutation.mutate({
      id: satellite.id,
      name: name.trim(),
      region: region.trim(),
      // `null` clears the override back to the platform default - distinct
      // from omitting the field, which would leave it unchanged.
      offlineThresholdMs: fromSelectValue({ value: thresholdValue }),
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
            <Label htmlFor="edit-sat-name">Name</Label>
            <Input
              id="edit-sat-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="EU West Production"
            />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="edit-sat-region">Region</Label>
            <Input
              id="edit-sat-region"
              value={region}
              onChange={(e) => setRegion(e.target.value)}
              placeholder="eu-west-1"
            />
            <p className="text-xs text-muted-foreground">
              A descriptive identifier for the geographic location, e.g.
              &quot;eu-west-1&quot;, &quot;us-east-2&quot;, or
              &quot;datacenter-fra&quot;.
            </p>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="edit-sat-threshold">Offline after</Label>
            <Select value={thresholdValue} onValueChange={setThresholdValue}>
              <SelectTrigger id="edit-sat-threshold">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {optionsWithCurrent({
                  offlineThresholdMs: satellite.offlineThresholdMs,
                }).map((option) => (
                  <SelectItem
                    key={option.value ?? DEFAULT_THRESHOLD_VALUE}
                    value={
                      option.value === null
                        ? DEFAULT_THRESHOLD_VALUE
                        : String(option.value)
                    }
                  >
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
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

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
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
