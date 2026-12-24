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
  Label,
  SegmentedControl,
  DialogCancel,
  linkClass,
  Alert,
  CodeBlock,
  CopyableValue,
} from "@checkstack/ui";
import { APP_DOC_SLUGS, docsPath, extractErrorMessage } from "@checkstack/common";
import {
  deriveSatelliteFormErrors,
  hasSatelliteFormErrors,
} from "./offline-threshold.logic";
import {
  buildSatelliteDeployCommand,
  SATELLITE_IMAGE_CHOICES,
  type SatelliteImageVariant,
} from "../lib/deploy-command";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void;
}

interface CreatedCredentials {
  clientId: string;
  token: string;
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
    CreatedCredentials | undefined
  >();
  // Inline errors after the first submit; a failed create is shown in the form.
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [imageVariant, setImageVariant] =
    useState<SatelliteImageVariant>("standard");

  const createMutation = satelliteClient.createSatellite.useMutation({
    // The dialog shows the new token, so no toast on top of it.
    onSuccess: (data) => {
      setCredentials({
        clientId: data.satellite.id,
        token: data.token,
      });
      onCreated();
    },
  });

  const errors = deriveSatelliteFormErrors({ name, region });
  const nameError = submitAttempted ? errors.name : undefined;
  const regionError = submitAttempted ? errors.region : undefined;
  const saveError = createMutation.error
    ? extractErrorMessage(createMutation.error, "Could not create the satellite.")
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
    setImageVariant("standard");
    setSubmitAttempted(false);
    createMutation.reset();
    onOpenChange(false);
  };

  // After creation, show credentials + a ready-to-run deploy command.
  if (credentials) {
    const deployCommand = buildSatelliteDeployCommand({
      variant: imageVariant,
      clientId: credentials.clientId,
      token: credentials.token,
    });
    const imageChoice = SATELLITE_IMAGE_CHOICES.find(
      (choice) => choice.value === imageVariant,
    );
    return (
      <Dialog open={open} onOpenChange={handleClose}>
        {/* Wide: the deploy command is long and must stay readable. */}
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>Satellite created</DialogTitle>
            <DialogDescription>
              Save these credentials securely. The token will not be shown again.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4">
            <Alert tone="warning">
              Copy and save both values now. The token cannot be retrieved
              after closing this dialog.
            </Alert>

            <div className="grid gap-2">
              <Label>Client ID</Label>
              <CopyableValue value={credentials.clientId} noun="client ID" />
            </div>

            <div className="grid gap-2">
              <Label>Token</Label>
              <CopyableValue value={credentials.token} noun="token" />
            </div>

            <div className="grid min-w-0 gap-2 mt-2">
              <div className="grid min-w-0 gap-2">
                <Label id="sat-image-label">Image</Label>
                <SegmentedControl
                  className="justify-self-start"
                  ariaLabel="Satellite image"
                  size="sm"
                  value={imageVariant}
                  options={SATELLITE_IMAGE_CHOICES.map(({ value, label }) => ({
                    value,
                    label,
                  }))}
                  onValueChange={setImageVariant}
                />
                <p
                  className="text-xs text-muted-foreground"
                  data-testid="sat-image-description"
                >
                  {imageChoice?.description}{" "}
                  <a
                    href={docsPath({ slug: APP_DOC_SLUGS.satelliteImages })}
                    target="_blank"
                    rel="noreferrer"
                    className={linkClass}
                  >
                    Which image do I need?
                  </a>
                </p>
              </div>
              <Label id="sat-deploy-command-label">Deploy command</Label>
              <CodeBlock
                code={deployCommand}
                ariaLabel="Deploy command"
                copyNoun="deploy command"
                maxHeight="none"
              />
              <Alert tone="warning">
                  The two <code>--security-opt</code> flags are required: a
                  satellite runs script-based health checks in a fail-closed
                  sandbox and will refuse to execute them without these
                  relaxations. If you cannot ship the profile file, use{" "}
                  <code>--security-opt seccomp=unconfined</code> instead.{" "}
                  <a
                    href={docsPath({ slug: APP_DOC_SLUGS.scriptSandbox })}
                    target="_blank"
                    rel="noreferrer"
                    className={linkClass}
                  >
                    Learn more
                  </a>
                  .
              </Alert>
            </div>
          </div>

          <DialogFooter>
            <Button onClick={handleClose}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  // Creation form
  return (
    <Dialog open={open} onOpenChange={handleClose}>
      {/* Top-anchored: inline errors appear while the dialog is open. */}
      <DialogContent size="md" anchor="top">
        <DialogHeader>
          <DialogTitle>New satellite</DialogTitle>
          <DialogDescription>
            Register a satellite to run health checks from a remote location.
            You get its credentials and a deploy command next.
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
              hint="Where the satellite runs, e.g. eu-west-1, us-east-2 or datacenter-fra."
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
