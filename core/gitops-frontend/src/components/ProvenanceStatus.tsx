import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { accessApiRef, readyData, useApi, usePluginClient } from "@checkstack/frontend-api";
import {
  GitOpsApi,
  gitopsContract,
  provenanceStatusToKind,
  type Provenance,
} from "@checkstack/gitops-common";
import {
  Button,
  DataTable,
  EmptyState,
  FormError,
  standaloneLinkClass,
  LoadingSkeleton,
  QueryErrorState,
  timeColumn,
  useConfirm,
  type ListColumns,
  type ListView,
} from "@checkstack/ui";
import { entityDisplayName, kindLabel, provenanceStatusLabel } from "./gitopsDisplay.logic";
import { computePagerState, offsetAfterEmptyPage } from "./listPager.logic";

const PAGE_SIZE = 50;

type View = "orphaned" | "error" | "synced";
const VIEWS: readonly View[] = ["orphaned", "error", "synced"];

const EMPTY: Record<View, { title: string; description: string }> = {
  orphaned: {
    title: "Nothing to decide",
    description: "When a file disappears from Git, what it created is listed here until you decide.",
  },
  error: { title: "No errors", description: "Every file was applied." },
  synced: {
    title: "Nothing synced from Git yet",
    description:
      "After the first sync you see every system, group and health check that comes from Git, and the file it comes from.",
  },
};

/** Previous / Next under one page of a longer list. */
const ListPager = ({
  offset,
  shown,
  total,
  onOffsetChange,
}: {
  offset: number;
  shown: number;
  total: number;
  onOffsetChange: (offset: number) => void;
}) => {
  const pager = computePagerState({ offset, shown, total, pageSize: PAGE_SIZE });
  if (!pager.visible) return null;
  return (
    <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
      <span>{pager.label}</span>
      <div className="flex gap-2">
        <Button
          variant="secondary"
          size="sm"
          disabled={!pager.canPrevious}
          onClick={() => onOffsetChange(pager.previousOffset)}
        >
          Previous
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={!pager.canNext}
          onClick={() => onOffsetChange(pager.nextOffset)}
        >
          Next
        </Button>
      </div>
    </div>
  );
};

/** The file an item comes from, as a link when its address is known. */
const SourceFile = ({ entry }: { entry: Provenance }) => {
  const text = `${entry.repository}/${entry.filePath}`;
  return entry.sourceUrl === null ? (
    <span className="[overflow-wrap:anywhere]">{text}</span>
  ) : (
    <a
      href={entry.sourceUrl}
      target="_blank"
      rel="noreferrer noopener"
      className={`${standaloneLinkClass} [overflow-wrap:anywhere]`}
    >
      {text}
    </a>
  );
};

/**
 * What Checkstack created from Git, one status at a time. It opens on what
 * needs a person: items whose file is gone, then failed files, then the rest.
 */
export const ProvenanceStatus = () => {
  const client = usePluginClient(GitOpsApi);
  const accessApi = useApi(accessApiRef);
  const { allowed: canDecide } = accessApi.useProcedureAccess(gitopsContract.confirmOrphanDeletion);
  const confirm = useConfirm();

  const [chosen, setChosen] = useState<View | null>(null);
  const [offsets, setOffsets] = useState<Record<View, number>>({ orphaned: 0, error: 0, synced: 0 });
  const reads = {
    orphaned: client.listProvenance.useGatedQuery({
      status: "orphaned",
      limit: PAGE_SIZE,
      offset: offsets.orphaned,
    }),
    error: client.listProvenance.useGatedQuery({
      status: "error",
      limit: PAGE_SIZE,
      offset: offsets.error,
    }),
    synced: client.listProvenance.useGatedQuery({
      status: "synced",
      limit: PAGE_SIZE,
      offset: offsets.synced,
    }),
  };
  // The counts of the last answer stay while the next page loads.
  const pages = {
    orphaned: readyData(reads.orphaned),
    error: readyData(reads.error),
    synced: readyData(reads.synced),
  };
  const refetch = () => {
    for (const view of VIEWS) void reads[view].refetch();
  };

  const deleteMutation = client.confirmOrphanDeletion.useMutation({
    toast: { ok: "Deleted from Checkstack.", fail: "Could not delete it" },
  });
  const keepMutation = client.dismissOrphan.useMutation({
    toast: {
      ok: "Checkstack keeps it. You can edit it here again.",
      fail: "Could not keep it in Checkstack",
    },
  });
  const requestDelete = async (entry: Provenance) => {
    const kind = kindLabel({ kind: entry.kind, namespace: entry.namespace });
    const confirmed = await confirm.confirmDelete({
      type: kind.toLowerCase(),
      name: entityDisplayName(entry),
      loses: "It is deleted from Checkstack with everything that belongs to it.",
    });
    if (confirmed) deleteMutation.mutate({ provenanceId: entry.id });
  };

  const view: View =
    chosen ?? VIEWS.find((candidate) => (pages[candidate]?.total ?? 0) > 0) ?? "synced";
  const page = pages[view];
  const offset = offsets[view];
  const shown = page?.items.length ?? 0;
  const total = page?.total ?? 0;
  const setOffset = (next: number) => setOffsets((current) => ({ ...current, [view]: next }));

  // Deciding on the last entry of the last page leaves an empty page; step
  // back so the list does not vanish while entries remain.
  const correction =
    page === undefined ? undefined : offsetAfterEmptyPage({ offset, shown, total, pageSize: PAGE_SIZE });
  useEffect(() => {
    if (correction !== undefined) setOffsets((current) => ({ ...current, [view]: correction }));
  }, [correction, view]);

  if (VIEWS.some((candidate) => reads[candidate].state === "denied")) return null;
  // A failed read renders before any count, so "0" never stands in for it.
  const failed = VIEWS.map((candidate) => reads[candidate]).find((read) => read.state === "error");
  if (failed?.state === "error") {
    return <QueryErrorState error={failed.error} resource="the sync status" onRetry={refetch} />;
  }
  if (page === undefined || VIEWS.some((candidate) => pages[candidate] === undefined)) {
    return <LoadingSkeleton kind="table" />;
  }

  const switcher: ListView<View> = {
    ariaLabel: "Which items to show",
    value: view,
    onValueChange: setChosen,
    options: VIEWS.map((value) => ({
      value,
      label: provenanceStatusLabel({ status: value }),
      count: pages[value]?.total ?? 0,
    })),
  };

  const columns: ListColumns<Provenance> = {
    status: {
      width: "11rem",
      value: ({ status, warnings }) =>
        status === "synced" && warnings.length > 0
          ? { status: "degraded", word: "Synced, with a warning" }
          : { status: provenanceStatusToKind({ status }), word: provenanceStatusLabel({ status }) },
    },
    name: {
      text: (entry) => entityDisplayName(entry),
      description: (entry) => (
        <>
          <SourceFile entry={entry} />
          {entry.errorMessage && (
            <FormError live={false} className="mt-0.5 break-words text-xs">
              {entry.errorMessage}
            </FormError>
          )}
          {entry.warnings.map((warning) => (
            <span key={warning} className="mt-0.5 block break-words text-xs text-status-degraded-text">
              {warning}
            </span>
          ))}
        </>
      ),
    },
    facts: [
      {
        id: "kind",
        header: "Kind",
        priority: "medium",
        card: true,
        width: "10rem",
        cell: ({ kind, namespace }) => kindLabel({ kind, namespace }),
      },
      timeColumn<Provenance>({
        id: "lastSynced",
        header: "Last sync",
        value: ({ lastSyncedAt }) => lastSyncedAt,
      }),
    ],
    actions: (entry) =>
      entry.status === "orphaned" && canDecide
        ? {
            primary: {
              label: "Keep in Checkstack",
              icon: Check,
              onClick: () => keepMutation.mutate({ provenanceId: entry.id }),
            },
            more: [{ kind: "delete", onClick: () => void requestDelete(entry) }],
          }
        : undefined,
  };

  return (
    <div className="space-y-4">
      {view === "orphaned" && total > 0 && (
        <p className="text-sm text-muted-foreground">
          The files of these items were removed from Git. Keep an item to edit it here from now on,
          or delete it.
        </p>
      )}
      <div>
        <DataTable
          surface={false}
          noun={{ singular: "item", plural: "items" }}
          data={page.items}
          columns={columns}
          getRowId={({ id }) => id}
          view={switcher}
          // One page of a longer list: sorting or searching it would lie.
          sortable={false}
          searchable={false}
          emptyState={<EmptyState embedded {...EMPTY[view]} />}
        />
        <ListPager offset={offset} shown={shown} total={total} onOffsetChange={setOffset} />
      </div>
    </div>
  );
};
