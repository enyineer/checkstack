import { resolveRoute } from "@checkstack/common";
import React, { useState } from "react";
import { useApi, usePluginClient, accessApiRef } from "@checkstack/frontend-api";
import {
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  Input,
  Label,
  Textarea,
  FormError,
  useToast,
  toastError,
} from "@checkstack/ui";
import {
  TeamOwnershipPicker,
  teamCreateErrorMessage,
} from "@checkstack/auth-frontend";
import { MetricstreamApi, metricstreamAccess, metricstreamRoutes } from "@checkstack/metricstream-common";
import { StreamEnvironmentField } from "@checkstack/catalog-frontend";
import { useNavigate } from "react-router";

export interface CreateStreamDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Create-stream dialog. The submit is gated on the contract-derived create
 * verdict via `useGatedMutation(createStream)` so the button can never drift
 * from the call it guards, and a team-scoped creator picks the owning team.
 */
export function CreateStreamDialog({
  open,
  onOpenChange,
}: CreateStreamDialogProps) {
  const client = usePluginClient(MetricstreamApi);
  const accessApi = useApi(accessApiRef);
  const toast = useToast();
  const navigate = useNavigate();

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [environmentId, setEnvironmentId] = useState<string | null>(null);
  const [ownerTeamId, setOwnerTeamId] = useState<string | null>(null);
  const [ownerTeamError, setOwnerTeamError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);

  // Global manage verdict drives whether the creator may make a global stream.
  const { allowed: allowGlobal } = accessApi.useAccess(metricstreamAccess.manage);

  const createMutation = client.createStream.useGatedMutation({
    onSuccess: (stream) => {
      toast.success(`Created ${stream.name}`);
      reset();
      onOpenChange(false);
      navigate(resolveRoute(metricstreamRoutes.routes.detail, { streamId: stream.id }));
    },
    onError: (error) => {
      const inline = teamCreateErrorMessage(error);
      if (inline) {
        setOwnerTeamError(inline);
        return;
      }
      toastError(toast, "Failed to create stream", error);
    },
  });

  const reset = () => {
    setName("");
    setDescription("");
    setEnvironmentId(null);
    setOwnerTeamId(null);
    setOwnerTeamError(null);
    setNameError(null);
  };

  const handleClose = (next: boolean) => {
    if (!next) reset();
    onOpenChange(next);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setOwnerTeamError(null);
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      setNameError("Name is required");
      return;
    }
    setNameError(null);
    createMutation.mutate({
      name: trimmed,
      description: description.trim() || undefined,
      environmentId: environmentId ?? undefined,
      teamId: ownerTeamId ?? undefined,
    });
  };

  const saving = createMutation.isPending;

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent size="default">
        <DialogHeader>
          <DialogTitle>New metric stream</DialogTitle>
          <DialogDescription>
            A stream receives your metrics over OTLP, native JSON or Prometheus
            scraping. Mint a source token or add a scrape target after creating
            it to start ingesting.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="metricstream-name">Name</Label>
            <Input
              id="metricstream-name"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (nameError) setNameError(null);
              }}
              placeholder="checkout-service"
              autoFocus
              maxLength={255}
              required
            />
            {nameError && <FormError>{nameError}</FormError>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="metricstream-description">Description</Label>
            <Textarea
              id="metricstream-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Application metrics from the checkout service"
              rows={2}
              maxLength={2000}
            />
          </div>

          <StreamEnvironmentField
            id="metricstream-environment"
            value={environmentId}
            onChange={setEnvironmentId}
          />

          <TeamOwnershipPicker
            value={ownerTeamId}
            onChange={(id) => {
              setOwnerTeamId(id);
              setOwnerTeamError(null);
            }}
            allowGlobal={allowGlobal}
            error={ownerTeamError}
          />

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => handleClose(false)}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Creating..." : "Create stream"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
