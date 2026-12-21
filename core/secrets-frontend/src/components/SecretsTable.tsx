import React from "react";
import { Link } from "react-router";
import { CalendarClock, CheckCheck, RefreshCw, Trash} from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
  RowAction,
  RowActions,
  StatusPill,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  formatRelativeTime,
} from "@checkstack/ui";
import { countLabel, resolveRoute } from "@checkstack/common";
import {
  secretsRoutes,
  type SecretListItem,
} from "@checkstack/secrets-common";
import type { ResourceOwnership } from "@checkstack/auth-frontend";
import { ResourceOwnerBadge } from "@checkstack/auth-frontend";
import { ReferenceLink } from "./ReferenceLink";
import {
  hiddenUsageLabel,
  isUnused,
  rotationDisplay,
  usageFor,
  usedByNames,
  type SecretUsageEntry,
} from "./secrets.logic";

export interface SecretRowActions {
  onRotate: (name: string) => void;
  onMarkRotated: (name: string) => void;
  onEditPolicy: (secret: SecretListItem) => void;
  onDelete: (name: string) => void;
}

/**
 * The secrets list: name, used by, owner, last rotated (mono date + relative
 * age, then the rotation state), actions. Per-row
 * actions show only for secrets the caller may manage (`canManage`).
 */
export function SecretsTable({
  secrets,
  grouped,
  inaccessibleSources,
  usageLoading,
  writable,
  canManage,
  ownership,
  showOwner,
  actions,
}: {
  secrets: readonly SecretListItem[];
  grouped: Map<string, SecretUsageEntry>;
  inaccessibleSources: readonly string[];
  usageLoading: boolean;
  /** Read-through backends reject value writes. */
  writable: boolean;
  canManage: (name: string) => boolean;
  ownership: (name: string) => ResourceOwnership | undefined;
  showOwner: boolean;
  actions: SecretRowActions;
}): React.ReactElement {
  const now = new Date();
  return (
    <>
    <div className="space-y-2 md:hidden">
      {secrets.map((secret) => {
        const entry = usageFor({ grouped, name: secret.name });
        const rotation = rotationDisplay({
          status: secret.rotationStatus,
          nextRotationAt: secret.nextRotationAt,
          now,
        });
        const manageable = canManage(secret.name);
        return (
          <div
            key={secret.id}
            className="space-y-2 rounded-md border border-border bg-card p-3"
          >
            <div className="flex items-start justify-between gap-2">
              <Link
                to={resolveRoute(secretsRoutes.routes.detail, {
                  name: secret.name,
                })}
                className="min-w-0 break-all font-mono text-sm text-link hover:underline"
              >
                {secret.name}
              </Link>
              {manageable && (
                <SecretRowActionButtons
                  secret={secret}
                  writable={writable}
                  actions={actions}
                />
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              <span>
                {secret.rotatedAt
                  ? `Rotated ${formatRelativeTime(secret.rotatedAt)}`
                  : "Never rotated"}
              </span>
              <StatusPill status={rotation.status}>{rotation.label}</StatusPill>
            </div>
            <UsedByCell
              entry={entry}
              loading={usageLoading}
              unused={isUnused({ entry, inaccessibleSources })}
            />
          </div>
        );
      })}
    </div>
    <div className="hidden md:block">
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Used by</TableHead>
          {showOwner && <TableHead>Owner</TableHead>}
          <TableHead>Last rotated</TableHead>
          <TableHead className="w-0 text-right">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {secrets.map((secret) => {
          const entry = usageFor({ grouped, name: secret.name });
          const rotation = rotationDisplay({
            status: secret.rotationStatus,
            nextRotationAt: secret.nextRotationAt,
            now,
          });
          const manageable = canManage(secret.name);
          return (
            <TableRow key={secret.id}>
              <TableCell>
                <div className="min-w-0">
                  <Link
                    to={resolveRoute(secretsRoutes.routes.detail, {
                      name: secret.name,
                    })}
                    className="font-mono text-sm text-link hover:underline"
                  >
                    {secret.name}
                  </Link>
                  {!secret.hasValue && (
                    <span className="ml-2 text-xs text-muted-foreground">
                      no value
                    </span>
                  )}
                  {secret.description && (
                    <p className="truncate text-xs text-muted-foreground">
                      {secret.description}
                    </p>
                  )}
                </div>
              </TableCell>
              <TableCell>
                <UsedByCell
                  entry={entry}
                  loading={usageLoading}
                  unused={isUnused({ entry, inaccessibleSources })}
                />
              </TableCell>
              {showOwner && (
                <TableCell>
                  <ResourceOwnerBadge ownership={ownership(secret.name)} />
                  <span className="hidden text-muted-foreground only:inline">-</span>
                </TableCell>
              )}
              <TableCell>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span>
                    {secret.rotatedAt
                      ? formatRelativeTime(secret.rotatedAt)
                      : "Never"}
                  </span>
                  <StatusPill status={rotation.status}>{rotation.label}</StatusPill>
                  {secret.rotateEveryDays !== null && (
                    <span className="text-xs text-muted-foreground">
                      every {secret.rotateEveryDays}d
                    </span>
                  )}
                </div>
              </TableCell>
              <TableCell>
                {manageable && (
                  <SecretRowActionButtons
                    secret={secret}
                    writable={writable}
                    actions={actions}
                  />
                )}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
    </div>
    </>
  );
}

function SecretRowActionButtons({
  secret,
  writable,
  actions,
}: {
  secret: SecretListItem;
  writable: boolean;
  actions: SecretRowActions;
}): React.ReactElement {
  return (
    <RowActions>
      {writable ? (
        <RowAction
          icon={RefreshCw}
          label={`Rotate ${secret.name}`}
          title="Set a new value"
          onClick={() => actions.onRotate(secret.name)}
        />
      ) : (
        <RowAction
          icon={CheckCheck}
          label={`Mark ${secret.name} rotated`}
          title="Record that the value was rotated in the external store"
          onClick={() => actions.onMarkRotated(secret.name)}
        />
      )}
      <RowAction
        icon={CalendarClock}
        label={`Rotation policy for ${secret.name}`}
        title="Rotation policy"
        onClick={() => actions.onEditPolicy(secret)}
      />
      {writable && (
        <RowAction
          icon={Trash}
          tone="destructive"
          label={`Delete ${secret.name}`}
          title="Delete"
          onClick={() => actions.onDelete(secret.name)}
        />
      )}
    </RowActions>
  );
}

/**
 * The Used by cell: the first names inline, then a "+N more" chip whose
 * popover lists every referencing object (each linking to its page).
 */
export function UsedByCell({
  entry,
  loading,
  unused,
}: {
  entry: SecretUsageEntry;
  loading: boolean;
  unused: boolean;
}): React.ReactElement {
  if (loading) {
    return <span className="text-xs text-muted-foreground">Loading...</span>;
  }
  const names = usedByNames({ entry });
  const hidden = hiddenUsageLabel({ hidden: entry.hidden });
  if (names.all.length === 0 && !hidden) {
    return (
      <span className="text-xs text-muted-foreground">
        {unused ? "Not used" : "Unknown"}
      </span>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-1">
      {names.all.slice(0, names.visible.length).map((reference) => (
        <span
          key={`${reference.objectType}:${reference.objectId}`}
          title={reference.kindLabel}
          className="max-w-40 truncate rounded border border-border bg-inset px-1.5 py-0.5 text-xs"
        >
          {reference.objectName}
        </span>
      ))}
      {names.more > 0 && (
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={`Show all ${countLabel({ count: names.all.length, singular: "item" })} using this secret`}
              className="rounded border border-border bg-card px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-hover"
            >
              +{names.more} more
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-72 p-2">
            <ul className="max-h-64 space-y-1 overflow-auto text-sm">
              {names.all.map((reference) => (
                <li
                  key={`${reference.objectType}:${reference.objectId}`}
                  className="flex items-center justify-between gap-2"
                >
                  <ReferenceLink reference={reference} />
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {reference.kindLabel}
                  </span>
                </li>
              ))}
            </ul>
          </PopoverContent>
        </Popover>
      )}
      {hidden && <span className="text-xs text-muted-foreground">{hidden}</span>}
    </div>
  );
}
