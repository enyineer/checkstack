import { doneText } from "@checkstack/common";
import React, { useMemo, useState } from "react";
import { KeyRound, Plus } from "lucide-react";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  AuthApi,
  DEFAULT_PERSONAL_ACCESS_TOKEN_DAYS,
  type PersonalAccessToken,
} from "@checkstack/auth-common";
import {
  Button,
  useConfirm,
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
  StatusBadge,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  formatDate,
  formatRelativeTime,
  QueryBoundary,
  DialogCancel,
  FormError,
  NoValue,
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
  const [name, setName] = useState("");
  const [days, setDays] = useState(DEFAULT_PERSONAL_ACCESS_TOKEN_DAYS);
  const [touched, setTouched] = useState(false);
  const [created, setCreated] = useState<string>();
  const createMutation = authClient.createPersonalAccessToken.useMutation({
    toast: { fail: "Could not create the token" },
    onSuccess: (result) => setCreated(result.token),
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
            {created ? "Copy your new token" : "New API token"}
          </DialogTitle>
          <DialogDescription>
            {created
              ? "This is the only time the token is shown. Store it somewhere safe, such as your CI secret store."
              : "The token acts as you, with your permissions. Use it like a password in scripts and AI tools."}
          </DialogDescription>
        </DialogHeader>
        {created ? (
          <CopyableValue value={created} noun="API token" shownOnce />
        ) : (
          <form noValidate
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
                <FormError>{nameError}</FormError>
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
              <DialogCancel onClick={() => close(false)}>Cancel</DialogCancel>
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
                <StatusBadge status={status.status} size="sm" label={status.label} />
              </TableCell>
              <TableCell className="text-muted-foreground">
                {token.lastUsedAt
                  ? formatRelativeTime(token.lastUsedAt)
                  : <NoValue word="Never" />}
              </TableCell>
              <TableCell className="numeric text-muted-foreground">
                {formatDate(token.expiresAt)}
              </TableCell>
              <TableCell>
                {token.status === "active" && (
                  <Button
                    variant="secondary"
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
  const [creating, setCreating] = useState(false);
  const confirm = useConfirm();
  const tokensRead = authClient.listPersonalAccessTokens.useGatedQuery({});
  const revokeMutation = authClient.revokePersonalAccessToken.useMutation({
    toast: { ok: doneText({ thing: "Token", done: "revoked" }), fail: "Could not revoke the token" },
  });
  const requestRevoke = async (token: PersonalAccessToken) => {
    const confirmed = await confirm.confirmAction({
      action: "revoke",
      type: "token",
      name: token.name,
      effect: "Anything that uses it stops working at once. This cannot be undone.",
    });
    if (confirmed) revokeMutation.mutate({ id: token.id });
  };

  return (
    <SettingsPageLayout
      width="table"
      title="API tokens"
      loading={tokensRead.state === "loading"}
      createAction={<Button onClick={() => setCreating(true)}>
          <Plus className="h-4 w-4" />
          New token
        </Button>}
    >
      <SettingsSection
        id="tokens"
        title="Personal access tokens"
        description="Anything using a token can do what you can do. Revoke a token as soon as you stop using it."
      >
        <QueryBoundary
          query={tokensRead}
          resource="your API tokens"
          isEmpty={(data) => data.tokens.length === 0}
          empty={
            <EmptyState
              embedded
              icon={<KeyRound className="h-10 w-10" />}
              title="No API tokens yet"
              description="Create a token for a script, a CI job or an MCP client."
              actions={<Button onClick={() => setCreating(true)}>
          <Plus className="h-4 w-4" />
          New token
        </Button>}
              ownsCreateAction
            />
          }
        >
          {(data) => (
            <TokenTable
              tokens={sortTokens(data.tokens)}
              onRevoke={(token) => void requestRevoke(token)}
            />
          )}
        </QueryBoundary>
      </SettingsSection>
      <CreateTokenDialog open={creating} onOpenChange={setCreating} />
    </SettingsPageLayout>
  );
}
