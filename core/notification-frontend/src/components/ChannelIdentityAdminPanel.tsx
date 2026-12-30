import { useEffect, useState } from "react";
import { LogIn, RefreshCw, Users } from "lucide-react";
import {
  Button,
  Card,
  Checkbox,
  useConfirm,
  CopyableValue,
  Input,
  Label,
  LoadingSpinner,
  QueryErrorState,
  SettingsSaveBar,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  formatDate,
  useInitOnceForKey,
  useToast,
  toastSuccess,
  FormError,
  Panel,
  Subheading,
} from "@checkstack/ui";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { NotificationApi } from "@checkstack/notification-common";
import {
  CUSTOM_FIELD,
  coverageText,
  discoveryDraftDirty,
  discoveryFromDraft,
  draftFromDiscovery,
  loginStatusText,
  type DiscoveryDraft,
} from "./channelIdentityAdmin.logic";
import { readIdentityReturn } from "./channelIdentity.logic";

const MODE_LABEL: Record<DiscoveryDraft["mode"], string> = {
  email: "Verified email",
  account: "Sign-in account id",
  off: "Off (no suggestions)",
};

const TONE_CLASS = {
  success: "text-success",
  warning: "text-warning",
  neutral: "text-muted-foreground",
} as const;

/**
 * Admin Identity block of a personal channel: how people connect (Sign in
 * with ..., Test sign-in, the redirect URI), how suggestions are found
 * (matching rule, or off), coverage and conflicts, Sync now and Invite people.
 */
export function ChannelIdentityAdminPanel({ strategyId }: { strategyId: string }) {
  const client = usePluginClient(NotificationApi);
  const toast = useToast();
  const adminRead = client.getChannelIdentityAdmin.useGatedQuery(
    { strategyId },
    { gcTime: 0, keepOnError: true },
  );
  const admin = readyData(adminRead);
  const [draft, setDraft] = useState<DiscoveryDraft | undefined>();
  const [draftError, setDraftError] = useState<string | undefined>();
  const confirm = useConfirm();

  // Seed the form once per loaded channel (background refetches keep edits).
  useInitOnceForKey({
    value: admin,
    key: admin?.strategyId,
    onInit: (loaded) =>
    setDraft(draftFromDiscovery({ discovery: loaded.discovery, admin: loaded })),
  });

  // Back from Test sign-in: say the result.
  useEffect(() => {
    const result = readIdentityReturn({ search: globalThis.location.search });
    if (result?.kind === "test-passed") {
      toastSuccess(toast, `Test sign-in passed${result.address ? ` as ${result.address}` : ""}.`);
    } else if (result?.kind === "error") {
      toast.error(result.message);
    }
  }, [toast]);

  const save = client.updateChannelIdentitySettings.useMutation({
    toast: { ok: "Changes saved. A sync has started.", fail: "Could not save the matching" },
  });
  const test = client.startChannelIdentitySignInTest.useMutation({
    toast: { fail: "Could not start Test sign-in" },
    onSuccess: ({ authUrl }) => {
      globalThis.location.href = authUrl;
    },
  });
  const sync = client.syncChannelDirectory.useMutation({
    toast: { ok: "Sync started.", fail: "Could not start a sync" },
  });
  const invite = client.inviteToChannel.useMutation({
    onSuccess: ({ invited }) => {
      toastSuccess(toast, `Invited ${invited} ${invited === 1 ? "person" : "people"}.`);
    },
  });

  const requestInvite = () =>
    void confirm.confirmAction({
      action: "invite",
      type: "people",
      name: `people to ${channel}`,
      effect: `Everyone who has not connected ${channel} yet gets an in-app message with the steps (and their suggestion, if one was found). Nothing is sent to ${channel}.`,
      run: () => invite.mutateAsync({ strategyId }),
    });

  // A caller who may not administer the channel gets no admin block.
  if (adminRead.state === "denied" || adminRead.state === "idle") return null;
  if (adminRead.state === "error") {
    return (
      <Card className="bg-card p-4">
        <QueryErrorState
          error={adminRead.error}
          resource="the identity settings"
          onRetry={() => void adminRead.refetch()}
        />
      </Card>
    );
  }
  if (!admin) {
    return (
      <Card className="bg-card p-4">
        <LoadingSpinner />
      </Card>
    );
  }

  const channel = admin.displayName;
  const status = loginStatusText({ login: admin.login, channel });
  const lastSync = admin.coverage.lastSync;
  const storedDraft = draftFromDiscovery({ discovery: admin.discovery, admin });
  const draftDirty =
    draft !== undefined && discoveryDraftDirty({ draft, stored: storedDraft, admin });

  return (
    <Card className="space-y-5 bg-card p-4">
      <div>
        <Subheading headingLevel={4}>How people connect to {channel}</Subheading>
        <p className="text-sm text-muted-foreground">
          Nothing is sent to anyone's {channel} inbox until they connected.
        </p>
      </div>

      {admin.hasLogin && (
        <div className="space-y-2">
          <Label>Sign in with {channel}</Label>
          <p className={`text-sm ${TONE_CLASS[status.tone]}`}>{status.text}</p>
          {admin.login.checkedAt && (
            <p className="text-xs text-muted-foreground">Last tested {formatDate(admin.login.checkedAt)}</p>
          )}
          <CopyableValue value={admin.login.redirectUri} noun="Redirect URI to register" />
          <Button
            size="sm"
            variant="secondary"
            disabled={admin.login.status === "not-configured" || test.isPending}
            onClick={() => test.mutate({ strategyId, returnUrl: globalThis.location.pathname })}
          >
            <LogIn className="mr-1 h-4 w-4" />
            Test sign-in
          </Button>
        </div>
      )}

      {admin.hasDirectory && draft && (
        <form noValidate
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            const result = discoveryFromDraft({ draft, admin });
            if (!result.ok) {
              setDraftError(result.error);
              return;
            }
            setDraftError(undefined);
            save.mutate({ strategyId, discovery: result.discovery });
          }}
        >
          <Label>Suggestions from the {channel} directory</Label>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <span className="text-xs text-muted-foreground">Match on</span>
              <Select
                value={draft.mode}
                onValueChange={(mode) => setDraft({ ...draft, mode: mode as DiscoveryDraft["mode"] })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(MODE_LABEL) as DiscoveryDraft["mode"][]).map((mode) => (
                    <SelectItem key={mode} value={mode}>
                      {MODE_LABEL[mode]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {draft.mode !== "off" && (
              <div className="space-y-1">
                <span className="text-xs text-muted-foreground">{channel} field</span>
                <Select value={draft.field} onValueChange={(field) => setDraft({ ...draft, field })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {admin.directoryFields.map((field) => (
                      <SelectItem key={field.path} value={field.path}>
                        {field.label}
                      </SelectItem>
                    ))}
                    {admin.customField && (
                      <SelectItem value={CUSTOM_FIELD}>{admin.customField.label}</SelectItem>
                    )}
                  </SelectContent>
                </Select>
              </div>
            )}
            {draft.mode !== "off" && draft.field === CUSTOM_FIELD && admin.customField && (
              <div className="space-y-1">
                <span className="text-xs text-muted-foreground">{admin.customField.label}</span>
                <Input
                  value={draft.customKey}
                  placeholder={admin.customField.placeholder}
                  onChange={(event) => setDraft({ ...draft, customKey: event.target.value })}
                />
              </div>
            )}
            {draft.mode === "account" && (
              <div className="space-y-1">
                <span className="text-xs text-muted-foreground">Sign-in provider (e.g. ldap)</span>
                <Input
                  value={draft.providerId}
                  onChange={(event) => setDraft({ ...draft, providerId: event.target.value })}
                />
              </div>
            )}
          </div>
          {draft.mode === "account" && (
            <Label className="font-normal leading-normal flex items-start gap-2 text-sm">
              <Checkbox
                checked={draft.vouch}
                onCheckedChange={(vouch) => setDraft({ ...draft, vouch })}
              />
              <span>
                I vouch for this mapping: people turn it on without a code. Only for a mapping
                you control (the account id is set by your directory, not by the person).
              </span>
            </Label>
          )}
          {draft.mode === "email" && (
            <p className="text-xs text-muted-foreground">
              Only verified emails are matched, and people confirm with a code sent to their{" "}
              {channel} inbox.
            </p>
          )}
          <FormError>{draftError}</FormError>
          <SettingsSaveBar
            dirty={draftDirty}
            pending={save.isPending}
            onDiscard={() => setDraft(storedDraft)}
          />
        </form>
      )}

      {admin.hasDirectory && (
        <div className="space-y-2">
          <Label>Coverage</Label>
          <p className="text-sm">{coverageText({ coverage: admin.coverage })}</p>
          {lastSync &&
            (lastSync.ok ? (
              <p className="text-xs text-muted-foreground">
                Last sync {formatDate(lastSync.at)}
              </p>
            ) : (
              <FormError className="text-xs">
                Last sync {formatDate(lastSync.at)} failed:{" "}
                {lastSync.error ?? "unknown error"}
              </FormError>
            ))}
          {admin.coverage.conflicts.length > 0 && (
            <Panel surface="inset" className="space-y-1 text-sm">
              <p className="font-medium">No suggestion because several people match one address:</p>
              <ul className="list-disc pl-5">
                {admin.coverage.conflicts.map((conflict) => (
                  <li key={conflict.address}>
                    <span className="font-mono">{conflict.address}</span>:{" "}
                    {conflict.users.map((user) => user.name).join(", ")}
                  </li>
                ))}
              </ul>
            </Panel>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={sync.isPending}
              onClick={() => sync.mutate({ strategyId })}
            >
              <RefreshCw className="mr-1 h-4 w-4" />
              Sync now
            </Button>
            <Button size="sm" variant="secondary" onClick={requestInvite}>
              <Users className="mr-1 h-4 w-4" />
              Invite people
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}
