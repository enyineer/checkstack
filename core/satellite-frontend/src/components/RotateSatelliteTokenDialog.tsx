import React, { useEffect, useState } from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  SatelliteApi,
  type SatelliteWithStatus,
} from "@checkstack/satellite-common";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  Button,
  FormError,
  Label,
  DialogCancel,
  Alert,
  CodeBlock,
  CopyableValue,
} from "@checkstack/ui";
import { extractErrorMessage } from "@checkstack/common";
import { RefreshCw } from "lucide-react";

interface Props {
  satellite: SatelliteWithStatus | undefined;
  onClose: () => void;
  onRotated: () => void;
}

interface RotatedCredentials {
  clientId: string;
  token: string;
}

/**
 * Two-phase dialog: confirm intent → rotate → reveal new credentials once.
 * Used for both ad-hoc resets and the GitOps "claim my token" workflow,
 * since GitOps-managed satellites never receive a token via YAML.
 */
export const RotateSatelliteTokenDialog: React.FC<Props> = ({
  satellite,
  onClose,
  onRotated,
}) => {
  const satelliteClient = usePluginClient(SatelliteApi);
  const [credentials, setCredentials] = useState<RotatedCredentials | undefined>();

  useEffect(() => {
    if (!satellite) setCredentials(undefined);
  }, [satellite]);

  const rotateMutation = satelliteClient.rotateSatelliteToken.useMutation({
    // A failed rotation is shown inline in the dialog.
    toast: { ok: "Satellite token rotated" },
    onSuccess: (data) => {
      setCredentials({
        clientId: data.satellite.id,
        token: data.token,
      });
      onRotated();
    },
  });

  const handleClose = () => {
    setCredentials(undefined);
    rotateMutation.reset();
    onClose();
  };

  const rotateError = rotateMutation.error
    ? extractErrorMessage(rotateMutation.error, "Could not rotate the token.")
    : undefined;

  if (!satellite) return null;

  if (credentials) {
    return (
      <Dialog open onOpenChange={handleClose}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>New token issued</DialogTitle>
            <DialogDescription>
              Save the new token securely. The previous token no longer works,
              and the new one will not be shown again.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4">
            <Alert variant="warning">
              Update the satellite&apos;s configuration with this token. Any
              running satellite still using the previous token will be
              disconnected.
            </Alert>

            <div className="grid gap-2">
              <Label>Client ID</Label>
              <CopyableValue value={credentials.clientId} label="client ID" />
            </div>

            <div className="grid gap-2">
              <Label>New token</Label>
              <CopyableValue value={credentials.token} label="token" />
            </div>

            <div className="grid gap-2 mt-2">
              <Label id="rotated-env-label">Environment variables</Label>
              <CodeBlock
                code={`CHECKSTACK_CORE_URL=<your-core-url>\nCHECKSTACK_SATELLITE_CLIENT_ID=${credentials.clientId}\nCHECKSTACK_SATELLITE_TOKEN=${credentials.token}`}
                ariaLabel="Environment variables"
                maxHeight="none"
              />
            </div>
          </div>

          <DialogFooter>
            <Button onClick={handleClose}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open onOpenChange={handleClose}>
      <DialogContent size="default">
        <DialogHeader>
          <DialogTitle>Rotate satellite token</DialogTitle>
          <DialogDescription>
            Issue a new token for &ldquo;{satellite.name}&rdquo;. The current
            token stops working immediately.
          </DialogDescription>
        </DialogHeader>

        <Alert variant="warning">
          Any running satellite using the previous token will be disconnected
          until reconfigured with the new one.
        </Alert>

        <FormError>{rotateError}</FormError>
        <DialogFooter>
          <DialogCancel
            onClick={handleClose}
            disabled={rotateMutation.isPending}
          >Cancel</DialogCancel>
          <Button
            type="button"
            onClick={() => rotateMutation.mutate({ id: satellite.id })}
            disabled={rotateMutation.isPending}
            autoFocus
          >
            <RefreshCw className="h-4 w-4 mr-2" />
            {rotateMutation.isPending ? "Rotating..." : "Rotate token"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
