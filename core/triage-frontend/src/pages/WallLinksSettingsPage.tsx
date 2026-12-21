import React, { useCallback, useMemo, useState } from "react";
import { Plus, Tv } from "lucide-react";
import {
  ExtensionSlot,
  readyData,
  usePluginClient,
  useSlotExtensions,
} from "@checkstack/frontend-api";
import { extractErrorMessage, resolveRoute, resolveText } from "@checkstack/common";
import { AuthApi } from "@checkstack/auth-common";
import {
  TriageApi,
  WallLinkEnvironmentPickerSlot,
  WallLinkViewSlot,
  type WallLinkViewMetadata,
  triageRoutes,
  type HomeWallLinkScope,
  type WallLink,
} from "@checkstack/triage-common";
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
  FormError,
  Input,
  Label,
  QueryBoundary,
  SegmentedControl,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsPageLayout,
  SettingsSection,
  StatusPill,
  ResourcePicker,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  formatDate,
  formatRelativeTime,
  useIsMobile,
  useLocalResourceSource,
} from "@checkstack/ui";
import { useWallLinkSystemSource } from "../components/useWallLinkSystemSource";
import {
  WALL_LINK_EXPIRY_CHOICES,
  expiryChoiceLabel,
  sortWallLinks,
  validateWallLinkDraft,
  visibleWallLinkErrors,
  wallLinkScopeSummary,
  wallLinkStatusDisplay,
  wallLinkUrl,
} from "../logic/wallLinks.logic";

type Option = { id: string; name: string };

/** A multiple `ResourcePicker` value as an id list. */
function toIdList(next: string | string[] | undefined): string[] {
  if (Array.isArray(next)) return next;
  return next ? [next] : [];
}

/**
 * The teams the creator may freeze into a link: the caller's own teams, which
 * is all the backend accepts. Systems are NOT listed here; the dialog's
 * system picker searches and pages them on demand ({@link useWallLinkSystemSource}).
 */
function useTeamOptions(): Option[] {
  const auth = usePluginClient(AuthApi);
  // Picker options: no answer offers no team (a neutral fallback).
  const teams = readyData(auth.getMyTeams.useGatedQuery({}));
  return useMemo(() => teams?.teams ?? [], [teams]);
}

function CreateWallLinkDialog({
  open,
  onOpenChange,
  teams,
  onSystemNames,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  teams: Option[];
  /** Names of the systems the picker has shown, for the links table summary. */
  onSystemNames: (names: ReadonlyMap<string, string>) => void;
}): React.ReactElement {
  const client = usePluginClient(TriageApi);
  const [name, setName] = useState("");
  // What the link shows: Home, or a non-Home view a plugin contributes (a dashboard).
  const viewExtensions = useSlotExtensions(WallLinkViewSlot);
  const [view, setView] = useState<string>("home");
  const [kind, setKind] = useState<HomeWallLinkScope["kind"]>("systems");
  const [systemIds, setSystemIds] = useState<string[]>([]);
  const [teamIds, setTeamIds] = useState<string[]>([]);
  const [environmentId, setEnvironmentId] = useState<string | undefined>();
  const [targetId, setTargetId] = useState<string | undefined>();
  const [days, setDays] = useState(0);
  const [nameTouched, setNameTouched] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  // False when the picked view has no targets to offer (no dashboards visible).
  const [targetAvailable, setTargetAvailable] = useState(true);
  const [createdUrl, setCreatedUrl] = useState<string>();
  const viewChoices = useMemo(
    () => viewExtensions.toSorted((a, b) => (a.metadata.order ?? 0) - (b.metadata.order ?? 0)),
    [viewExtensions],
  );
  const systemSource = useWallLinkSystemSource({ onNamesChange: onSystemNames });
  const teamSource = useLocalResourceSource({ items: teams });
  const viewExtension = viewChoices.find((entry) => entry.metadata.view === view);
  const TargetPicker = viewExtension?.metadata.TargetPicker;
  const scopeKind = viewExtension ? resolveText(viewExtension.metadata.label).toLowerCase() : kind;
  const selectedIds = viewExtension
    ? targetId
      ? [targetId]
      : []
    : kind === "systems"
      ? systemIds
      : teamIds;
  const errors = visibleWallLinkErrors({
    errors: validateWallLinkDraft({ name, selectedIds, kind: scopeKind }),
    nameTouched,
    submitted,
  });
  const noTargets = viewExtension !== undefined && !targetAvailable;
  const switchView = (next: string) => {
    // Shared fields (name, expiry) are kept; only the pick and its errors reset.
    setView(next);
    setTargetId(undefined);
    setTargetAvailable(true);
    setSubmitted(false);
  };
  const handleTarget = useCallback(
    ({ id, name: targetName }: { id: string | undefined; name?: string }) => {
      setTargetId(id);
      if (id && targetName) onSystemNames(new Map([[id, targetName]]));
    },
    [onSystemNames],
  );
  const environmentContext = useMemo(
    () => ({
      value: environmentId,
      onChange: setEnvironmentId,
      labelledBy: "wall-link-environment-label",
    }),
    [environmentId],
  );

  // A failed create is shown inline in the dialog, not as a toast.
  const createMutation = client.createWallLink.useMutation({
    onSuccess: (result) =>
      setCreatedUrl(
        wallLinkUrl({
          origin: globalThis.location.origin,
          wallPath: resolveRoute(triageRoutes.routes.wall),
          token: result.token,
        }),
      ),
  });

  const close = (next: boolean) => {
    if (!next) {
      setName("");
      setView("home");
      setKind("systems");
      setSystemIds([]);
      setTeamIds([]);
      setEnvironmentId(undefined);
      setTargetId(undefined);
      setDays(0);
      setNameTouched(false);
      setSubmitted(false);
      setTargetAvailable(true);
      setCreatedUrl(undefined);
      createMutation.reset();
    }
    onOpenChange(next);
  };
  const createError = createMutation.error
    ? extractErrorMessage(createMutation.error, "Could not create the wall link.")
    : undefined;

  return (
    <Dialog open={open} onOpenChange={close}>
      {/* Top-anchored: the system list and environment picker load after the
          dialog opens, and a centred dialog would re-centre under the pointer
          mid-click (the Home/Dashboard segment click was swallowed). */}
      <DialogContent size="default" anchor="top">
        <DialogHeader>
          <DialogTitle>
            {createdUrl ? "Copy your wall link" : "New wall link"}
          </DialogTitle>
          <DialogDescription>
            {createdUrl
              ? "This is the only time the link is shown. Open it on the wall screen; anyone with the link sees this wall without signing in."
              : view === "home"
                ? "A read-only wall screen for a TV, without signing in. The link always shows the systems you pick now, with only their names and status."
                : "A read-only wall screen of one dashboard for a TV, without signing in. It shows what you can see in the dashboard now, and stops showing what you lose access to."}
          </DialogDescription>
        </DialogHeader>
        {createdUrl ? (
          <CopyableValue value={createdUrl} label="Wall link" shownOnce />
        ) : (
          <form
            id="create-wall-link"
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              setSubmitted(true);
              if (createMutation.isPending) return;
              const problems = validateWallLinkDraft({ name, selectedIds, kind: scopeKind });
              if (problems.name || problems.scope || noTargets) return;
              const expiry = days > 0 ? { expiresInDays: days } : {};
              if (viewExtension && targetId) {
                createMutation.mutate({
                  name: name.trim(),
                  view: viewExtension.metadata.view,
                  scope: viewExtension.metadata.scopeOf({ targetId }),
                  ...expiry,
                });
                return;
              }
              createMutation.mutate({
                name: name.trim(),
                view: "home",
                scope:
                  kind === "systems"
                    ? { kind: "systems", systemIds }
                    : { kind: "teams", teamIds },
                ...(environmentId ? { environmentId } : {}),
                ...expiry,
              });
            }}
          >
            <div className="space-y-2" id="field-name">
              <Label htmlFor="wall-link-name">Name</Label>
              <Input
                id="wall-link-name"
                value={name}
                placeholder="e.g. Lobby TV"
                onChange={(event) => setName(event.target.value)}
                onBlur={() => setNameTouched(true)}
                aria-invalid={errors.name !== undefined}
                autoFocus
                aria-describedby={errors.name ? "wall-link-name-error" : undefined}
              />
              {/* In flow with one line always reserved: the message never
                  overlaps the next field, and showing it on blur moves
                  nothing (a layout that grows between mouse-down and
                  mouse-up swallows the click on the control under the
                  pointer). */}
              <p
                id="wall-link-name-error"
                role={errors.name ? "alert" : undefined}
                className="min-h-4 text-xs leading-4 text-destructive"
              >
                {errors.name}
              </p>
            </div>
            {viewChoices.length > 0 && (
              <div className="space-y-2" id="field-view">
                <Label id="wall-link-view-label" className="block">Wall screen</Label>
                <SegmentedControl
                  ariaLabel="Wall screen"
                  size="sm"
                  value={view}
                  onValueChange={switchView}
                  options={[
                    { value: "home", label: "Home" },
                    ...viewChoices.map((entry) => ({
                      value: entry.metadata.view,
                      label: resolveText(entry.metadata.label),
                    })),
                  ]}
                />
              </div>
            )}
            <div className="space-y-2" id="field-scope">
              <Label id="wall-link-scope-label" className="block">
                {viewExtension ? resolveText(viewExtension.metadata.label) : "Show"}
              </Label>
              {TargetPicker ? (
                <TargetPicker
                  value={targetId}
                  onChange={handleTarget}
                  labelledBy="wall-link-scope-label"
                  onAvailabilityChange={setTargetAvailable}
                />
              ) : (
                <SegmentedControl
                  ariaLabel="Scope kind"
                  size="sm"
                  value={kind}
                  onValueChange={setKind}
                  options={[
                    { value: "systems", label: "Systems" },
                    { value: "teams", label: "My teams' systems" },
                  ]}
                />
              )}
              {TargetPicker ? undefined : kind === "systems" ? (
                <ResourcePicker
                  multiple
                  noun="system"
                  value={systemIds}
                  onChange={(next) => setSystemIds(toIdList(next))}
                  search={systemSource.search}
                  resolveSelected={systemSource.resolveSelected}
                  aria-label="Systems"
                />
              ) : (
                <ResourcePicker
                  multiple
                  noun="team"
                  value={teamIds}
                  onChange={(next) => setTeamIds(toIdList(next))}
                  search={teamSource.search}
                  resolveSelected={teamSource.resolveSelected}
                  aria-label="Teams"
                />
              )}
              <p className="text-xs text-muted-foreground">
                {TargetPicker
                  ? "Only dashboards you can see are offered. Widgets of data sources without a wall reader show a not-available tile."
                  : kind === "systems"
                    ? "Only systems you can see are offered. The link keeps showing exactly these systems."
                    : "The link shows the systems these teams own or edit, as they change over time."}
              </p>
              <FormError>{errors.scope}</FormError>
            </div>
            {!viewExtension && (
              <div className="space-y-2" id="field-environment">
                <ExtensionSlot
                  slot={WallLinkEnvironmentPickerSlot}
                  context={environmentContext}
                />
              </div>
            )}
            <div className="space-y-2" id="field-expires-in-days">
              <Label htmlFor="wall-link-expiry">Expires in</Label>
              <Select
                value={String(days)}
                onValueChange={(value) => setDays(Number(value))}
              >
                <SelectTrigger id="wall-link-expiry">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {WALL_LINK_EXPIRY_CHOICES.map((choice) => (
                    <SelectItem key={choice} value={String(choice)}>
                      {expiryChoiceLabel(choice)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                The link stops working after this. You can revoke it at any time.
              </p>
            </div>
            <FormError>{createError}</FormError>
          </form>
        )}
        <DialogFooter>
          {createdUrl ? (
            <Button onClick={() => close(false)}>Done</Button>
          ) : (
            <>
              <Button
                type="button"
                variant="ghost"
                onClick={() => close(false)}
                disabled={createMutation.isPending}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                form="create-wall-link"
                disabled={createMutation.isPending}
              >
                {createMutation.isPending ? "Creating..." : "Create wall link"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The contributed view a link shows, as the summary needs it (undefined for Home). */
function viewTargetOf({
  link,
  viewChoices,
}: {
  link: WallLink;
  viewChoices: ReadonlyArray<{ metadata: WallLinkViewMetadata }>;
}): { label: string; targetId: string | undefined } | undefined {
  const entry = viewChoices.find((choice) => choice.metadata.view === link.view);
  if (!entry) return undefined;
  return {
    label: resolveText(entry.metadata.label),
    targetId: entry.metadata.targetIdOf({ scope: link.scope }),
  };
}

function WallLinkTable({
  links,
  names,
  onRevoke,
}: {
  links: readonly WallLink[];
  names: ReadonlyMap<string, string>;
  onRevoke: (link: WallLink) => void;
}): React.ReactElement {
  const viewChoices = useSlotExtensions(WallLinkViewSlot);
  const isMobile = useIsMobile();
  if (isMobile) {
    // Phone: one card per link, so the status and the Revoke button are always
    // on screen instead of behind a sideways scroll.
    return (
      <ul className="space-y-3" aria-label="Wall links">
        {links.map((link) => {
          const status = wallLinkStatusDisplay({ link });
          return (
            <li
              key={link.id}
              className="space-y-2 rounded-lg border border-border bg-card p-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-bold [overflow-wrap:anywhere]">{link.name}</p>
                  <p className="text-xs text-muted-foreground">
                    Created by {link.createdByName} on {formatDate(link.createdAt)}
                  </p>
                </div>
                <StatusPill status={status.status}>{status.label}</StatusPill>
              </div>
              <p className="text-sm text-muted-foreground">
                {wallLinkScopeSummary({
                  scope: link.scope,
                  names,
                  viewTarget: viewTargetOf({ link, viewChoices }),
                })}
              </p>
              <p className="text-xs text-muted-foreground">
                Last used {link.lastUsedAt ? formatRelativeTime(link.lastUsedAt) : "never"}
                {" · "}
                {link.expiresAt ? `Expires ${formatDate(link.expiresAt)}` : "Never expires"}
              </p>
              {link.status === "active" && (
                <Button
                  variant="secondary"
                  size="sm"
                  className="w-full"
                  onClick={() => onRevoke(link)}
                >
                  Revoke
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    );
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Shows</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Last used</TableHead>
          <TableHead className="text-right">Expires</TableHead>
          <TableHead className="w-0">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {links.map((link) => {
          const status = wallLinkStatusDisplay({ link });
          return (
            <TableRow key={link.id}>
              <TableCell>
                <div className="font-bold">{link.name}</div>
                <div className="text-xs text-muted-foreground">
                  Created by {link.createdByName} on {formatDate(link.createdAt)}
                </div>
              </TableCell>
              <TableCell className="text-muted-foreground">
                {wallLinkScopeSummary({
                  scope: link.scope,
                  names,
                  viewTarget: viewTargetOf({ link, viewChoices }),
                })}
              </TableCell>
              <TableCell>
                <StatusPill status={status.status}>{status.label}</StatusPill>
              </TableCell>
              <TableCell className="text-muted-foreground">
                {link.lastUsedAt ? formatRelativeTime(link.lastUsedAt) : "Never"}
              </TableCell>
              <TableCell className="text-right text-muted-foreground">
                {link.expiresAt ? formatDate(link.expiresAt) : "Never"}
              </TableCell>
              <TableCell>
                {link.status === "active" && (
                  <Button variant="secondary" size="sm" onClick={() => onRevoke(link)}>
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
 * Settings > Organization > Wall links: anonymous, read-only wall screens.
 * The link URL (with its token in the fragment) is shown once, at creation.
 */
export function WallLinksSettingsPage(): React.ReactElement {
  const client = usePluginClient(TriageApi);
  const [creating, setCreating] = useState(false);
  const confirm = useConfirm();
  const teams = useTeamOptions();
  const [systemNames, setSystemNames] = useState<ReadonlyMap<string, string>>(
    new Map(),
  );
  const names = useMemo(() => {
    const merged = new Map(systemNames);
    for (const team of teams) merged.set(team.id, team.name);
    return merged;
  }, [systemNames, teams]);
  const mergeNames = useCallback(
    (next: ReadonlyMap<string, string>) =>
      setSystemNames((previous) => new Map([...previous, ...next])),
    [],
  );
  const linksRead = client.listWallLinks.useGatedQuery({});
  const revokeMutation = client.revokeWallLink.useMutation({
    toast: { ok: "Wall link revoked", fail: "Could not revoke the wall link" },
  });
  const requestRevoke = async (link: WallLink) => {
    const confirmed = await confirm({
      title: "Revoke this wall link?",
      description: `The screen using "${link.name}" stops updating within a minute. This cannot be undone.`,
      confirmLabel: "Revoke link",
      variant: "danger",
    });
    if (confirmed) revokeMutation.mutate({ id: link.id });
  };

  return (
    <SettingsPageLayout
      title="Wall links"
      loading={linksRead.state === "loading"}
      createAction={<Button onClick={() => setCreating(true)}>
          <Plus className="h-4 w-4" />
          New wall link
        </Button>}
    >
      <SettingsSection
        id="links"
        title="Issued links"
        description="Anyone with a link sees its wall screen without signing in: Home's system names and status, or a dashboard. Revoke a link as soon as the screen is retired."
      >
        <QueryBoundary
          query={linksRead}
          resource="wall links"
          isEmpty={(data) => data.wallLinks.length === 0}
          empty={
            <EmptyState
              embedded
              icon={<Tv className="h-10 w-10" />}
              title="No wall links yet"
              description="Create a link for a lobby or team TV that shows Home's wall screen or one of your dashboards."
              actions={<Button onClick={() => setCreating(true)}>
          <Plus className="h-4 w-4" />
          New wall link
        </Button>}
              ownsCreateAction
            />
          }
        >
          {(data) => (
            <WallLinkTable
              links={sortWallLinks(data.wallLinks)}
              names={names}
              onRevoke={(link) => void requestRevoke(link)}
            />
          )}
        </QueryBoundary>
      </SettingsSection>
      <CreateWallLinkDialog
        open={creating}
        onOpenChange={setCreating}
        teams={teams}
        onSystemNames={mergeNames}
      />
    </SettingsPageLayout>
  );
}
