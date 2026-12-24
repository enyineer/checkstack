import React from "react";
import {
  Alert,
  AlertDescription,
  Badge,
  DeleteIconButton,
  EmptyHint,
  FormRow,
  QueryErrorState,
  SchemaForm,
  Toggle,
  useEditorForm,
  useToast,
  withToast,
} from "@checkstack/ui";
import { usePluginClient } from "@checkstack/frontend-api";
import { CHANGES_SAVED, countLabel, doneText } from "@checkstack/common";
import {
  StatusPageApi,
  subscriberRateLimitForm,
  type StatusPageSubscriber,
} from "@checkstack/status-page-common";

/**
 * Compact, human-readable summary of a subscriber's scope for the admin list:
 * which categories and how many systems, e.g. "Incidents, Scheduled maintenance
 * · all systems" or "Health & status changes · 2 systems". A NULL categories /
 * systemIds means the legacy "everything" scope.
 */
function describeSubscriberScope({
  subscriber: s,
  categoryLabels,
}: {
  subscriber: StatusPageSubscriber;
  /** Label per qualified category id, from the registered widget types. */
  categoryLabels: ReadonlyMap<string, string>;
}): string {
  const categories =
    s.categories === null
      ? "All updates"
      : s.categories.length === 0
        ? "No updates"
        : s.categories.map((c) => categoryLabels.get(c) ?? "Other updates").join(", ");
  const systems =
    s.systemIds && s.systemIds.length > 0
      ? countLabel({ count: s.systemIds.length, singular: "system" })
      : "all systems";
  return `${categories} · ${systems}`;
}

/**
 * Admin panel listing a page's anonymous EMAIL subscribers (double-opt-in), with
 * per-row removal. Rendered only for callers holding the publication rule (the
 * list/delete procedures are global-only).
 */
export const SubscribersSection: React.FC<{
  pageId: string;
  enabled: boolean;
  /** The page is not public: nobody can subscribe and nothing is sent. */
  signedInOnly: boolean;
  quota: number | null;
  verificationRequired: boolean;
  categoryLabels: ReadonlyMap<string, string>;
}> = ({ pageId, enabled, signedInOnly, quota, verificationRequired, categoryLabels }) => {
  const client = usePluginClient(StatusPageApi);
  const toast = useToast();
  const subscribersRead = client.listStatusPageSubscribers.useGatedQuery({
    statusPageId: pageId,
  });
  const removeMutation = client.deleteStatusPageSubscriber.useMutation({
    toast: { ok: doneText({ thing: "Subscriber", done: "removed" }), fail: "Could not remove the subscriber" },
  });
  const updateMutation = client.updateStatusPage.useMutation();
  const subscribers =
    subscribersRead.state === "ready" ? subscribersRead.data.subscribers : [];

  // The rate-limit form's draft, seeded once per page (a background refetch
  // of the page never wipes an in-progress edit). Empty = platform default.
  const quotaEditor = useEditorForm<string, Record<string, unknown>>({
    data: pageId,
    key: (id) => id,
    toForm: () => (quota === null ? {} : { emailSubscribersHourlyQuota: quota }),
    initial: quota === null ? {} : { emailSubscribersHourlyQuota: quota },
  });

  const onRemove = (id: string) =>
    removeMutation.mutate({ statusPageId: pageId, id });

  const onToggle = async (value: boolean) => {
    await withToast(
      toast,
      updateMutation.mutateAsync({
        id: pageId,
        emailSubscriptionsEnabled: value,
      }),
      {
        ok: value
          ? "Email updates turned on."
          : "Email updates turned off.",
        fail: "Could not update the setting",
      },
    );
  };

  const onSaveQuota = async ({
    emailSubscribersHourlyQuota,
  }: {
    emailSubscribersHourlyQuota?: number;
  }) => {
    const saved = await withToast(
      toast,
      updateMutation.mutateAsync({
        id: pageId,
        emailSubscribersHourlyQuota: emailSubscribersHourlyQuota ?? null,
      }),
      {
        ok: CHANGES_SAVED,
        fail: "Could not update the rate limit",
      },
    );
    if (saved.ok) quotaEditor.markSaved();
  };

  const onToggleVerification = async (value: boolean) => {
    await withToast(
      toast,
      updateMutation.mutateAsync({
        id: pageId,
        emailVerificationRequired: value,
      }),
      {
        ok: value
          ? "Address confirmation turned on."
          : "Address confirmation turned off.",
        fail: "Could not update the setting",
      },
    );
  };

  return (
    <div className="space-y-4">
      {signedInOnly && (
        <Alert tone="warning">
          <AlertDescription>
            This page is only for signed-in users, so it has no form and sends
            no emails.
          </AlertDescription>
        </Alert>
      )}
      <FormRow
        inline
        label="Email updates"
        hint="Visitors can subscribe on the page and get its updates by email."
      >
        <Toggle
          checked={enabled}
          onCheckedChange={(v) => void onToggle(v)}
          disabled={updateMutation.isPending}
          ariaLabel="Email updates"
        />
      </FormRow>
      {enabled && (
        <FormRow
          inline
          label="Confirm addresses"
          hint="New subscribers first open a link we mail to them. Turn this off only for a page inside your company."
        >
          <Toggle
            checked={verificationRequired}
            onCheckedChange={(v) => void onToggleVerification(v)}
            disabled={updateMutation.isPending}
            ariaLabel="Confirm addresses"
          />
        </FormRow>
      )}
      {enabled && (
        <SchemaForm
          form={subscriberRateLimitForm}
          value={quotaEditor.form}
          onValueChange={(value) => quotaEditor.setForm(value)}
          onSubmit={onSaveQuota}
          saveBar="static"
          idPrefix="subscriber-rate-limit"
        />
      )}
      {enabled && subscribersRead.state === "error" && (
        <QueryErrorState
          compact
          resource="subscribers"
          error={subscribersRead.error}
          onRetry={() => void subscribersRead.refetch()}
          className="text-xs"
        />
      )}
      {enabled &&
        subscribersRead.state === "ready" &&
        subscribers.length === 0 && (
          <EmptyHint className="text-xs">No subscribers yet.</EmptyHint>
        )}
      {enabled && subscribers.length > 0 && (
        <ul className="divide-y divide-border">
          {subscribers.map((s) => (
            <li
              key={s.id}
              className="flex items-start justify-between gap-2 py-2 text-sm"
            >
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="min-w-0 [overflow-wrap:anywhere]">{s.email}</span>
                  <Badge
                    variant={s.verified ? "secondary" : "outline"}
                    className="text-xs"
                  >
                    {s.verified ? "Confirmed" : "Not confirmed"}
                  </Badge>
                </span>
                <span className="text-xs text-muted-foreground">
                  {describeSubscriberScope({ subscriber: s, categoryLabels })}
                </span>
              </div>
              <DeleteIconButton
                onClick={() => onRemove(s.id)}
                disabled={removeMutation.isPending}
                label={`Remove ${s.email}`}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
