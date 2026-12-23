import React from "react";
import { useAutomationCrumbLabel } from "./automation-crumb";
import { Link, useParams, useSearchParams } from "react-router";
import { ChevronLeft, Package, X } from "lucide-react";
import {
  isObjectMissing,
  accessApiRef,
  readyData,
  useApi,
  useGatedInfiniteQuery,
  usePluginClient,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import {
  AutomationApi,
  automationRoutes,
  pluginMetadata,
  RUN_SUBJECT_KINDS,
  type ArtifactStateFilter,
} from "@checkstack/automation-common";
import { APP_DOC_SLUGS, docsPath, resolveRoute } from "@checkstack/common";
import {
  NotFound,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  Label,
  LoadingSpinner,
  PageLayout,
  QueryErrorState,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@checkstack/ui";
import { StateFilterGroup } from "../components/StateFilterGroup";
import { ArtifactsTable } from "../components/ArtifactsTable";
import {
  ARTIFACT_STATE_OPTIONS,
  artifactFiltersToParams,
  artifactTypeOptions,
  artifactsPageInput,
  distinctArtifactKeys,
  mergeArtifactPages,
  nextArtifactsCursor,
  parseArtifactFilters,
  toArtifactRow,
  type ArtifactFilters,
} from "./artifacts.logic";
import { useEntityLinks } from "./use-entity-links";

/** Docs section explaining artifacts and where they are shown. */
const ARTIFACTS_DOCS_HREF = docsPath({ slug: APP_DOC_SLUGS.automations, anchor: "where-to-see-the-results" });

/** Select value for "every type" (Radix Select has no empty value). */
const ALL_TYPES = "__all__";

const TYPE_FILTER_ID = "artifact-type-filter";

/**
 * The automation's Artifacts tab: the records its steps produced (incidents
 * opened, Jira issues filed, ...), newest first. Filtered by state (open by
 * default) and type, keyset-paged with "Load more". Filters live in the URL,
 * so the system page can link to "this automation's records for this system".
 */
const ArtifactsPageContent: React.FC = () => {
  const { automationId = "" } = useParams<{ automationId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = React.useMemo(
    () => parseArtifactFilters({ params: searchParams }),
    [searchParams],
  );
  const setFilters = React.useCallback(
    (next: ArtifactFilters) => {
      setSearchParams(artifactFiltersToParams({ filters: next }), {
        replace: true,
      });
    },
    [setSearchParams],
  );

  const client = usePluginClient(AutomationApi);
  const accessApi = useApi(accessApiRef);
  // The same gate as the route: reading this automation (global read rule or
  // a team grant on it).
  const access = accessApi.useProcedureAccess(
    AutomationApi.contract.getAutomation,
    { id: automationId },
  );
  const enabled = automationId !== "" && access.allowed;

  // Title / crumb only (labels, never the list's empty state).
  const automationRead = client.getAutomation.useGatedQuery(
    { id: automationId },
    // The editor seeds its form from this cache key once; drop the entry on
    // unmount so a lingering copy cannot seed it stale (see RunsPage).
    { enabled, gcTime: 0 },
  );
  const automation = readyData(automationRead);
  useAutomationCrumbLabel({ name: automation?.name });
  // Type labels and filter options only: an unreadable type list shows the
  // raw type id.
  const typesData = readyData(
    client.listArtifactTypes.useGatedQuery(undefined, { enabled }),
  );
  const types = React.useMemo(() => typesData?.items ?? [], [typesData]);

  const artifactsQuery = useGatedInfiniteQuery({
    reads: AutomationApi.contract.listArtifacts,
    gateInput: { automationId },
    // Starts with the plugin id, so automation mutations and run signals
    // refresh it like every other automation query.
    queryKey: [[pluginMetadata.pluginId, "listArtifacts", "pages"], automationId, filters],
    queryFn: ({ pageParam }) =>
      client.listArtifacts.call(
        artifactsPageInput({ automationId, filters, cursor: pageParam }),
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => nextArtifactsCursor({ lastPage }),
    enabled,
  });

  const artifactPages = readyData(artifactsQuery);
  const artifacts = React.useMemo(
    () => mergeArtifactPages({ pages: artifactPages?.pages }),
    [artifactPages],
  );
  const keys = React.useMemo(() => distinctArtifactKeys({ artifacts }), [artifacts]);
  const entityLinks = useEntityLinks({ kind: RUN_SUBJECT_KINDS.system, ids: keys });
  const rows = React.useMemo(
    () =>
      artifacts.map((artifact) =>
        toArtifactRow({ artifact, types, entityLinks }),
      ),
    [artifacts, types, entityLinks],
  );

  const typeOptions = React.useMemo(() => artifactTypeOptions({ types }), [types]);
  const keyLabel = filters.key
    ? (entityLinks[filters.key]?.label ?? filters.key)
    : undefined;
  const filtered = filters.state !== "open" || !!filters.type || !!filters.key;

  if (isObjectMissing(automationRead)) {
    return (
      <NotFound
        subject="automation"
        backTo={{ label: "automations", to: resolveRoute(automationRoutes.routes.list) }}
      />
    );
  }

  return (
    <PageLayout
      title={
        automation
          ? `${automation.name} - artifacts`
          : "Artifacts"
      }
      subtitle="Records this automation's steps produced."
      loading={access.loading}
      allowed={access.allowed}
      actions={
        automationId && (
          <Link to={resolveRoute(automationRoutes.routes.edit, { automationId })}>
            <Button variant="secondary" size="sm">
              <ChevronLeft className="mr-1 h-4 w-4" />
              Back to automation
            </Button>
          </Link>
        )
      }
    >
      <Card>
        <CardHeader className="flex flex-col gap-3 border-b sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
          <CardTitle className="text-base">Artifacts</CardTitle>
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
            <div className="flex flex-col gap-1">
              <span aria-hidden="true" className="text-xs text-muted-foreground">
                State
              </span>
              <StateFilterGroup<ArtifactStateFilter>
                ariaLabel="State"
                options={ARTIFACT_STATE_OPTIONS}
                value={filters.state}
                onValueChange={(state) => setFilters({ ...filters, state })}
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor={TYPE_FILTER_ID} className="text-xs text-muted-foreground">
                Type
              </Label>
              <Select
                value={filters.type ?? ALL_TYPES}
                onValueChange={(value) =>
                  setFilters({
                    ...filters,
                    type: value === ALL_TYPES ? undefined : value,
                  })
                }
              >
                <SelectTrigger id={TYPE_FILTER_ID} className="w-full sm:w-56">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_TYPES}>All types</SelectItem>
                  {typeOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {filters.key && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setFilters({ ...filters, key: undefined })}
                aria-label={`Clear the key filter ${keyLabel ?? ""}`.trim()}
              >
                Key: {keyLabel}
                <X className="ml-1 h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {artifactsQuery.state === "denied" ||
          artifactsQuery.state === "idle" ? null : artifactsQuery.state ===
            "loading" ? (
            <div className="flex justify-center p-6">
              <LoadingSpinner />
            </div>
          ) : artifactsQuery.state === "error" ? (
            <div className="p-4">
              <QueryErrorState
                error={artifactsQuery.error}
                onRetry={() => void artifactsQuery.refetch()}
              />
            </div>
          ) : rows.length === 0 ? (
            <div className="p-4">
              {filtered ? (
                <EmptyState
                  icon={<Package className="h-8 w-8 text-muted-foreground" />}
                  title="No artifacts match these filters"
                  description="Try another state or type."
                  actions={
                    <Button variant="secondary" onClick={() => setFilters({ state: "open" })}>
                      Show open artifacts
                    </Button>
                  }
                />
              ) : (
                <EmptyState
                  icon={<Package className="h-8 w-8 text-muted-foreground" />}
                  title={
                    artifactsQuery.scope === "visible"
                      ? "No open artifacts you can see"
                      : "No open artifacts"
                  }
                  description={
                    <>
                      Artifacts are the records this automation&apos;s steps
                      produce, such as an incident it opened or a Jira issue it
                      filed. Each belongs to a system (or another item) and
                      stays open until it is resolved or a Close artifact step
                      closes it.{" "}
                      <a
                        href={ARTIFACTS_DOCS_HREF}
                        target="_blank"
                        rel="noreferrer"
                        className="text-link underline underline-offset-2 hover:no-underline"
                      >
                        Learn more about artifacts
                      </a>
                    </>
                  }
                />
              )}
            </div>
          ) : (
            <div className="p-2 sm:p-0">
              <ArtifactsTable rows={rows} />
              {artifactsQuery.hasNextPage && (
                <div className="flex justify-center border-t border-border p-3">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void artifactsQuery.fetchNextPage()}
                    disabled={artifactsQuery.isFetchingNextPage}
                  >
                    {artifactsQuery.isFetchingNextPage ? "Loading..." : "Load more"}
                  </Button>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </PageLayout>
  );
};

export const ArtifactsPage = wrapInSuspense(ArtifactsPageContent);
