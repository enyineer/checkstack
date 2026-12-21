import React, { useMemo, useState } from "react";
import { useParams, useNavigate } from "react-router";
import {
  PageLayout,
  Button,
  Card,
  Input,
  Toggle,
  Badge,
  LoadingSpinner,
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
  useToast,
  toastSuccess,
  withToast,
  QueryErrorState,
  useConfirm,
  ResourcePicker,
  useLocalResourceSource,
  SchemaForm,
  Alert,
  AlertDescription,
  AlertTitle,
  parseServerValidationData,
  useAjvReady,
  validateAgainstJsonSchema,
  formatDateTime,
  ColorPicker,
  type JsonSchema,
  FormGrid,
  FormRow,
  SegmentedControl,
  cn,
} from "@checkstack/ui";
import {
  brandHexFromHsl,
  brandHslFromHex,
} from "../utils/brandColorStyle";
import {
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  Trash,
  Plus,
  Save,
  Send,
  EyeOff,
  Globe,
  Copy,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import {
  readyData,
  usePluginClient,
  useSlotExtensions,
  useText,
  useApi,
  accessApiRef,
} from "@checkstack/frontend-api";
import { Link } from "react-router";
import { blockSummary } from "../components/block-summary.logic";
import { useEditorForm } from "@checkstack/ui";
import { countLabel, resolveRoute } from "@checkstack/common";
import {
  StatusPageApi,
  statusPageRoutes,
  statusPublicRoutes,
  StatusWidgetRendererSlot,
  type StatusPageBlock,
  type StatusPageVisibility,
  type StatusPageSubscriber,
  type CustomDomainInfo,
  type WidgetTypeDescriptor,
  type ResolvedBlock,
  statusPageResourceTypes,
  subscriberRateLimitForm,
} from "@checkstack/status-page-common";
import {
  MissingAccessNotice,
  ResourceManagedBy,
  type InheritedFrom,
} from "@checkstack/auth-frontend";
import { BlockRenderer, useStatusWidgetRenderers } from "../renderers";
import { useStatusPageScopeOptions } from "../scope/useStatusPageScopeOptions";
import { EMPTY_SCOPE_OPTIONS } from "../scope/scope-options.logic";
import { useManageableScopeSystems } from "../scope/useManageableScopeSystems";
import { selectedSystemIds } from "../scope/selected-systems.logic";
import { WidgetConfigEditor } from "../components/WidgetConfigEditor";
import {
  layoutIssuesByBlock,
  previewSource,
  type PreviewSource,
  withWidgetDefaults,
} from "../components/widget-config.logic";

/**
 * Custom-domain panel. Independent of the draft save/publish flow — setting,
 * verifying, and removing a domain are immediate mutations on the saved page.
 * A domain only routes once it is BOTH verified (DNS TXT) AND the page is
 * published; the backend enforces that, this UI just guides the operator.
 */
/** Docs how-to for the full custom-domain + TLS walkthrough. */
const CUSTOM_DOMAIN_DOCS =
  "/checkstack/user-guide/guides/serve-a-status-page-on-a-custom-domain/";

/** A monospace value with a copy-to-clipboard button. */
const CopyableValue: React.FC<{ label: string; value: string }> = ({
  label,
  value,
}) => {
  const toast = useToast();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      toastSuccess(toast, `${label} copied`);
    } catch {
      toast.error("Couldn't copy to clipboard");
    }
  };
  return (
    <div className="flex items-center gap-2">
      <code className="min-w-0 flex-1 break-all rounded bg-surface-inset px-2 py-1 text-foreground">
        {value}
      </code>
      <Button
        size="sm"
        variant="ghost"
        onClick={copy}
        aria-label={`Copy ${label}`}
        className="shrink-0"
      >
        <Copy className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
};

const CustomDomainSection: React.FC<{
  pageId: string;
  published: boolean;
  customDomain: CustomDomainInfo | null;
}> = ({ pageId, published, customDomain }) => {
  const client = usePluginClient(StatusPageApi);
  const [input, setInput] = useState(customDomain?.domain ?? "");
  const confirm = useConfirm();
  const setMutation = client.setCustomDomain.useMutation({
    toast: {
      ok: "Domain saved. Add the DNS TXT record, then verify.",
      fail: "Couldn't save the domain",
    },
  });
  const verifyMutation = client.verifyCustomDomain.useMutation({
    toast: { ok: "Domain verified.", fail: "Verification failed" },
  });
  const removeMutation = client.removeCustomDomain.useMutation({
    toast: { ok: "Custom domain removed.", fail: "Couldn't remove the domain" },
    onSuccess: () => {
      setInput("");
    },
  });
  const busy =
    setMutation.isPending ||
    verifyMutation.isPending ||
    removeMutation.isPending;

  const trimmed = input.trim();
  const unchanged = trimmed === (customDomain?.domain ?? "");

  const onSet = () => setMutation.mutate({ id: pageId, domain: trimmed });
  const onVerify = () => verifyMutation.mutate({ id: pageId });
  const performRemove = () => removeMutation.mutate({ id: pageId });
  const onRemove = async () => {
    // A verified domain may be serving real visitors; confirm before pulling
    // it. An unverified domain serves nothing, so remove it without a prompt.
    if (customDomain?.verified) {
      const confirmed = await confirm({
        title: "Remove custom domain?",
        description: `Remove ${customDomain.domain}? The page will stop serving on it.`,
        confirmLabel: "Remove",
        variant: "danger",
      });
      if (!confirmed) return;
    }
    performRemove();
  };

  return (
    <Card className="space-y-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <Globe className="h-4 w-4 text-muted-foreground" />
          <div>
            <h3 className="flex flex-wrap items-center gap-2 text-sm font-medium">
              Custom domain
              <AppliesImmediately />
            </h3>
            <p className="text-xs text-muted-foreground">
              Serve this page on your own domain, fully isolated from the admin
              UI.{" "}
              <a
                href={CUSTOM_DOMAIN_DOCS}
                target="_blank"
                rel="noopener noreferrer"
                className="text-link hover:underline"
              >
                Setup guide
              </a>
              .
            </p>
          </div>
        </div>
        {customDomain && (
          <span
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-sm px-2.5 py-1 text-xs font-medium ${
              customDomain.verified
                ? "bg-status-ok/10 text-status-ok"
                : "bg-status-warn/10 text-status-warn"
            }`}
          >
            <span
              aria-hidden
              className={`size-1.5 rounded-sm ${
                customDomain.verified ? "bg-status-ok" : "bg-status-warn"
              }`}
            />
            {customDomain.verified ? "Verified" : "Pending verification"}
          </span>
        )}
      </div>

      <div className="flex gap-2">
        <Input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="status.example.com"
          disabled={busy}
        />
        <Button
          size="sm"
          variant="secondary"
          onClick={onSet}
          disabled={busy || trimmed.length === 0 || unchanged}
        >
          Save
        </Button>
      </div>

      {customDomain && (
        <div className="space-y-3">
          {!customDomain.verified && (
            <div className="space-y-2 rounded-md border border-border bg-surface-inset p-3 text-xs">
              <p className="text-muted-foreground">
                Add this DNS <strong>TXT</strong> record, then click Verify (DNS
                can take a few minutes to propagate):
              </p>
              <div className="space-y-1.5">
                <div className="text-muted-foreground">Name</div>
                <CopyableValue
                  label="Record name"
                  value={customDomain.verification.recordName}
                />
                <div className="text-muted-foreground">Value</div>
                <CopyableValue
                  label="Record value"
                  value={customDomain.verification.recordValue}
                />
              </div>
              <p className="text-muted-foreground">
                Then point <code>{customDomain.domain}</code> at this Checkstack
                instance (CNAME or A record) and terminate TLS for it at your
                edge.{" "}
                <a
                  href={CUSTOM_DOMAIN_DOCS}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-link hover:underline"
                >
                  How
                </a>
                .
              </p>
            </div>
          )}
          {customDomain.verified &&
            (published ? (
              <p className="text-xs text-muted-foreground">
                Live at{" "}
                <a
                  href={`https://${customDomain.domain}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-foreground hover:text-link hover:underline"
                >
                  https://{customDomain.domain}
                </a>
                .
              </p>
            ) : (
              <p className="text-xs text-warning">
                Verified. Publish the page to make https://{customDomain.domain}{" "}
                go live.
              </p>
            ))}
          <div className="flex gap-2">
            {!customDomain.verified && (
              <Button size="sm" onClick={onVerify} disabled={busy}>
                Verify
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void onRemove()}
              disabled={busy}
            >
              Remove
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
};

/**
 * Compact, human-readable summary of a subscriber's scope for the admin list:
 * which categories and how many systems, e.g. "Incidents, Scheduled maintenance
 * . all systems" or "Health & status changes . 2 systems". A NULL categories /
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
        : s.categories.map((c) => categoryLabels.get(c) ?? c).join(", ");
  const systems =
    s.systemIds && s.systemIds.length > 0
      ? `${s.systemIds.length} system${s.systemIds.length === 1 ? "" : "s"}`
      : "all systems";
  return `${categories} - ${systems}`;
}

/**
 * Admin panel listing a page's anonymous EMAIL subscribers (double-opt-in), with
 * per-row removal. Rendered only for callers holding the publication rule (the
 * list/delete procedures are global-only).
 */
const SubscribersSection: React.FC<{
  pageId: string;
  enabled: boolean;
  quota: number | null;
  verificationRequired: boolean;
  categoryLabels: ReadonlyMap<string, string>;
}> = ({ pageId, enabled, quota, verificationRequired, categoryLabels }) => {
  const client = usePluginClient(StatusPageApi);
  const toast = useToast();
  const subscribersRead = client.listStatusPageSubscribers.useGatedQuery({
    statusPageId: pageId,
  });
  const removeMutation = client.deleteStatusPageSubscriber.useMutation({
    toast: { ok: "Subscriber removed.", fail: "Couldn't remove the subscriber" },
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
          ? "Email subscriptions enabled."
          : "Email subscriptions disabled.",
        fail: "Couldn't update the setting",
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
        ok: "Subscriber rate limit updated.",
        fail: "Couldn't update the rate limit",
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
          ? "Email verification required."
          : "Email verification turned off.",
        fail: "Couldn't update the setting",
      },
    );
  };

  return (
    <Card className="space-y-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <Send className="h-4 w-4 text-muted-foreground" />
          <div>
            <h3 className="flex flex-wrap items-center gap-2 text-sm font-medium">
              Email subscribers
              <AppliesImmediately />
            </h3>
            <p className="text-xs text-muted-foreground">
              Let visitors subscribe to incident updates by email. The public
              subscribe form appears only while this is on.
            </p>
          </div>
        </div>
        <Toggle
          checked={enabled}
          onCheckedChange={(v) => void onToggle(v)}
          disabled={updateMutation.isPending}
          aria-label="Enable email subscriptions"
        />
      </div>
      {enabled && (
        <div className="border-t border-border/60 pt-3">
          <SchemaForm
            form={subscriberRateLimitForm}
            value={quotaEditor.form}
            onChange={(value) => quotaEditor.setForm(value)}
            onSubmit={onSaveQuota}
            submitLabel="Save limit"
            saveBar="static"
            idPrefix="subscriber-rate-limit"
          />
        </div>
      )}
      {enabled && (
        <div className="flex items-start justify-between gap-3 border-t border-border/60 pt-3">
          <div className="min-w-0">
            <p className="text-sm font-medium">Require email verification</p>
            <p className="text-xs text-muted-foreground">
              Subscribers confirm their address before receiving updates. Turn
              off to add subscribers immediately without confirmation - use only
              for a trusted, e.g. internal, page.
            </p>
          </div>
          <Toggle
            checked={verificationRequired}
            onCheckedChange={(v) => void onToggleVerification(v)}
            disabled={updateMutation.isPending}
            aria-label="Require email verification"
          />
        </div>
      )}
      {enabled && subscribersRead.state === "error" && (
        <p className="text-xs text-muted-foreground">
          Subscribers could not be loaded.{" "}
          <Button
            type="button"
            variant="link"
            size="sm"
            className="h-auto px-0 text-xs"
            onClick={() => void subscribersRead.refetch()}
          >
            Retry
          </Button>
        </p>
      )}
      {enabled &&
        subscribersRead.state === "ready" &&
        subscribers.length === 0 && (
          <p className="text-xs text-muted-foreground">No subscribers yet.</p>
        )}
      {enabled && subscribers.length > 0 && (
        <ul className="divide-y divide-border/60">
          {subscribers.map((s) => (
            <li
              key={s.id}
              className="flex items-start justify-between gap-2 py-2 text-sm"
            >
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="min-w-0 truncate">{s.email}</span>
                  <Badge
                    variant={s.verified ? "secondary" : "outline"}
                    className="text-[10px]"
                  >
                    {s.verified ? "Verified" : "Pending"}
                  </Badge>
                </span>
                <span className="truncate text-xs text-muted-foreground">
                  {describeSubscriberScope({ subscriber: s, categoryLabels })}
                </span>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onRemove(s.id)}
                disabled={removeMutation.isPending}
                aria-label={`Remove ${s.email}`}
              >
                <Trash className="h-4 w-4 text-destructive" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {!enabled && (
        <p className="text-xs text-muted-foreground">
          Email subscriptions are off for this page.
        </p>
      )}
    </Card>
  );
};

export const StatusPageBuilderPage: React.FC = () => {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const client = usePluginClient(StatusPageApi);
  // Publishing, custom domains and subscribers are an admin rule (global),
  // separate from editing the page, so derive the verdict from the procedure.
  const accessApi = useApi(accessApiRef);
  const { allowed: canPublish } = accessApi.useProcedureAccess(
    StatusPageApi.contract.publishStatusPage,
  );
  // May the caller edit THIS page? (Global rule, or a team role on the page.)
  const { allowed: canEditPage, loading: editAccessLoading } =
    accessApi.useProcedureAccess(StatusPageApi.contract.updateStatusPage, {
      id,
    });

  const pageRead = client.getStatusPage.useGatedQuery({ id }, { gcTime: 0 });
  const page = readyData(pageRead);
  // The saved draft resolved with real data (refetched after each save: the
  // update mutation invalidates this plugin's queries). A preview that cannot
  // be loaded shows the blocks as "save to preview" (a neutral fallback).
  const preview = readyData(client.previewStatusPage.useGatedQuery({ id }));
  const resolvedById = useMemo(
    () => new Map((preview?.blocks ?? []).map((block) => [block.id, block])),
    [preview],
  );
  const widgetTypesRead = client.listWidgetTypes.useGatedQuery({});
  // Seed the draft only once the widget schemas are known (or cannot be
  // loaded), so their defaults are part of the baseline: a pristine page then
  // compares equal and shows no "unsaved changes" (UX critic M8).
  const widgetTypesSettled = widgetTypesRead.state !== "loading";
  // Systems / groups / environments come from whichever plugin contributes
  // them (the catalog) through StatusPageScopeSourceSlot. A failed load is
  // named above the blocks; the pickers then offer only what is selected.
  const scopeRead = useStatusPageScopeOptions();
  const {
    systems: allSystems,
    groups,
    environments,
    systemAccess,
  } = readyData(scopeRead) ?? EMPTY_SCOPE_OPTIONS;
  const environmentSource = useLocalResourceSource({ items: environments });
  const widgetTypesData = readyData(widgetTypesRead);
  const widgetTypes = useMemo(
    () => widgetTypesData?.widgetTypes ?? [],
    [widgetTypesData],
  );
  // Subscriber category labels come from the widgets that declare them.
  const categoryLabels = useMemo(
    () =>
      new Map(
        widgetTypes.flatMap((w) =>
          w.subscriptionCategory
            ? [[w.subscriptionCategory.id, w.subscriptionCategory.label] as const]
            : [],
        ),
      ),
    [widgetTypes],
  );
  // The page follows the systems its (saved) widgets show: configuration
  // access, so editing it needs a role on every one of them.
  const savedSystemIds = useMemo(
    () => selectedSystemIds({ blocks: page?.draftLayout ?? [] }),
    [page?.draftLayout],
  );
  const savedInheritance = useMemo<InheritedFrom | undefined>(
    () =>
      systemAccess && savedSystemIds.length > 0
        ? {
            parentType: systemAccess.objectType,
            parentIds: savedSystemIds,
            kind: "configuration",
          }
        : undefined,
    [systemAccess, savedSystemIds],
  );
  // Plugin-supplied "manage the content" links per widget type (e.g.
  // announcements link to their Settings page).
  const t = useText();
  const rendererExtensions = useSlotExtensions(StatusWidgetRendererSlot);
  const manageLinks = new Map(
    rendererExtensions.flatMap((extension) =>
      extension.metadata?.manageLink
        ? [
            [
              extension.metadata.widgetTypeId,
              extension.metadata.manageLink,
            ] as const,
          ]
        : [],
    ),
  );

  // The editable draft, seeded once per page id (a background refetch of the
  // same page never wipes in-progress edits).
  const editor = useEditorForm({
    data: page && widgetTypesSettled ? page : undefined,
    key: (p) => p.id,
    toForm: (p) => ({
      title: p.title,
      slug: p.slug,
      visibility: p.visibility as StatusPageVisibility,
      brandColor: p.theme.brandColorHsl ?? "",
      logoUrl: p.theme.logoUrl ?? "",
      blocks: withWidgetDefaults({
        blocks: p.draftLayout as StatusPageBlock[],
        schemaOf: (type) =>
          widgetTypes.find((w) => w.id === type)?.configSchema as
            | JsonSchema
            | undefined,
      }),
      // Empty = publish all environments (backward-compatible default).
      publishedEnvironmentIds: p.publishedEnvironmentIds ?? [],
    }),
    initial: {
      title: "",
      slug: "",
      visibility: "public" as StatusPageVisibility,
      brandColor: "",
      logoUrl: "",
      blocks: [] as StatusPageBlock[],
      publishedEnvironmentIds: [] as string[],
    },
  });
  const {
    title,
    slug,
    visibility,
    brandColor,
    logoUrl,
    blocks,
    publishedEnvironmentIds,
  } = editor.form;
  const setTitle = (value: string) => editor.patch({ title: value });
  const setSlug = (value: string) => editor.patch({ slug: value });
  const setVisibility = (value: StatusPageVisibility) =>
    editor.patch({ visibility: value });
  const setBrandColor = (value: string) => editor.patch({ brandColor: value });
  const setLogoUrl = (value: string) => editor.patch({ logoUrl: value });
  const setBlocks = (value: StatusPageBlock[]) => editor.patch({ blocks: value });
  const setPublishedEnvironmentIds = (value: string[]) =>
    editor.patch({ publishedEnvironmentIds: value });
  // Pickers offer only systems the caller may manage (the backend rejects the
  // rest), plus whatever the page already references so it stays removable.
  const keepSystemIds = useMemo(() => selectedSystemIds({ blocks }), [blocks]);
  const { systems } = useManageableScopeSystems({
    systems: allSystems,
    systemAccess,
    keepIds: keepSystemIds,
  });
  const [addType, setAddType] = useState("");
  // Blocks collapse to a one-line summary; the ones the author opened (or just
  // added) stay open. A block with problems always shows, so none is hidden.
  const [openBlockIds, setOpenBlockIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const toggleBlockOpen = (blockId: string) =>
    setOpenBlockIds((prev) => {
      const next = new Set(prev);
      if (next.has(blockId)) next.delete(blockId);
      else next.add(blockId);
      return next;
    });
  // On a phone the form and the live preview are two panes, so the preview is
  // not buried below thousands of pixels of form.
  const [mobilePane, setMobilePane] = useState<"edit" | "preview">("edit");
  const confirm = useConfirm();
  const updateMutation = client.updateStatusPage.useMutation();
  const publishMutation = client.publishStatusPage.useMutation();
  const unpublishMutation = client.unpublishStatusPage.useMutation();
  // Config problems: the client check (each block against its widget's
  // served schema, shown after the first save attempt) and what the server
  // reported for the last save. Both render inline on the block's fields.
  const [validateConfigs, setValidateConfigs] = useState(false);
  const [serverIssues, setServerIssues] = useState<{
    byBlock: Record<string, Record<string, string>>;
    unmapped: string[];
  }>({ byBlock: {}, unmapped: [] });
  const descriptorOf = (type: string): WidgetTypeDescriptor | undefined =>
    widgetTypes.find((w) => w.id === type);
  const ajvReady = useAjvReady(); // block config problems use lazily loaded Ajv
  const clientErrors = useMemo(() => {
    const byBlock: Record<string, Record<string, string>> = {};
    if (!validateConfigs) return byBlock;
    for (const block of blocks) {
      const schema = widgetTypes.find((w) => w.id === block.type)?.configSchema;
      if (!schema) continue;
      const problems = validateAgainstJsonSchema({
        schema: schema as JsonSchema,
        value: configOf(block),
      });
      if (problems.length === 0) continue;
      byBlock[block.id] = Object.fromEntries(
        problems.map((problem) => [problem.path, problem.message]),
      );
    }
    return byBlock;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ajvReady re-derives the errors once Ajv has loaded
  }, [validateConfigs, blocks, widgetTypes, ajvReady]);
  const blockErrors = (blockId: string): Record<string, string> => ({
    ...serverIssues.byBlock[blockId],
    ...clientErrors[blockId],
  });
  const invalidBlockCount = blocks.filter(
    (block) => Object.keys(blockErrors(block.id)).length > 0,
  ).length;
  const busy =
    updateMutation.isPending ||
    publishMutation.isPending ||
    unpublishMutation.isPending;

  // Dirty = local edits diverge from the saved baseline. Drives the unsaved
  // guard + Save/Publish enablement (there is no autosave).
  const dirty = editor.dirty;

  React.useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  const buildPatch = () => ({
    id,
    title,
    slug,
    visibility,
    theme: {
      mode: "auto" as const,
      ...(brandColor ? { brandColorHsl: brandColor } : {}),
      ...(logoUrl ? { logoUrl } : {}),
    },
    draftLayout: blocks.map((block) => ({
      ...block,
      config: configOf(block),
    })),
    // Empty array persists as "all environments" (null) on the backend.
    publishedEnvironmentIds,
  });

  /** A save whose config problems land on the blocks, not in a toast. */
  const saveDraft = async ({ ok }: { ok?: string }): Promise<boolean> => {
    setValidateConfigs(true);
    const hasClientProblems = blocks.some((block) => {
      const schema = descriptorOf(block.type)?.configSchema;
      return (
        schema !== undefined &&
        validateAgainstJsonSchema({
          schema: schema as JsonSchema,
          value: configOf(block),
        }).length > 0
      );
    });
    if (hasClientProblems) return false;
    const saved = await withToast(toast, updateMutation.mutateAsync(buildPatch()), {
      ok,
      fail: "Couldn't save",
      suppress: (error) => {
        const data =
          error && typeof error === "object" && "data" in error
            ? error.data
            : undefined;
        const parsed = parseServerValidationData(data);
        if (!parsed) return false;
        setServerIssues(
          layoutIssuesByBlock({
            issues: parsed.issues,
            blockIds: blocks.map((block) => block.id),
          }),
        );
        return true;
      },
    });
    if (!saved.ok) return false;
    setServerIssues({ byBlock: {}, unmapped: [] });
    editor.markSaved();
    return true;
  };

  const save = async () => {
    await saveDraft({ ok: "Saved" });
  };

  const publish = async () => {
    // Publish always snapshots the current draft first, so save then publish —
    // and if only the publish leg fails, say the save DID land.
    if (!(await saveDraft({}))) return;
    await withToast(toast, publishMutation.mutateAsync({ id }), {
      ok: "Published",
      fail: "Saved, but couldn't publish",
    });
  };

  const move = (index: number, dir: -1 | 1) => {
    const next = [...blocks];
    const target = index + dir;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    setBlocks(next);
  };

  const addBlock = () => {
    if (!addType) return;
    const newId = crypto.randomUUID();
    setOpenBlockIds((prev) => new Set(prev).add(newId));
    setBlocks([
      ...blocks,
      {
        id: newId,
        type: addType,
        // The widget's own schema defaults, served with its type.
        config: { ...descriptorOf(addType)?.defaultConfig },
      },
    ]);
    setAddType("");
  };

  if (pageRead.state === "loading" || !widgetTypesSettled) {
    return (
      <div className="flex justify-center py-12">
        <LoadingSpinner />
      </div>
    );
  }
  if (pageRead.state === "error") {
    return (
      <PageLayout title="Status page">
        <QueryErrorState
          error={pageRead.error}
          onRetry={() => void pageRead.refetch()}
        />
      </PageLayout>
    );
  }
  if (pageRead.state === "denied") {
    return (
      <PageLayout title="Status page">
        <p className="text-sm text-muted-foreground">
          You cannot open this status page.
        </p>
      </PageLayout>
    );
  }
  if (!page) {
    return (
      <PageLayout title="Status page">
        <p className="text-sm text-muted-foreground">
          This status page no longer exists.
        </p>
      </PageLayout>
    );
  }

  const leave = () => navigate(resolveRoute(statusPageRoutes.routes.list));
  const goBack = async () => {
    // Guard against losing unsaved edits; clean state leaves immediately.
    if (dirty) {
      const confirmed = await confirm({
        title: "Discard unsaved changes?",
        description: "You have unsaved changes. Discard them and leave?",
        confirmLabel: "Discard",
        cancelLabel: "Keep editing",
        variant: "warning",
      });
      if (!confirmed) return;
    }
    leave();
  };

  return (
    <>
      <PageLayout
        title={title || "Status page"}
        subtitle={
          page.published
            ? `Published${page.publishedAt ? ` · ${formatDateTime(page.publishedAt)}` : ""}${dirty ? " · unsaved changes" : ""}`
            : dirty
              ? "Draft · unsaved changes"
              : "Draft · not yet public"
        }
        actions={
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => void goBack()}>
              <ArrowLeft className="mr-1.5 h-4 w-4" /> Back
            </Button>
            {page.published && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => unpublishMutation.mutate({ id })}
                disabled={busy}
              >
                <EyeOff className="mr-1.5 h-4 w-4" /> Unpublish
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              onClick={save}
              disabled={busy || !dirty}
            >
              <Save className="mr-1.5 h-4 w-4" /> Save draft
            </Button>
            {canPublish && (
              <Button size="sm" onClick={publish} disabled={busy}>
                <Send className="mr-1.5 h-4 w-4" />{" "}
                {page.published ? "Publish changes" : "Publish"}
              </Button>
            )}
          </div>
        }
      >
        {/* Who looks after this page, and (for a read-only viewer) why they
            cannot edit it. A page follows the systems its widgets show. */}
        <div className="mb-4 space-y-3">
          {!editAccessLoading && !canEditPage && (
            <MissingAccessNotice
              subject="this status page"
              action="edit"
              resourceType={statusPageResourceTypes.page}
              resourceId={id}
              inheritedFrom={savedInheritance}
            />
          )}
          <ResourceManagedBy
            resourceType={statusPageResourceTypes.page}
            resourceId={id}
            inheritedFrom={savedInheritance}
          />
        </div>
        <SegmentedControl
          ariaLabel="Builder pane"
          className="mb-4 lg:hidden"
          value={mobilePane}
          onValueChange={setMobilePane}
          options={[
            { value: "edit", label: "Edit" },
            { value: "preview", label: "Preview" },
          ]}
        />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
          {/* Builder */}
          <div
            className={cn(
              "space-y-4",
              mobilePane === "preview" && "hidden lg:block",
            )}
          >
            <p className="text-xs text-muted-foreground">
              <strong>Save draft</strong> stores your changes privately. The
              custom domain and email subscriber settings below are not part of
              the draft: they apply as soon as you change them.
              {canPublish ? (
                <>
                  {" "}
                  <strong>Publish</strong> makes the current draft public at{" "}
                  <code>/statuspage/view/{slug || "your-address"}</code>.
                </>
              ) : (
                <> Someone with the Publish status pages permission publishes it.</>
              )}
            </p>
            <Card className="space-y-3 p-4">
              <FormGrid>
                <FormRow label="Title" htmlFor="status-page-title">
                  <Input
                    id="status-page-title"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                </FormRow>
                <FormRow label="Address" htmlFor="status-page-slug">
                  <Input
                    id="status-page-slug"
                    value={slug}
                    onChange={(e) => setSlug(e.target.value)}
                  />
                </FormRow>
                <FormRow label="Visibility">
                  <Select
                    value={visibility}
                    onValueChange={(v) =>
                      setVisibility(v as StatusPageVisibility)
                    }
                  >
                    <SelectTrigger aria-label="Visibility">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="public">Public (anyone)</SelectItem>
                      <SelectItem value="authenticated">
                        Internal (signed-in users)
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </FormRow>
                <FormRow label="Link color" htmlFor="status-page-brand-color" help="Your brand color, used for links and the focus ring. Status colors and buttons stay unchanged.">
                  <BrandColorField
                    id="status-page-brand-color"
                    hsl={brandColor}
                    onChange={setBrandColor}
                  />
                </FormRow>
                <FormRow label="Logo image URL (PNG or SVG)" htmlFor="status-page-logo-url" className="sm:col-span-2">
                  <Input
                    id="status-page-logo-url"
                    value={logoUrl}
                    onChange={(e) => setLogoUrl(e.target.value)}
                  />
                </FormRow>
                <FormRow label="Visible environments" htmlFor="status-page-environments" help="Leave empty to show all environments. When set, the page shows status, incidents, maintenance and uptime only for systems in the selected environments (a system in several environments appears when any of them is shown)." className="sm:col-span-2">
                  <ResourcePicker
                    id="status-page-environments"
                    multiple
                    noun="environment"
                    value={publishedEnvironmentIds}
                    onChange={(next) =>
                      setPublishedEnvironmentIds(
                        Array.isArray(next) ? next : next ? [next] : [],
                      )
                    }
                    search={environmentSource.search}
                    resolveSelected={environmentSource.resolveSelected}
                  />
                </FormRow>
              </FormGrid>
            </Card>

            {canPublish && (
              <>
                <CustomDomainSection
                  pageId={id}
                  published={page.published}
                  customDomain={page.customDomain}
                />

                <SubscribersSection
                  pageId={id}
                  enabled={page.emailSubscriptionsEnabled}
                  quota={page.emailSubscribersHourlyQuota}
                  verificationRequired={page.emailVerificationRequired}
                  categoryLabels={categoryLabels}
                />
              </>
            )}

            {(invalidBlockCount > 0 || serverIssues.unmapped.length > 0) && (
              <Alert variant="error">
                <AlertTitle>Fix these before saving</AlertTitle>
                <AlertDescription>
                  {invalidBlockCount > 0 && (
                    <p>
                      {invalidBlockCount === 1
                        ? "1 block has"
                        : `${countLabel({ count: invalidBlockCount, singular: "block" })} have`}{" "}
                      settings to fix. Each problem is shown on its block.
                    </p>
                  )}
                  {serverIssues.unmapped.map((message) => (
                    <p key={message}>{message}</p>
                  ))}
                </AlertDescription>
              </Alert>
            )}

            {blocks.map((block, i) => {
              const descriptor = descriptorOf(block.type);
              const errors = blockErrors(block.id);
              const open =
                openBlockIds.has(block.id) || Object.keys(errors).length > 0;
              const displayName = descriptor?.displayName ?? block.type;
              return (
                <Card key={block.id} className="space-y-2 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => toggleBlockOpen(block.id)}
                      aria-expanded={open}
                      className="flex min-w-0 flex-1 items-center gap-2 rounded-sm text-left text-sm font-medium hover:text-link"
                    >
                      {open ? (
                        <ChevronDown className="h-4 w-4 shrink-0" />
                      ) : (
                        <ChevronRight className="h-4 w-4 shrink-0" />
                      )}
                      {/* Wraps on a phone: a truncated heading hides which block it is. */}
                      <span className="min-w-0 text-left [overflow-wrap:anywhere] sm:truncate">
                        {open
                          ? displayName
                          : blockSummary({
                              label: block.label,
                              displayName,
                              config: configOf(block),
                            })}
                      </span>
                    </button>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => move(i, -1)}
                        aria-label="Move up"
                      >
                        <ArrowUp className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => move(i, 1)}
                        aria-label="Move down"
                      >
                        <ArrowDown className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() =>
                          setBlocks(blocks.filter((b) => b.id !== block.id))
                        }
                        aria-label="Remove"
                      >
                        <Trash className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                  </div>
                  {open && (
                    <>
                      <Input
                        value={block.label ?? ""}
                        onChange={(e) =>
                          setBlocks(
                            blocks.map((b) =>
                              b.id === block.id
                                ? { ...b, label: e.target.value || undefined }
                                : b,
                            ),
                          )
                        }
                        placeholder="Block heading (optional)"
                        aria-label="Block heading"
                      />
                      <WidgetConfigEditor
                        descriptor={descriptor}
                        config={configOf(block)}
                        scope={{ systems, groups }}
                        errors={errors}
                        idPrefix={`block-${block.id}`}
                        onChange={(config) =>
                          setBlocks(
                            blocks.map((b) =>
                              b.id === block.id ? { ...b, config } : b,
                            ),
                          )
                        }
                        hasManageLink={manageLinks.has(block.type)}
                      />
                      {manageLinks.get(block.type) && (
                        <Link
                          to={manageLinks.get(block.type)?.href ?? "/"}
                          className="inline-flex text-sm text-link hover:underline"
                        >
                          {t(manageLinks.get(block.type)?.label ?? "")}
                        </Link>
                      )}
                    </>
                  )}
                </Card>
              );
            })}

            {widgetTypesRead.state === "error" && (
              <QueryErrorState
                error={widgetTypesRead.error}
                onRetry={() => void widgetTypesRead.refetch()}
                resource="block types"
              />
            )}
            {scopeRead.state === "error" && (
              <QueryErrorState
                error={scopeRead.error}
                onRetry={() => void scopeRead.refetch()}
                resource="systems and groups to pick from"
              />
            )}
            <Card className="flex items-center gap-2 border-dashed p-3">
              <Select value={addType} onValueChange={setAddType}>
                {/* A combobox derives its accessible name from aria-label, NOT
                  its placeholder child text, so label it explicitly. */}
                <SelectTrigger className="flex-1" aria-label="Add a block">
                  <SelectValue placeholder="Add a block…" />
                </SelectTrigger>
                <SelectContent>
                  {widgetTypes.map((w) => (
                    <SelectItem key={w.id} value={w.id}>
                      {w.displayName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button onClick={addBlock} disabled={!addType}>
                <Plus className="mr-1.5 h-4 w-4" /> Add
              </Button>
            </Card>
          </div>

          {/* Preview: real data of the saved draft; edited blocks ask for a save */}
          <div
            className={cn("space-y-3", mobilePane === "edit" && "hidden lg:block")}
          >
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold">Preview</span>
              <Badge variant="outline">{dirty ? "saved draft" : "live data"}</Badge>
            </div>
            <div className="space-y-3 rounded-lg border bg-card p-4">
              {blocks.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Add blocks to build your page.
                </p>
              ) : (
                blocks.map((b) => (
                  <PreviewBlock
                    key={b.id}
                    block={b}
                    descriptor={descriptorOf(b.type)}
                    source={previewSource({
                      block: b,
                      saved: editor.baseline.blocks.find(
                        (saved) => saved.id === b.id,
                      ),
                      resolved: resolvedById.has(b.id),
                      previewFromConfig: Boolean(
                        descriptorOf(b.type)?.previewFromConfig,
                      ),
                    })}
                    resolved={resolvedById.get(b.id)}
                  />
                ))
              )}
            </div>
            {page.published && (
              <a
                href={resolveRoute(statusPublicRoutes.routes.page, {
                  slug: page.slug,
                })}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs text-link hover:underline"
              >
                Open published page →
              </a>
            )}
          </div>
        </div>
      </PageLayout>
    </>
  );
};

/**
 * Structural preview: content widgets render from config (their config IS their
 * DTO); status widgets show a labelled placeholder (live data appears on the
 * published page, which resolves through the secure public endpoint).
 */
/** A block's config as the object of its fields (a stored non-object is empty). */
function configOf(block: StatusPageBlock): Record<string, unknown> {
  const config: unknown = block.config;
  return typeof config === "object" && config !== null && !Array.isArray(config)
    ? Object.fromEntries(Object.entries(config))
    : {};
}

const PreviewBlock: React.FC<{
  block: StatusPageBlock;
  descriptor: WidgetTypeDescriptor | undefined;
  source: PreviewSource;
  resolved: ResolvedBlock | undefined;
}> = ({ block, descriptor, source, resolved }) => {
  const renderers = useStatusWidgetRenderers();
  if (source === "resolved" && resolved) {
    return <BlockRenderer block={resolved} renderers={renderers} />;
  }
  if (source === "config") {
    return (
      <BlockRenderer
        block={{
          id: block.id,
          type: block.type,
          label: block.label,
          data: block.config,
        }}
        renderers={renderers}
      />
    );
  }
  return (
    <Card className="p-3 text-sm text-muted-foreground">
      {block.label ?? descriptor?.displayName ?? block.type}
      {source === "loading" ? " (loading data...)" : " (save the draft to preview its data)"}
    </Card>
  );
};


/**
 * Marks a section that saves on its own, outside Save draft / Publish (UX
 * critic M8: four save models with no hint which one Publish includes).
 */
const AppliesImmediately: React.FC = () => (
  <span className="rounded-sm border border-border bg-card px-1.5 py-0.5 text-xs font-normal text-muted-foreground">
    Applies immediately
  </span>
);

/**
 * The brand colour as a colour picker plus hex text (UX critic M8: it was a
 * raw "226 63% 38%" HSL field). Stored as the schema's HSL triple; the text
 * keeps what the user types until it is a full hex colour.
 */
const BrandColorField: React.FC<{
  id: string;
  hsl: string;
  onChange: (hsl: string) => void;
}> = ({ id, hsl, onChange }) => {
  const [text, setText] = useState(() => brandHexFromHsl({ hsl }));
  // Follow outside changes (the draft loading, a reset) without fighting
  // the user's half-typed hex.
  React.useEffect(() => {
    setText((current) =>
      brandHslFromHex({ hex: current }) === hsl ? current : brandHexFromHsl({ hsl }),
    );
  }, [hsl]);
  return (
    <ColorPicker
      id={id}
      value={text}
      placeholder="Hex color, like 24409e"
      onChange={(next) => {
        setText(next);
        if (next.trim() === "") {
          onChange("");
          return;
        }
        const parsed = brandHslFromHex({ hex: next });
        if (parsed) onChange(parsed);
      }}
    />
  );
};
