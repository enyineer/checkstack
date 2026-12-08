import React, { useMemo, useState } from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import { AuthApi } from "@checkstack/auth-common";
import {
  TriageApi,
  triageRoutes,
  type WallLink,
  type WallLinkScope,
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
import {
  WALL_LINK_EXPIRY_CHOICES,
  expiryChoiceLabel,
  sortWallLinks,
  validateWallLinkDraft,
  wallLinkScopeSummary,
  wallLinkStatusDisplay,
  wallLinkUrl,
} from "../logic/wallLinks.logic";

type Option = { id: string; name: string };

/**
 * The systems and teams the creator may freeze into a link. Systems come from
 * the caller's own signed-in wall (`triage.getWall`, scope "all": every system
 * they can read, capped like the wall); triage is a platform plugin and does
 * not reach into the catalog. Teams are the caller's own teams - the backend
 * only accepts those.
 */
function useScopeOptions(): {
  systems: Option[];
  teams: Option[];
  names: Map<string, string>;
  loading: boolean;
} {
  const triage = usePluginClient(TriageApi);
  const auth = usePluginClient(AuthApi);
  const wall = triage.getWall.useQuery({ scope: "all" });
  const teams = auth.getMyTeams.useQuery({});
  return useMemo(() => {
    const systems = (wall.data?.tiles ?? []).map((tile) => ({
      id: tile.key,
      name: tile.name,
    }));
    const teamList = teams.data?.teams ?? [];
    const names = new Map<string, string>();
    for (const option of [...systems, ...teamList]) names.set(option.id, option.name);
    return {
      systems,
      teams: teamList,
      names,
      loading: wall.isLoading || teams.isLoading,
    };
  }, [wall.data, wall.isLoading, teams.data, teams.isLoading]);
}

function CreateWallLinkDialog({
  open,
  onOpenChange,
  systems,
  teams,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  systems: Option[];
  teams: Option[];
}): React.ReactElement {
  const client = usePluginClient(TriageApi);
  const toast = useToast();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<WallLinkScope["kind"]>("systems");
  const [systemIds, setSystemIds] = useState<string[]>([]);
  const [teamIds, setTeamIds] = useState<string[]>([]);
  const [days, setDays] = useState(0);
  const [touched, setTouched] = useState(false);
  const [createdUrl, setCreatedUrl] = useState<string>();
  const selectedIds = kind === "systems" ? systemIds : teamIds;
  const errors = validateWallLinkDraft({ name, selectedIds, kind });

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
      setKind("systems");
      setSystemIds([]);
      setTeamIds([]);
      setDays(0);
      setTouched(false);
      setCreatedUrl(undefined);
    }
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {createdUrl ? "Copy your wall link" : "Create a wall link"}
          </DialogTitle>
          <DialogDescription>
            {createdUrl
              ? "This is the only time the link is shown. Open it on the wall screen; anyone with the link sees this wall without signing in."
              : "A read-only wall screen for a TV, without signing in. The systems are frozen now, and the screen shows only their names and status."}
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
              setTouched(true);
              if (errors.name || errors.scope) return;
              createMutation.mutate({
                name: name.trim(),
                view: "home",
                scope:
                  kind === "systems"
                    ? { kind: "systems", systemIds }
                    : { kind: "teams", teamIds },
                ...(days > 0 ? { expiresInDays: days } : {}),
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
                onBlur={() => setTouched(true)}
                aria-invalid={touched && errors.name !== undefined}
              />
              {touched && errors.name && (
                <p className="text-sm text-destructive">{errors.name}</p>
              )}
            </div>
            <div className="space-y-2" id="field-scope">
              <Label id="wall-link-scope-label">Show</Label>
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
              {kind === "systems" ? (
                <SystemMultiSelect
                  systems={systems}
                  selectedIds={systemIds}
                  onChange={setSystemIds}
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
                {kind === "systems"
                  ? "Only systems you can see are offered. The link keeps showing exactly these systems."
                  : "The link shows the systems these teams own or edit, as they change over time."}
              </p>
              {touched && errors.scope && (
                <p className="text-sm text-destructive">{errors.scope}</p>
              )}
            </div>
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
                disabled={createMutation.isPending}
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
                <StatusPill tone={status.tone}>{status.label}</StatusPill>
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
  const options = useScopeOptions();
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
        description="Anyone with a link sees its wall screen without signing in: system names and status only. Revoke a link as soon as the screen is retired."
      >
        {links.length === 0 ? (
          <EmptyState
            title="No wall links yet"
            description="Create a link for a lobby or team TV that shows Home's wall screen."
          />
        ) : (
          <WallLinkTable links={links} names={options.names} onRevoke={setRevoking} />
        )}
      </SettingsSection>
      <CreateWallLinkDialog
        open={creating}
        onOpenChange={setCreating}
        systems={options.systems}
        teams={options.teams}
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
