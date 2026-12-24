import React, { useState } from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import { SatelliteApi } from "@checkstack/satellite-common";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  Button,
  FormError,
  FormRow,
  Input,
  DialogCancel,
} from "@checkstack/ui";
import { userFacingErrorText } from "@checkstack/common";
import {
  deriveSatelliteFormErrors,
  hasSatelliteFormErrors,
} from "./offline-threshold.logic";
import { SatelliteTokenDialog, type SatelliteCredentials } from "./SatelliteTokenDialog";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void;
}

export const CreateSatelliteDialog: React.FC<Props> = ({
  open,
  onOpenChange,
  onCreated,
}) => {
  const satelliteClient = usePluginClient(SatelliteApi);

  const [name, setName] = useState("");
  const [region, setRegion] = useState("");
  const [credentials, setCredentials] = useState<
    SatelliteCredentials | undefined
  >();
  // Inline errors after the first submit; a failed create is shown in the form.
  const [submitAttempted, setSubmitAttempted] = useState(false);

  const createMutation = satelliteClient.createSatellite.useMutation({
    // The dialog shows the new token, so no toast on top of it.
    onSuccess: (data) => {
      setCredentials({
        clientId: data.satellite.id,
        token: data.token,
        imageTag: data.imageTag,
      });
      onCreated();
    },
  });

  const errors = deriveSatelliteFormErrors({ name, region });
  const nameError = submitAttempted ? errors.name : undefined;
  const regionError = submitAttempted ? errors.region : undefined;
  const saveError = createMutation.error
    ? userFacingErrorText({ error: createMutation.error, fallback: "Could not create the satellite." })
    : undefined;

  const handleSubmit = (event?: React.FormEvent) => {
    event?.preventDefault();
    setSubmitAttempted(true);
    if (hasSatelliteFormErrors(errors)) return;

    createMutation.mutate({
      name: name.trim(),
      region: region.trim(),
      tags: {},
    });
  };

  const handleClose = () => {
    setName("");
    setRegion("");
    setCredentials(undefined);
    setSubmitAttempted(false);
    createMutation.reset();
    onOpenChange(false);
  };

  if (credentials) {
    return <SatelliteTokenDialog {...credentials} onClose={handleClose} />;
  }

  // Creation form
  return (
    <Dialog open={open} onOpenChange={handleClose}>
      {/* Top-anchored: inline errors appear while the dialog is open. */}
      <DialogContent size="md" anchor="top">
        <DialogHeader>
          <DialogTitle>New satellite</DialogTitle>
          <DialogDescription>
            A satellite runs health checks from another network. Next you get a
            command that starts it.
          </DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit}>
          <div className="grid gap-4">
            <FormRow label="Name" htmlFor="sat-name" required error={nameError}>
              <Input
                id="sat-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="EU West Production"
                aria-invalid={nameError ? true : undefined}
                autoFocus
              />
            </FormRow>

            <FormRow
              label="Region"
              htmlFor="sat-region"
              required
              hint="Where the satellite runs, for example eu-west-1 or datacenter-fra."
              error={regionError}
            >
              <Input
                id="sat-region"
                value={region}
                onChange={(e) => setRegion(e.target.value)}
                placeholder="eu-west-1"
                aria-invalid={regionError ? true : undefined}
              />
            </FormRow>

            <FormError>{saveError}</FormError>
          </div>
          <DialogFooter>
            <DialogCancel
              onClick={handleClose}
              disabled={createMutation.isPending}
            >Cancel</DialogCancel>
            <Button type="submit" disabled={createMutation.isPending}>
              {createMutation.isPending ? "Creating..." : "Create satellite"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
