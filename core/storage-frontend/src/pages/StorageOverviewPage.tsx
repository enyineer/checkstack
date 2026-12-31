import React from "react";
import { useNavigate } from "react-router";
import { resolveRoute, countLabel } from "@checkstack/common";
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
  cleanUpResult,
  movePending,
  NEW_FILES_ONLY,
  sharedFolders,
  sizeClassLabel,
  storageOptionName,
  storedObjects,
} from "../storage.logic";
import { useChooseStorage, type FailedChoice } from "../useChooseStorage";
import { FailedChoiceAlert } from "../components/FailedChoiceAlert";

const POLL_MS = 2000;

const OverviewBody: React.FC<{ overview: StorageOverview }> = ({
  overview,
}) => {
  const client = usePluginClient(StorageApi);
  const navigate = useNavigate();
  const confirm = useConfirm();
  const [notice, setNotice] = React.useState<string>();

  const choice = useChooseStorage();
  const [failedChoice, setFailedChoice] = React.useState<FailedChoice>();
  const move = client.startMove.useGatedMutation({
    toast: { fail: "Could not start the move" },
    onSuccess: (result) => {
      setNotice(
        result.started
          ? undefined
          : (result.reason ?? "The move did not start."),
      );
    },
  });
  const cleanUp = client.runGc.useGatedMutation({
    onSuccess: ({ results }) => setNotice(cleanUpResult({ results })),
  });
  const canChange = choice.allowed;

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
    setFailedChoice(undefined);
    const adapter = overview.adapters.find((entry) => entry.id === adapterId);
    if (adapter && !adapter.configured) {
      goSetup({ adapterId: adapter.id });
      return;
    }
    setFailedChoice(await choice.choose({ sizeClass, adapter: adapter ?? null }));
  };

  const onMove = async ({ sizeClass }: { sizeClass: StorageSizeClass }) => {
    setNotice(undefined);
    const pending = movePending({ overview, sizeClass });
    const target = overview.classes.find(
      (entry) => entry.sizeClass === sizeClass,
    )?.adapterId;
    if (!target) return;
    const confirmed = await confirm.confirmAction({
      action: "move",
      type: "files",
      name: sizeClassLabel({ sizeClass }).toLowerCase(),
      effect: `${countLabel({ count: pending.objects, singular: "file" })} (${formatBytes(pending.bytes)}) ${pending.objects === 1 ? "is" : "are"} copied to ${storageOptionName({ adapters: overview.adapters, id: target })}. Each file is checked before the old copy is deleted, and files stay readable while they move.`,
    });
    if (!confirmed) return;
    move.mutate({ sizeClass });
  };

  const onCleanUp = async ({ namespace }: { namespace: NamespaceInfo }) => {
    setNotice(undefined);
    await confirm.confirmAction({
      action: "cleanUp",
      type: "files",
      name: "unused files",
      effect: `Files that ${namespace.title} stored more than 24 hours ago and no longer uses are deleted. This cannot be undone.`,
      run: () => cleanUp.mutateAsync({ namespace: namespace.id }),
    });
  };

  const inUse = new Map<string, string[]>();
  for (const selection of overview.classes) {
    if (!selection.adapterId) continue;
    inUse.set(selection.adapterId, [
      ...(inUse.get(selection.adapterId) ?? []),
      sizeClassLabel({ sizeClass: selection.sizeClass }).toLowerCase(),
    ]);
  }

  const shared = sharedFolders({ visibility: overview.visibility });

  return (
    <div className="space-y-6">
      {notice && (
        <Alert tone="info">
          <AlertContent>
            <AlertDescription>{notice}</AlertDescription>
          </AlertContent>
        </Alert>
      )}

      {failedChoice && (
        <FailedChoiceAlert
          failed={failedChoice}
          onSetup={() => goSetup({ adapterId: failedChoice.adapter.id })}
        />
      )}

      <SettingsSection
        id="classes"
        title="Where files are stored"
        description={NEW_FILES_ONLY}
      >
        <div className="grid gap-3 lg:grid-cols-2">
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
                  missing: 0,
                  missingObjects: [],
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
              busy={choice.pending || move.isPending}
              testing={choice.testing}
              onSelect={(args) => void onSelect(args)}
              onMove={(args) => void onMove(args)}
              onSetup={goSetup}
            />
          ))}
        </div>
      </SettingsSection>

      {shared.length > 0 && (
        <SettingsSection
          id="visibility"
          title="Shared folder"
          description="With several servers, a local folder only works when all of them use the same one. Every server reports which others it can see."
        >
          <VisibilitySection visibility={shared} adapters={overview.adapters} />
        </SettingsSection>
      )}

      <SettingsSection
        id="usage"
        title="What is stored"
        description="How much each feature stores and where."
      >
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
      </SettingsSection>

      <SettingsSection
        id="adapters"
        title="Storage options"
        description="Every place that can store files, with what it needs."
      >
          <AdapterLibrary
            adapters={overview.adapters}
            inUse={inUse}
            canChange={canChange}
            onSetup={goSetup}
          />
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
      refetchInterval: (overview) =>
        anyMoveRunning({ overview }) ? POLL_MS : false,
    },
  );
  return (
    <SettingsPageLayout title="Storage">
      <QueryBoundary
        query={overviewQuery}
        resource="storage"
        kind="cards"
        denied={
          <Alert tone="warning">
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
