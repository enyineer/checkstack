import React from "react";
import { useNavigate } from "react-router";
import { extractErrorMessage, resolveRoute } from "@checkstack/common";
import { usePluginClient, wrapInSuspense } from "@checkstack/frontend-api";
import {
  StorageApi,
  storageRoutes,
  type NamespaceInfo,
  type StorageOverview,
  type StorageSizeClass,
} from "@checkstack/storage-common";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertTitle,
  LoadingSpinner,
  QueryBoundary,
  SettingsPageLayout,
  SettingsSection,
  formatBytes,
  useConfirm,
} from "@checkstack/ui";
import { AdapterLibrary } from "../components/AdapterLibrary";
import { ClassCard } from "../components/ClassCard";
import { UsageSection } from "../components/UsageSection";
import { VisibilitySection } from "../components/VisibilitySection";
import {
  anyMoveRunning,
  movePending,
  sizeClassLabel,
  storedObjects,
} from "../storage.logic";

const POLL_MS = 2000;

const OverviewBody: React.FC<{ overview: StorageOverview }> = ({
  overview,
}) => {
  const client = usePluginClient(StorageApi);
  const navigate = useNavigate();
  const confirm = useConfirm();
  const [notice, setNotice] = React.useState<string>();

  const select = client.selectAdapter.useGatedMutation({
    toast: { ok: "Storage choice saved" },
  });
  const move = client.startMove.useGatedMutation({
    onSuccess: (result) => {
      setNotice(
        result.started
          ? undefined
          : (result.reason ?? "The move did not start."),
      );
    },
  });
  const cleanUp = client.runGc.useGatedMutation({
    onSuccess: ({ results }) => {
      const deleted = results.reduce((sum, entry) => sum + entry.deleted, 0);
      const reclaimed = results.reduce(
        (sum, entry) => sum + entry.bytesReclaimed,
        0,
      );
      const skipped = results.find((entry) => !entry.ran);
      setNotice(
        skipped && deleted === 0
          ? (skipped.reason ?? "Nothing was cleaned up.")
          : `Clean-up deleted ${deleted} ${deleted === 1 ? "file" : "files"} (${formatBytes(reclaimed)}).`,
      );
    },
  });
  const canChange = select.allowed;

  const goSetup = ({ adapterId }: { adapterId: string }) =>
    void navigate(resolveRoute(storageRoutes.routes.adapter, { adapterId }));

  const onSelect = async ({
    sizeClass,
    adapterId,
  }: {
    sizeClass: StorageSizeClass;
    adapterId: string | null;
  }) => {
    setNotice(undefined);
    const adapter = overview.adapters.find((entry) => entry.id === adapterId);
    if (adapter && !adapter.configured) {
      goSetup({ adapterId: adapter.id });
      return;
    }
    try {
      await select.mutateAsync({ sizeClass, adapterId });
    } catch (error) {
      setNotice(extractErrorMessage(error, "The choice could not be saved."));
    }
  };

  const onMove = async ({ sizeClass }: { sizeClass: StorageSizeClass }) => {
    setNotice(undefined);
    const pending = movePending({ overview, sizeClass });
    const target = overview.classes.find(
      (entry) => entry.sizeClass === sizeClass,
    )?.adapterId;
    const confirmed = await confirm({
      title: `Move ${sizeClassLabel({ sizeClass }).toLowerCase()}`,
      description: `Copy ${pending.objects} ${pending.objects === 1 ? "file" : "files"} (${formatBytes(pending.bytes)}) to ${target}. Each file is verified by its SHA-256 before the old copy is removed. Files stay readable while they move.`,
      confirmLabel: "Start move",
      variant: "warning",
    });
    if (!confirmed) return;
    try {
      await move.mutateAsync({ sizeClass });
    } catch (error) {
      setNotice(extractErrorMessage(error, "The move could not start."));
    }
  };

  const onCleanUp = async ({ namespace }: { namespace: NamespaceInfo }) => {
    setNotice(undefined);
    const confirmed = await confirm({
      title: `Clean up ${namespace.id}`,
      description:
        "Delete stored files that this feature no longer uses and that are older than the grace period (24 hours by default). This cannot be undone.",
      confirmLabel: "Delete unused files",
      variant: "danger",
    });
    if (!confirmed) return;
    try {
      await cleanUp.mutateAsync({ namespace: namespace.id });
    } catch (error) {
      setNotice(extractErrorMessage(error, "The clean-up failed."));
    }
  };

  const inUse = new Map<string, string[]>();
  for (const selection of overview.classes) {
    if (!selection.adapterId) continue;
    inUse.set(selection.adapterId, [
      ...(inUse.get(selection.adapterId) ?? []),
      sizeClassLabel({ sizeClass: selection.sizeClass }).toLowerCase(),
    ]);
  }

  return (
    <div className="space-y-6">
      {notice && (
        <Alert variant="info">
          <AlertContent>
            <AlertDescription>{notice}</AlertDescription>
          </AlertContent>
        </Alert>
      )}

      <SettingsSection
        id="classes"
        title="Where files are stored"
        description="Each size class stores new files on one adapter. Existing files stay readable where they are until you move them."
      >
        <div className="grid gap-3 p-4 lg:grid-cols-2">
          {overview.classes.map((selection) => (
            <ClassCard
              key={selection.sizeClass}
              selection={selection}
              adapters={overview.adapters}
              move={
                overview.moves.find(
                  (entry) => entry.sizeClass === selection.sizeClass,
                ) ?? {
                  sizeClass: selection.sizeClass,
                  status: "idle",
                  target: null,
                  total: 0,
                  moved: 0,
                  bytesMoved: 0,
                  error: null,
                  startedAt: null,
                  finishedAt: null,
                }
              }
              pending={movePending({
                overview,
                sizeClass: selection.sizeClass,
              })}
              storedObjects={storedObjects({
                overview,
                sizeClass: selection.sizeClass,
              })}
              canChange={canChange}
              busy={select.isPending || move.isPending}
              onSelect={(args) => void onSelect(args)}
              onMove={(args) => void onMove(args)}
              onSetup={goSetup}
            />
          ))}
        </div>
      </SettingsSection>

      {overview.visibility.length > 0 && (
        <SettingsSection
          id="visibility"
          title="Instances and shared folders"
          description="A local folder only works for several instances when all of them mount the same volume. Every instance reports what it can see."
        >
          <div className="p-4">
            <VisibilitySection
              visibility={overview.visibility}
              adapters={overview.adapters}
            />
          </div>
        </SettingsSection>
      )}

      <SettingsSection
        id="usage"
        title="Usage by feature"
        description="What each feature keeps, on which adapter, and the clean-up of files nothing uses any more."
      >
        <div className="p-4">
          {overview.namespaces.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No feature has stored a file yet.
            </p>
          ) : (
            <UsageSection
              namespaces={overview.namespaces}
              adapters={overview.adapters}
              canChange={canChange}
              busy={cleanUp.isPending}
              onCleanUp={(args) => void onCleanUp(args)}
            />
          )}
        </div>
      </SettingsSection>

      <SettingsSection
        id="adapters"
        title="Adapter library"
        description="Every adapter installed on this instance, with what it needs and what it costs."
      >
        <div className="p-4">
          <AdapterLibrary
            adapters={overview.adapters}
            inUse={inUse}
            canChange={canChange}
            onSetup={goSetup}
          />
        </div>
      </SettingsSection>
    </div>
  );
};

const OverviewContent: React.FC = () => {
  const client = usePluginClient(StorageApi);
  const overviewQuery = client.getOverview.useGatedQuery(
    {},
    {
      // Poll while a move runs so its progress and its end show live.
      refetchInterval: (query) =>
        anyMoveRunning({ overview: query.state.data }) ? POLL_MS : false,
    },
  );
  return (
    <SettingsPageLayout title="Storage">
      <QueryBoundary
        query={overviewQuery}
        resource="storage"
        loading={<LoadingSpinner />}
        denied={
          <Alert variant="warning">
            <AlertContent>
              <AlertTitle>You cannot see storage</AlertTitle>
              <AlertDescription>
                Ask an administrator for the storage permission.
              </AlertDescription>
            </AlertContent>
          </Alert>
        }
      >
        {(overview) => <OverviewBody overview={overview} />}
      </QueryBoundary>
    </SettingsPageLayout>
  );
};

export const StorageOverviewPage = wrapInSuspense(OverviewContent);
