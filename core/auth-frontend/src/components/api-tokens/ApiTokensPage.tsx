import { countLabel, doneText } from "@checkstack/common";
import React, { useState } from "react";
import { KeyRound, Plus } from "lucide-react";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  AuthApi,
  DEFAULT_PERSONAL_ACCESS_TOKEN_DAYS,
  type PersonalAccessToken,
} from "@checkstack/auth-common";
import {
  Button,
  DataTable,
  Dialog,
  DialogCancel,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  FormRow,
  Input,
  LoadingSpinner,
  OnOffBadge,
  QueryBoundary,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsPageLayout,
  ShownOnceDialog,
  StatusBadge,
  timeColumn,
  useConfirm,
  type ListColumns,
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

  const close = () => {
    setName("");
    setDays(DEFAULT_PERSONAL_ACCESS_TOKEN_DAYS);
    setTouched(false);
    setCreated(undefined);
    onOpenChange(false);
  };

  if (created) {
    return (
      <ShownOnceDialog
        open={open}
        onOpenChange={(next) => !next && close()}
        noun="API token"
        value={created}
        hint="Whoever has it can do what you can do."
      />
    );
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New API token</DialogTitle>
          <DialogDescription>
            A script or program with this token can do what you can do.
          </DialogDescription>
        </DialogHeader>
        <form
          noValidate
          id="create-api-token"
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            setTouched(true);
            if (nameError) return;
            createMutation.mutate({ name: name.trim(), expiresInDays: days });
          }}
        >
          <FormRow
            label="Name"
            htmlFor="api-token-name"
            required
            hint="Say what uses it, so you know later which one to revoke."
            error={touched ? nameError : undefined}
          >
            <Input
              id="api-token-name"
              value={name}
              placeholder="Deploy pipeline"
              onChange={(event) => setName(event.target.value)}
              aria-invalid={touched && nameError !== undefined}
            />
          </FormRow>
          <FormRow
            label="Expires after"
            htmlFor="api-token-expiry"
            hint="Every token expires. Create a new one before it does."
          >
            <Select value={String(days)} onValueChange={(value) => setDays(Number(value))}>
              <SelectTrigger id="api-token-expiry">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {EXPIRY_CHOICES.map((choice) => (
                  <SelectItem key={choice} value={String(choice)}>
                    {countLabel({ count: choice, singular: "day" })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormRow>
        </form>
        <DialogFooter>
          <DialogCancel onClick={close}>Cancel</DialogCancel>
          <Button
            type="submit"
            form="create-api-token"
            disabled={createMutation.isPending}
          >
            {createMutation.isPending ? "Creating..." : "Create token"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function tokenColumns({
  now,
  onRevoke,
}: {
  now: Date;
  onRevoke: (token: PersonalAccessToken) => void;
}): ListColumns<PersonalAccessToken> {
  return {
    name: { text: (token) => token.name },
    status: {
      cell: (token) => {
        const status = tokenStatusDisplay({ token, now });
        return status ? (
          <StatusBadge status={status.status} size="sm" label={status.label} />
        ) : (
          <OnOffBadge size="sm" on />
        );
      },
    },
    facts: [
      {
        id: "token",
        header: "Starts with",
        priority: "low",
        card: true,
        width: "9rem",
        cell: (token) => (
          <span className="font-mono text-xs text-muted-foreground">{token.prefix}</span>
        ),
      },
      timeColumn({
        id: "lastUsed",
        header: "Last used",
        value: (token) => token.lastUsedAt,
        empty: "Never",
      }),
      timeColumn({
        id: "expires",
        header: "Expires",
        value: (token) => token.expiresAt,
        mode: "date",
      }),
    ],
    actions: (token) =>
      token.status === "active"
        ? { primary: { kind: "revoke", onClick: () => onRevoke(token) } }
        : undefined,
  };
}

/**
 * Settings > Personal > API tokens: the caller's own tokens.
 * Self-service procedures only (always scoped to the caller), so every
 * signed-in user may use the page. The token secret is shown exactly once,
 * in `ShownOnceDialog`.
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

  const now = React.useMemo(() => new Date(), []);
  const columns = tokenColumns({ now, onRevoke: (token) => void requestRevoke(token) });
  const newToken = (
    <Button onClick={() => setCreating(true)}>
      <Plus className="h-4 w-4" />
      New token
    </Button>
  );

  return (
    <SettingsPageLayout
      width="table"
      title="API tokens"
      loading={tokensRead.state === "loading"}
      createAction={newToken}
    >
      <QueryBoundary
        query={tokensRead}
        resource="your API tokens"
        loading={
          <div className="flex justify-center py-8">
            <LoadingSpinner />
          </div>
        }
        isEmpty={(data) => data.tokens.length === 0}
        empty={
          <EmptyState
            icon={<KeyRound className="h-10 w-10" />}
            title="No API tokens yet"
            description="A token lets a script or another program use Checkstack as you."
            actions={newToken}
            ownsCreateAction
          />
        }
      >
        {(data) => (
          <DataTable
            noun={{ singular: "API token", plural: "API tokens" }}
            data={sortTokens(data.tokens)}
            columns={columns}
            getRowId={(token) => token.id}
          />
        )}
      </QueryBoundary>
      <CreateTokenDialog open={creating} onOpenChange={setCreating} />
    </SettingsPageLayout>
  );
}
