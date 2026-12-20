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
  useToast,
} from "@checkstack/ui";
import { extractErrorMessage } from "@checkstack/common";
import {
  deriveSatelliteFormErrors,
  hasSatelliteFormErrors,
} from "./offline-threshold.logic";
import {
  buildSatelliteDeployCommand,
  SATELLITE_IMAGE_CHOICES,
  type SatelliteImageVariant,
} from "../lib/deploy-command";
import { Copy, AlertTriangle } from "lucide-react";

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
  const toast = useToast();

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
    toast: { ok: "Satellite created successfully" },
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

  const copyToClipboard = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${label} copied to clipboard`);
    } catch {
      toast.error("Failed to copy to clipboard");
    }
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
            <div className="rounded-md border border-warning/50 bg-warning/10 p-3 flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 text-warning mt-0.5 shrink-0" />
              <p className="text-sm text-warning">
                Copy and save both values now. The token cannot be retrieved
                after closing this dialog.
              </p>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="client-id">Client ID</Label>
              <div className="flex gap-2">
                <Input
                  id="client-id"
                  value={credentials.clientId}
                  readOnly
                  className="font-mono text-sm"
                />
                <Button
                  variant="secondary"
                  size="icon"
                  aria-label="Copy client ID"
                  onClick={() =>
                    void copyToClipboard(credentials.clientId, "Client ID")
                  }
                >
                  <Copy className="h-4 w-4" />
                </Button>
              </div>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="token">Token</Label>
              <div className="flex gap-2">
                <Input
                  id="token"
                  value={credentials.token}
                  readOnly
                  className="font-mono text-sm"
                />
                <Button
                  variant="secondary"
                  size="icon"
                  aria-label="Copy token"
                  onClick={() =>
                    void copyToClipboard(credentials.token, "Token")
                  }
                >
                  <Copy className="h-4 w-4" />
                </Button>
              </div>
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
                    href="/checkstack/user-guide/installation/images/"
                    target="_blank"
                    rel="noreferrer"
                    className="underline"
                  >
                    Which image do I need?
                  </a>
                </p>
              </div>
              <div className="flex items-center justify-between">
                <Label id="sat-deploy-command-label">Deploy command</Label>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label="Copy deploy command"
                  onClick={() =>
                    void copyToClipboard(deployCommand, "Deploy command")
                  }
                >
                  <Copy className="mr-2 h-4 w-4" />
                  Copy
                </Button>
              </div>
              <pre
                aria-labelledby="sat-deploy-command-label"
                className="min-w-0 max-w-full rounded-md bg-surface-inset p-3 text-xs font-mono overflow-x-auto whitespace-pre"
              >
                {deployCommand}
              </pre>
              <div className="rounded-md border border-warning/50 bg-warning/10 p-3 flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 text-warning mt-0.5 shrink-0" />
                <p className="text-sm text-warning">
                  The two <code>--security-opt</code> flags are required: a
                  satellite runs script-based health checks in a fail-closed
                  sandbox and will refuse to execute them without these
                  relaxations. If you cannot ship the profile file, use{" "}
                  <code>--security-opt seccomp=unconfined</code> instead.{" "}
                  <a
                    href="/checkstack/developer-guide/security/script-sandbox/"
                    target="_blank"
                    rel="noreferrer"
                    className="underline"
                  >
                    Learn more
                  </a>
                  .
                </p>
              </div>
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
      <DialogContent size="default" anchor="top">
        <DialogHeader>
          <DialogTitle>Add satellite</DialogTitle>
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
            <Button
              type="button"
              variant="ghost"
              onClick={handleClose}
              disabled={createMutation.isPending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={createMutation.isPending}>
              {createMutation.isPending ? "Adding..." : "Add satellite"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
