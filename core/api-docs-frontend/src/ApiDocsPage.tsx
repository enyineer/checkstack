import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CopyableValue,
  Input,
  QueryErrorState,
  MarkdownBlock,
  SegmentedControl,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsPageLayout,
  StatusBadge,
  Toggle,
  cn,
  focusRing,
  usePerformance,
  TableScroller,
  IdText,
  Label,
} from "@checkstack/ui";
import { readyData, usePluginClient, useRuntimeConfig } from "@checkstack/frontend-api";
import {
  ApiDocsApi,
  endpointAvailability,
  type ApiOverview,
  type EndpointSummary,
} from "@checkstack/api-docs-common";
import { ChevronDown, LinkHorizontal, Check } from "lucide-react";
import { EndpointDetailPanel } from "./EndpointDetailPanel";
import {
  DEFAULT_FILTERS,
  filterEndpoints,
  groupByPlugin,
  parseEndpointId,
  type AudienceFilter,
  type EffectFilter,
} from "./filter.logic";
import { useCallerAccess } from "./use-caller-access";
import { accessKindForUserType } from "./apiDocsStatus.logic";
import { countLabel, trimTrailingSlashes } from "@checkstack/common";

type View = "overview" | "endpoints";

const ALL_PLUGINS = "__all";

function MethodChip({ method }: { method: string }) {
  return (
    <code className="inline-flex w-14 shrink-0 justify-center rounded border border-border bg-surface-inset px-1.5 py-0.5 font-mono text-xs font-bold text-foreground">
      {method}
    </code>
  );
}

function EndpointRow({
  endpoint,
  open,
  onToggle,
  availabilityLabel,
}: {
  endpoint: EndpointSummary;
  open: boolean;
  onToggle: () => void;
  availabilityLabel: "yes" | "no" | undefined;
}) {
  const { isLowPower } = usePerformance();
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className={cn(
        "flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-surface-inset",
        focusRing,
        !isLowPower && "transition-colors",
      )}
    >
      <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground", !open && "-rotate-90")} />
      <MethodChip method={endpoint.method} />
      <span className="flex min-w-0 flex-1 flex-col">
        <code
          className={cn(
            "truncate font-mono text-sm font-medium",
            endpoint.deprecated && "line-through decoration-1",
          )}
        >
          {endpoint.procedure}
        </code>
        <span className="truncate text-xs text-muted-foreground">{endpoint.summary}</span>
      </span>
      <span className="flex shrink-0 items-center gap-2">
        {endpoint.deprecated && <Badge variant="secondary">Deprecated</Badge>}
        {endpoint.effect !== "read" && (
          <Badge variant="outline">{endpoint.effect === "destructive" ? "Destructive" : "Write"}</Badge>
        )}
        {availabilityLabel && (
          <StatusBadge
            size="sm"
            status={availabilityLabel === "yes" ? "up" : "nodata"}
            label={availabilityLabel === "yes" ? "You can call" : "No access"}
          />
        )}
        <StatusBadge
          size="sm"
          status={accessKindForUserType(endpoint.userType)}
          label={endpoint.userType}
        />
      </span>
    </button>
  );
}

function OpenEndpoint({
  endpoint,
  availability,
}: {
  endpoint: EndpointSummary;
  availability: ReturnType<typeof endpointAvailability> | undefined;
}) {
  const client = usePluginClient(ApiDocsApi);
  const detail = client.getEndpoint.useGatedQuery({
    plugin: endpoint.plugin,
    procedure: endpoint.procedure,
  });
  const [copied, setCopied] = useState(false);
  const copyLink = async () => {
    const url = new URL(globalThis.location.href);
    url.searchParams.set("endpoint", endpoint.id);
    url.searchParams.set("view", "endpoints");
    await navigator.clipboard.writeText(url.toString());
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  if (detail.state === "denied") return null;
  if (detail.state === "loading" || detail.state === "idle") {
    return <p className="border-t border-border bg-card p-4 text-sm text-muted-foreground">Loading...</p>;
  }
  if (detail.state === "error") {
    return (
      <div className="border-t border-border bg-card p-4">
        <QueryErrorState
          error={detail.error}
          resource="this endpoint"
          onRetry={() => void detail.refetch()}
        />
      </div>
    );
  }
  const data = detail.data;
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 border-t border-border bg-card px-4 pt-3">
        <code className="min-w-0 flex-1 break-all font-mono text-xs text-muted-foreground">
          {data.path}
        </code>
        <Button variant="ghost" size="sm" onClick={copyLink} aria-label="Copy link to this endpoint">
          {copied ? <Check className="mr-1 size-3.5" /> : <LinkHorizontal className="mr-1 size-3.5" />}
          {copied ? "Copied" : "Copy link"}
        </Button>
      </div>
      <EndpointDetailPanel detail={data} availability={availability} />
    </div>
  );
}

function OverviewView({
  overview,
  onPickPlugin,
}: {
  overview: ApiOverview;
  onPickPlugin: (plugin: string) => void;
}) {
  const config = useRuntimeConfig();
  const baseUrl = config.baseUrl || globalThis.location.origin;
  return (
    <div className="space-y-4">
      <Card className="bg-card">
        <CardHeader>
          <CardTitle>Base URL</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <CopyableValue value={`${trimTrailingSlashes(baseUrl)}/rest`} label="REST base URL" />
          <p className="text-sm text-muted-foreground">
            {countLabel({ count: overview.totals.endpoints, singular: "endpoint" })} in {countLabel({ count: overview.plugins.length, singular: "plugin" })};{" "}
            {overview.totals.external} accept an application key
            {overview.totals.deprecated > 0 ? `; ${overview.totals.deprecated} deprecated` : ""}. The
            machine-readable{" "}
            <a className="text-link underline" href="/api/openapi.json" target="_blank" rel="noreferrer">
              OpenAPI document
            </a>{" "}
            is served at <code className="font-mono">/api/openapi.json</code> (it needs your session or key).
          </p>
        </CardContent>
      </Card>

      {overview.sections.map((section) => (
        <Card key={section.id} className="bg-card">
          <CardHeader>
            <CardTitle>{section.title}</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            <div className="min-w-0 break-words [&_pre]:overflow-x-auto [&_table]:block [&_table]:overflow-x-auto">
              <MarkdownBlock size="sm">{section.body}</MarkdownBlock>
            </div>
            {section.id === "authentication" && (
              <div className="mt-3">
                <CopyableValue
                  value="Authorization: Bearer ck_<application-id>_<secret>"
                  label="Authorization header"
                />
              </div>
            )}
          </CardContent>
        </Card>
      ))}

      <Card className="bg-card">
        <CardHeader>
          <CardTitle>Error codes</CardTitle>
        </CardHeader>
        <CardContent>
          <TableScroller label="Error codes">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th scope="col" className="py-1.5 pr-3 font-medium">Code</th>
                  <th scope="col" className="py-1.5 pr-3 font-medium">HTTP</th>
                  <th scope="col" className="py-1.5 font-medium">Meaning</th>
                </tr>
              </thead>
              <tbody>
                {overview.errorCodes.map((error) => (
                  <tr key={error.code} className="border-b border-border last:border-0">
                    <td className="py-1.5 pr-3 font-mono text-xs">{error.code}</td>
                    <td className="py-1.5 pr-3 tabular-nums">{error.status}</td>
                    <td className="py-1.5 text-muted-foreground">
                      <MarkdownBlock size="sm" prose={false}>{error.meaning}</MarkdownBlock>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroller>
        </CardContent>
      </Card>

      <Card className="bg-card">
        <CardHeader>
          <CardTitle>Plugins</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {overview.plugins.map((plugin) => (
              <li key={plugin.id}>
                <button
                  type="button"
                  onClick={() => onPickPlugin(plugin.id)}
                  className={cn(
                    "flex w-full items-center justify-between rounded border border-border bg-card px-3 py-2 text-left hover:bg-surface-inset",
                    focusRing,
                  )}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{plugin.title}</span>
                    <span className="block truncate font-mono text-xs text-muted-foreground">
                      <IdText value={`/rest/${plugin.id}/v${plugin.version}`} />
                    </span>
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                    {plugin.externalEndpointCount} of {plugin.endpointCount} open to keys
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted-foreground">
            Open to keys means an application key can call the endpoint. The total above counts every endpoint, including those only signed-in users can call.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

export function ApiDocsPage() {
  const client = usePluginClient(ApiDocsApi);
  const [params, setParams] = useSearchParams();
  const selectedId = params.get("endpoint");
  const view: View = params.get("view") === "overview" || (!selectedId && params.get("view") !== "endpoints") ? "overview" : "endpoints";

  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const overviewQuery = client.getOverview.useGatedQuery();
  const endpointsQuery = client.searchEndpoints.useGatedQuery({ includeInternal: true, limit: 1000 });
  const { caller } = useCallerAccess();
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set());

  // Only ready data reaches the list; the error and denied states are handled
  // before it renders (below), so an empty fallback never reads as "no endpoint".
  const endpointsData = readyData(endpointsQuery);
  const overview = readyData(overviewQuery);
  const endpoints = useMemo(() => endpointsData?.endpoints ?? [], [endpointsData]);
  const availabilityOf = useMemo(
    () => (endpoint: EndpointSummary) =>
      caller
        ? endpointAvailability({ gate: endpoint.gate, userType: endpoint.userType, caller })
        : undefined,
    [caller],
  );
  const filtered = useMemo(
    () => filterEndpoints({ endpoints, filters, availabilityOf }),
    [endpoints, filters, availabilityOf],
  );
  const groups = useMemo(() => groupByPlugin({ endpoints: filtered }), [filtered]);

  const selected = parseEndpointId({ id: selectedId });
  const rowRef = useRef<HTMLLIElement | null>(null);
  const scrolledFor = useRef<string | null>(null);
  useEffect(() => {
    if (selectedId && rowRef.current && scrolledFor.current !== selectedId) {
      scrolledFor.current = selectedId;
      rowRef.current.scrollIntoView({ block: "start" });
    }
  });

  const update = (patch: Partial<typeof filters>) => setFilters((f) => ({ ...f, ...patch }));
  const setView = (next: View) => {
    const copy = new URLSearchParams(params);
    copy.set("view", next);
    if (next === "overview") copy.delete("endpoint");
    setParams(copy, { replace: true });
  };
  const toggleEndpoint = (id: string) => {
    const copy = new URLSearchParams(params);
    copy.set("view", "endpoints");
    if (copy.get("endpoint") === id) copy.delete("endpoint");
    else copy.set("endpoint", id);
    setParams(copy, { replace: true });
  };
  const pickPlugin = (plugin: string) => {
    update({ plugin });
    setView("endpoints");
  };

  const searching = filters.query.trim() !== "" || filters.plugin !== "" || filters.mineOnly;
  const groupOpen = (group: { plugin: string }) =>
    searching || openGroups.has(group.plugin) || selected?.plugin === group.plugin;
  const toggleGroup = (plugin: string) =>
    setOpenGroups((prev) => {
      const next = new Set(prev);
      if (next.has(plugin)) next.delete(plugin);
      else next.add(plugin);
      return next;
    });

  const denied = overviewQuery.state === "denied" || endpointsQuery.state === "denied";
  const failure =
    overviewQuery.state === "error"
      ? overviewQuery.error
      : endpointsQuery.state === "error"
        ? endpointsQuery.error
        : undefined;
  const loading = !denied && failure === undefined && (overview === undefined || endpointsData === undefined);
  const retry = () => {
    if (overviewQuery.state === "error") void overviewQuery.refetch();
    if (endpointsQuery.state === "error") void endpointsQuery.refetch();
  };

  return (
    <SettingsPageLayout title="Developer tools" loading={loading} allowed={!denied}>
      {failure ? (
        <QueryErrorState error={failure} resource="the API reference" onRetry={retry} />
      ) : (
        // The API reference is developer documentation: procedure names
        // (`catalog.listSystems`), plugin ids and collector ids inside the
        // descriptions are the content a developer reads and types, so the
        // whole reference is an identifier area (the mark `<IdText>` sets).
        <div className="space-y-4" data-id-display="quote">
          {/* A segmented control, not tabs: the page's section tabs are the
              one tab row. */}
          <SegmentedControl
            ariaLabel="API reference view"
            options={[
              { value: "overview", label: "Overview" },
              { value: "endpoints", label: "Endpoints" },
            ]}
            value={view}
            onValueChange={(next) => setView(next)}
          />

          {view === "overview" && overview && (
            <OverviewView overview={overview} onPickPlugin={pickPlugin} />
          )}

          {view === "endpoints" && (
            <>
              <div className="flex flex-wrap items-end gap-3 rounded-md border border-border bg-card p-3">
                <div className="min-w-56 flex-1">
                  <Label htmlFor="api-search" className="font-normal leading-normal mb-1 block text-xs text-muted-foreground">
                    Search endpoints
                  </Label>
                  <Input
                    id="api-search"
                    type="search"
                    value={filters.query}
                    onChange={(event) => update({ query: event.target.value })}
                    placeholder="Name or description, e.g. create incident"
                  />
                </div>
                <div className="w-48">
                  <span id="api-plugin-label" className="mb-1 block text-xs text-muted-foreground">
                    Plugin
                  </span>
                  <Select
                    value={filters.plugin === "" ? ALL_PLUGINS : filters.plugin}
                    onValueChange={(value) => update({ plugin: value === ALL_PLUGINS ? "" : value })}
                  >
                    <SelectTrigger aria-labelledby="api-plugin-label">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={ALL_PLUGINS}>All plugins</SelectItem>
                      {(overview?.plugins ?? []).map((plugin) => (
                        <SelectItem key={plugin.id} value={plugin.id}>
                          {plugin.title}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <SegmentedControl<EffectFilter>
                  ariaLabel="Read or write"
                  size="sm"
                  value={filters.effect}
                  onValueChange={(effect) => update({ effect })}
                  options={[
                    { value: "all", label: "All" },
                    { value: "read", label: "Reads" },
                    { value: "write", label: "Writes" },
                  ]}
                />
                <SegmentedControl<AudienceFilter>
                  ariaLabel="Who can call"
                  size="sm"
                  value={filters.audience}
                  onValueChange={(audience) => update({ audience })}
                  options={[
                    { value: "key", label: "App key", title: "Endpoints an application key can call" },
                    { value: "all", label: "Everything", title: "Also browser-only and backend endpoints" },
                  ]}
                />
                <div className="flex items-center gap-2">
                  <Toggle
                    checked={filters.mineOnly}
                    onCheckedChange={(mineOnly) => update({ mineOnly })}
                    aria-label="Only what I can call"
                    disabled={!caller}
                  />
                  <span className="text-sm">Only what I can call</span>
                </div>
              </div>
              <p className="text-xs text-muted-foreground" aria-live="polite">
                {filtered.length} of {countLabel({ count: endpoints.length, singular: "endpoint" })}
                {filters.mineOnly
                  ? " you can call: global rules and team grants both count."
                  : "."}
              </p>

              {groups.length === 0 ? (
                <div className="rounded-md border border-border bg-card p-6 text-center text-sm text-muted-foreground">
                  No endpoint matches. Try fewer words or switch &quot;App key&quot; to &quot;Everything&quot;.
                  <div className="mt-2">
                    <Button variant="secondary" size="sm" onClick={() => setFilters(DEFAULT_FILTERS)}>
                      Reset filters
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  {groups.map((group) => {
                    const open = groupOpen(group);
                    return (
                      <section key={group.plugin} className="overflow-hidden rounded-md border border-border bg-card">
                        <h3>
                          <button
                            type="button"
                            onClick={() => toggleGroup(group.plugin)}
                            aria-expanded={open}
                            className={cn(
                              "flex w-full items-baseline justify-between gap-3 px-3 py-2 text-left hover:bg-surface-inset",
                              focusRing,
                            )}
                          >
                            <span className="flex items-center gap-2 text-base font-semibold">
                              <ChevronDown className={cn("size-4 text-muted-foreground", !open && "-rotate-90")} />
                              {group.title}
                              <code className="font-mono text-xs font-normal text-muted-foreground">
                                {group.plugin}
                              </code>
                            </span>
                            <span className="text-xs text-muted-foreground tabular-nums">
                              {countLabel({ count: group.endpoints.length, singular: "endpoint" })}
                            </span>
                          </button>
                        </h3>
                        {open && (
                          <ul className="divide-y divide-border border-t border-border">
                            {group.endpoints.map((endpoint) => {
                              const isOpen = selectedId === endpoint.id;
                              const verdict = availabilityOf(endpoint);
                              return (
                                <li key={endpoint.id} ref={isOpen ? rowRef : undefined} id={`endpoint-${endpoint.id}`}>
                                  <EndpointRow
                                    endpoint={endpoint}
                                    open={isOpen}
                                    onToggle={() => toggleEndpoint(endpoint.id)}
                                    availabilityLabel={
                                      verdict === undefined ? undefined : verdict.available ? "yes" : "no"
                                    }
                                  />
                                  {isOpen && <OpenEndpoint endpoint={endpoint} availability={verdict} />}
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </section>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </SettingsPageLayout>
  );
}
