import React, { useCallback, useMemo, useState } from "react";
import {
  ExtensionSlot,
  usePluginClient,
  useSlotExtensions,
} from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import { AuthApi } from "@checkstack/auth-common";
import {
  TriageApi,
  WallLinkEnvironmentPickerSlot,
  WallLinkViewSlot,
  triageRoutes,
  type HomeWallLinkScope,
  type WallLink,
} from "@checkstack/triage-common";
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
  SegmentedControl,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsPageLayout,
  SettingsSection,
  StatusPill,
  SystemMultiSelect,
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
import { WallLinkSystemPicker } from "../components/WallLinkSystemPicker";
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

/**
 * The teams the creator may freeze into a link: the caller's own teams, which
 * is all the backend accepts. Systems are NOT listed here; the dialog's
 * {@link WallLinkSystemPicker} searches and pages them on demand.
 */
function useTeamOptions(): Option[] {
  const auth = usePluginClient(AuthApi);
  const teams = auth.getMyTeams.useQuery({});
  return useMemo(() => teams.data?.teams ?? [], [teams.data]);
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
  const toast = useToast();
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
  const viewExtension = viewChoices.find((entry) => entry.metadata.view === view);
  const TargetPicker = viewExtension?.metadata.TargetPicker;
  const scopeKind = viewExtension ? "dashboard" : kind;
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

  const createMutation = client.createWallLink.useMutation({
    onSuccess: (result) =>
      setCreatedUrl(
        wallLinkUrl({
          origin: globalThis.location.origin,
          wallPath: resolveRoute(triageRoutes.routes.wall),
          token: result.token,
        }),
      ),
    onError: (error) => toastError(toast, "Could not create the wall link", error),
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
    }
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      {/* Top-anchored: the system list and environment picker load after the
          dialog opens, and a centred dialog would re-centre under the pointer
          mid-click (the Home/Dashboard segment click was swallowed). */}
      <DialogContent anchor="top">
        <DialogHeader>
          <DialogTitle>
            {createdUrl ? "Copy your wall link" : "Create a wall link"}
          </DialogTitle>
          <DialogDescription>
            {createdUrl
              ? "This is the only time the link is shown. Open it on the wall screen; anyone with the link sees this wall without signing in."
              : view === "home"
                ? "A read-only wall screen for a TV, without signing in. The systems are frozen now, and the screen shows only their names and status."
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
              const problems = validateWallLinkDraft({ name, selectedIds, kind: scopeKind });
              if (problems.name || problems.scope || noTargets) return;
              const expiry = days > 0 ? { expiresInDays: days } : {};
              if (viewExtension && targetId) {
                createMutation.mutate({
                  name: name.trim(),
                  view: viewExtension.metadata.view,
                  scope: { kind: "dashboard", dashboardId: targetId },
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
            <div className="relative space-y-2" id="field-name">
              <Label htmlFor="wall-link-name">Name</Label>
              <Input
                id="wall-link-name"
                value={name}
                placeholder="e.g. Lobby TV"
                onChange={(event) => setName(event.target.value)}
                onBlur={() => setNameTouched(true)}
                aria-invalid={errors.name !== undefined}
                aria-describedby={errors.name ? "wall-link-name-error" : undefined}
              />
              {/* Out of flow, inside the form's own gap to the next field: it
                  adds no empty line while valid, and showing it on blur moves
                  nothing (a layout that grows between mouse-down and
                  mouse-up swallows the click on the control under the
                  pointer). */}
              {errors.name && (
                <p
                  id="wall-link-name-error"
                  role="alert"
                  className="absolute left-0 top-full text-xs leading-4 text-destructive"
                >
                  {errors.name}
                </p>
              )}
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
                      label: entry.metadata.label,
                    })),
                  ]}
                />
              </div>
            )}
            <div className="space-y-2" id="field-scope">
              <Label id="wall-link-scope-label" className="block">
                {viewExtension ? viewExtension.metadata.label : "Show"}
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
                <WallLinkSystemPicker
                  selectedIds={systemIds}
                  onChange={setSystemIds}
                  onNamesChange={onSystemNames}
                  labelledBy="wall-link-scope-label"
                />
              ) : (
                <SystemMultiSelect
                  systems={teams}
                  selectedIds={teamIds}
                  onChange={setTeamIds}
                  labelledBy="wall-link-scope-label"
                  searchPlaceholder="Search teams..."
                  emptyText="You are not in any team"
                  countLabel={(count) => `${count} team(s) selected`}
                />
              )}
              <p className="text-xs text-muted-foreground">
                {TargetPicker
                  ? "Only dashboards you can see are offered. Widgets of data sources without a wall reader show a not-available tile."
                  : kind === "systems"
                    ? "Only systems you can see are offered. The link keeps showing exactly these systems."
                    : "The link shows the systems these teams own or edit, as they change over time."}
              </p>
              {errors.scope && (
                <p className="text-sm text-destructive">{errors.scope}</p>
              )}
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
            </div>
          </form>
        )}
        <DialogFooter>
          {createdUrl ? (
            <Button onClick={() => close(false)}>Done</Button>
          ) : (
            <>
              <Button variant="outline" onClick={() => close(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                form="create-wall-link"
                disabled={createMutation.isPending || noTargets}
              >
                {createMutation.isPending ? "Creating..." : "Create link"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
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
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Shows</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Last used</TableHead>
          <TableHead>Expires</TableHead>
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
                <div className="font-mono text-xs text-muted-foreground">
                  {link.prefix}... by {link.createdByName}
                </div>
              </TableCell>
              <TableCell className="text-muted-foreground">
                {wallLinkScopeSummary({ scope: link.scope, names })}
              </TableCell>
              <TableCell>
                <StatusPill status={status.status}>{status.label}</StatusPill>
              </TableCell>
              <TableCell className="text-muted-foreground">
                {link.lastUsedAt ? formatRelativeTime(link.lastUsedAt) : "Never"}
              </TableCell>
              <TableCell className="numeric text-muted-foreground">
                {link.expiresAt ? formatDate(link.expiresAt) : "Never"}
              </TableCell>
              <TableCell>
                {link.status === "active" && (
                  <Button variant="outline" size="sm" onClick={() => onRevoke(link)}>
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
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<WallLink>();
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
  const { data, isLoading } = client.listWallLinks.useQuery({});
  const revokeMutation = client.revokeWallLink.useMutation({
    onSuccess: () => {
      toast.success("Wall link revoked");
      setRevoking(undefined);
    },
    onError: (error) => toastError(toast, "Could not revoke the wall link", error),
  });
  const links = useMemo(() => sortWallLinks(data?.wallLinks ?? []), [data]);

  return (
    <SettingsPageLayout
      title="Wall links"
      loading={isLoading}
      actions={<Button onClick={() => setCreating(true)}>Create link</Button>}
    >
      <SettingsSection
        id="links"
        title="Wall links"
        description="Anyone with a link sees its wall screen without signing in: Home's system names and status, or a dashboard. Revoke a link as soon as the screen is retired."
      >
        {links.length === 0 ? (
          <EmptyState
            title="No wall links yet"
            description="Create a link for a lobby or team TV that shows Home's wall screen or one of your dashboards."
          />
        ) : (
          <WallLinkTable links={links} names={names} onRevoke={setRevoking} />
        )}
      </SettingsSection>
      <CreateWallLinkDialog
        open={creating}
        onOpenChange={setCreating}
        teams={teams}
        onSystemNames={mergeNames}
      />
      <ConfirmationModal
        isOpen={revoking !== undefined}
        onClose={() => setRevoking(undefined)}
        onConfirm={() => {
          if (revoking) revokeMutation.mutate({ id: revoking.id });
        }}
        title="Revoke this wall link?"
        message={`The screen using "${revoking?.name ?? ""}" stops updating within a minute. This cannot be undone.`}
        confirmText="Revoke link"
        variant="danger"
        isLoading={revokeMutation.isPending}
      />
    </SettingsPageLayout>
  );
}
