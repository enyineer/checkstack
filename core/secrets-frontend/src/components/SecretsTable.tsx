import React from "react";
import { CalendarClock, CheckCheck, RefreshCw } from "lucide-react";
import {
  Button,
  DataTable,
  NoValue,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Spinner,
  teamColumn,
  timeColumn,
  type ListColumns,
  type ListView,
} from "@checkstack/ui";
import { countLabel, resolveRoute } from "@checkstack/common";
import {
  secretsRoutes,
  type SecretListItem,
} from "@checkstack/secrets-common";
import type { ResourceOwnership } from "@checkstack/auth-frontend";
import { ReferenceLink } from "./ReferenceLink";
import {
  hiddenUsageLabel,
  isUnused,
  rotationDisplay,
  rotationPolicyLine,
  usageFor,
  usedByNames,
  type SecretFilter,
  type SecretUsageEntry,
} from "./secrets.logic";

export interface SecretRowActions {
  onReplace: (name: string) => void;
  onMarkReplaced: (name: string) => void;
  onEditSchedule: (secret: SecretListItem) => void;
  onDelete: (name: string) => void;
}

/**
 * The secrets list: name (with its replacement schedule), whether a new value
 * is due, used by, owning team, last replaced. Per-row actions show only for secrets the caller
 * may manage (`canManage`).
 */
export function SecretsTable({
  secrets,
  view,
  narrowed,
  emptyState,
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
  /** Which secrets are shown (all, due, not used, used by a kind). */
  view: ListView<SecretFilter>;
  /** The view hides rows, so an empty list means "nothing matches". */
  narrowed: boolean;
  emptyState: React.ReactNode;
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
  const rotationOf = (secret: SecretListItem) =>
    rotationDisplay({
      status: secret.rotationStatus,
      nextRotationAt: secret.nextRotationAt,
      now,
    });
  const columns: ListColumns<SecretListItem> = {
    name: {
      text: (secret) => secret.name,
      to: (secret) =>
        resolveRoute(secretsRoutes.routes.detail, { name: secret.name }),
      description: (secret) =>
        [
          secret.description,
          secret.rotateEveryDays === null
            ? undefined
            : rotationPolicyLine({ rotateEveryDays: secret.rotateEveryDays }),
        ]
          .filter((part) => part !== null && part !== undefined && part !== "")
          .join(" - "),
      badge: (secret) =>
        secret.hasValue ? undefined : (
          <span className="text-xs text-muted-foreground">no value</span>
        ),
    },
    status: {
      sortValue: (secret) => rotationOf(secret).label,
      value: (secret) => {
        const { status, label } = rotationOf(secret);
        return { status, word: label };
      },
      width: "9rem",
    },
    facts: [
      {
        id: "usedBy",
        header: "Used by",
        priority: "medium",
        card: true,
        width: "16rem",
        cell: (secret) => (
          <UsedByCell
            entry={usageFor({ grouped, name: secret.name })}
            loading={usageLoading}
            unused={isUnused({
              entry: usageFor({ grouped, name: secret.name }),
              inaccessibleSources,
            })}
          />
        ),
      },
      ...(showOwner
        ? [
            teamColumn<SecretListItem>({
              teams: (secret) => ownership(secret.name)?.teamNames ?? [],
            }),
          ]
        : []),
      timeColumn<SecretListItem>({
        id: "rotatedAt",
        header: "Last replaced",
        value: (secret) => secret.rotatedAt,
        priority: "high",
      }),
    ],
    actions: (secret) =>
      canManage(secret.name)
        ? {
            primary: writable
              ? {
                  label: "Replace value",
                  icon: RefreshCw,
                  onClick: () => actions.onReplace(secret.name),
                }
              : {
                  label: "Mark as replaced",
                  icon: CheckCheck,
                  onClick: () => actions.onMarkReplaced(secret.name),
                },
            more: [
              {
                label: "Replacement schedule",
                icon: CalendarClock,
                onClick: () => actions.onEditSchedule(secret),
              },
              ...(writable
                ? [{ kind: "delete" as const, onClick: () => actions.onDelete(secret.name) }]
                : []),
            ],
          }
        : undefined,
  };
  return (
    <DataTable
      noun={{ singular: "secret", plural: "secrets" }}
      data={[...secrets]}
      columns={columns}
      getRowId={(secret) => secret.id}
      view={view}
      narrowed={narrowed}
      emptyState={emptyState}
    />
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
    return <Spinner label="Loading..." className="text-xs" />;
  }
  const names = usedByNames({ entry });
  const hidden = hiddenUsageLabel({ hidden: entry.hidden });
  if (names.all.length === 0 && !hidden) {
    return (
      <NoValue word={unused ? "Not used" : "Unknown"} className="text-xs" />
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
            <Button
              variant="secondary"
              size="inline"
              aria-label={`Show all ${countLabel({ count: names.all.length, singular: "item" })} using this secret`}
              className="px-1.5 py-0.5 text-xs font-normal text-muted-foreground"
            >
              +{names.more} more
            </Button>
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
