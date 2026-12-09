import React, { useMemo, useState } from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  AuthApi,
  DEFAULT_PERSONAL_ACCESS_TOKEN_DAYS,
  type PersonalAccessToken,
} from "@checkstack/auth-common";
import {
  Button,
  ConfirmationModal,
  CopyableValue,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsPageLayout,
  SettingsSection,
  StatusPill,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  formatDate,
  formatRelativeTime,
  toastError,
  useToast,
} from "@checkstack/ui";
import {
  EXPIRY_CHOICES,
  sortTokens,
  tokenStatusDisplay,
  validateTokenName,
} from "./apiTokens.logic";

function CreateTokenDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}): React.ReactElement {
  const authClient = usePluginClient(AuthApi);
  const toast = useToast();
  const [name, setName] = useState("");
  const [days, setDays] = useState(DEFAULT_PERSONAL_ACCESS_TOKEN_DAYS);
  const [touched, setTouched] = useState(false);
  const [created, setCreated] = useState<string>();
  const createMutation = authClient.createPersonalAccessToken.useMutation({
    onSuccess: (result) => setCreated(result.token),
    onError: (error) => toastError(toast, "Could not create the token", error),
  });
  const nameError = validateTokenName(name);

  const close = (next: boolean) => {
    if (!next) {
      setName("");
      setDays(DEFAULT_PERSONAL_ACCESS_TOKEN_DAYS);
      setTouched(false);
      setCreated(undefined);
    }
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {created ? "Copy your new token" : "Create an API token"}
          </DialogTitle>
          <DialogDescription>
            {created
              ? "This is the only time the token is shown. Store it somewhere safe, such as your CI secret store."
              : "The token acts as you, with your permissions. Use it as a bearer token on the API or the MCP endpoint."}
          </DialogDescription>
        </DialogHeader>
        {created ? (
          <CopyableValue value={created} label="API token" shownOnce />
        ) : (
          <form
            id="create-api-token"
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              setTouched(true);
              if (nameError) return;
              createMutation.mutate({
                name: name.trim(),
                expiresInDays: days,
              });
            }}
          >
            <div className="space-y-2" id="field-name">
              <Label htmlFor="api-token-name">Token name</Label>
              <Input
                id="api-token-name"
                value={name}
                placeholder="e.g. deploy pipeline"
                onChange={(event) => setName(event.target.value)}
                onBlur={() => setTouched(true)}
                aria-invalid={touched && nameError !== undefined}
              />
              {touched && nameError && (
                <p className="text-sm text-destructive">{nameError}</p>
              )}
            </div>
            <div className="space-y-2" id="field-expires-in-days">
              <Label htmlFor="api-token-expiry">Expires in</Label>
              <Select
                value={String(days)}
                onValueChange={(value) => setDays(Number(value))}
              >
                <SelectTrigger id="api-token-expiry">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {EXPIRY_CHOICES.map((choice) => (
                    <SelectItem key={choice} value={String(choice)}>
                      {choice} days
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Every token expires. Create a new one before it does.
              </p>
            </div>
          </form>
        )}
        <DialogFooter>
          {created ? (
            <Button onClick={() => close(false)}>Done</Button>
          ) : (
            <>
              <Button variant="outline" onClick={() => close(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                form="create-api-token"
                disabled={createMutation.isPending}
              >
                {createMutation.isPending ? "Creating..." : "Create token"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TokenTable({
  tokens,
  onRevoke,
}: {
  tokens: readonly PersonalAccessToken[];
  onRevoke: (token: PersonalAccessToken) => void;
}): React.ReactElement {
  const now = useMemo(() => new Date(), []);
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Token</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Last used</TableHead>
          <TableHead>Expires</TableHead>
          <TableHead className="w-0">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {tokens.map((token) => {
          const status = tokenStatusDisplay({ token, now });
          return (
            <TableRow key={token.id}>
              <TableCell className="font-bold">{token.name}</TableCell>
              <TableCell className="font-mono text-xs text-muted-foreground">
                {token.prefix}...
              </TableCell>
              <TableCell>
                <StatusPill status={status.status}>{status.label}</StatusPill>
              </TableCell>
              <TableCell className="text-muted-foreground">
                {token.lastUsedAt
                  ? formatRelativeTime(token.lastUsedAt)
                  : "Never"}
              </TableCell>
              <TableCell className="numeric text-muted-foreground">
                {formatDate(token.expiresAt)}
              </TableCell>
              <TableCell>
                {token.status === "active" && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => onRevoke(token)}
                  >
                    Revoke
                  </Button>
                )}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

/**
 * Settings > Personal > API tokens: the caller's own personal access tokens.
 * Self-service procedures only (always scoped to the caller), so every
 * signed-in user may use the page. The token secret is shown exactly once,
 * in the create dialog.
 */
export function ApiTokensPage(): React.ReactElement {
  const authClient = usePluginClient(AuthApi);
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<PersonalAccessToken>();
  const { data, isLoading } = authClient.listPersonalAccessTokens.useQuery({});
  const revokeMutation = authClient.revokePersonalAccessToken.useMutation({
    onSuccess: () => {
      toast.success("Token revoked");
      setRevoking(undefined);
    },
    onError: (error) => toastError(toast, "Could not revoke the token", error),
  });
  const tokens = useMemo(() => sortTokens(data?.tokens ?? []), [data]);

  return (
    <SettingsPageLayout
      title="API tokens"
      loading={isLoading}
      actions={<Button onClick={() => setCreating(true)}>Create token</Button>}
    >
      <SettingsSection
        id="tokens"
        title="Personal access tokens"
        description="Anything using a token can do what you can do. Revoke a token as soon as you stop using it."
      >
        {tokens.length === 0 ? (
          <EmptyState
            title="No API tokens yet"
            description="Create a token for a script, a CI job or an MCP client."
          />
        ) : (
          <TokenTable tokens={tokens} onRevoke={setRevoking} />
        )}
      </SettingsSection>
      <CreateTokenDialog open={creating} onOpenChange={setCreating} />
      <ConfirmationModal
        isOpen={revoking !== undefined}
        onClose={() => setRevoking(undefined)}
        onConfirm={() => {
          if (revoking) revokeMutation.mutate({ id: revoking.id });
        }}
        title="Revoke this token?"
        message={`Anything using "${revoking?.name ?? ""}" stops working immediately. This cannot be undone.`}
        confirmText="Revoke token"
        variant="danger"
        isLoading={revokeMutation.isPending}
      />
    </SettingsPageLayout>
  );
}
