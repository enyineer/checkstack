import { useMemo } from "react";
import { Link, useSearchParams } from "react-router";
import { BookOpen, ShieldCheck } from "lucide-react";
import {
  cn,
  EmptyState,
  Input,
  QueryErrorState,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
  SettingsPageLayout,
  Panel,
  Subheading,
} from "@checkstack/ui";
import {
  readyData,
  usePluginClient,
} from "@checkstack/frontend-api";
import { GitOpsApi, gitopsRoutes } from "@checkstack/gitops-common";
import { resolveRoute } from "@checkstack/common";
import { extractErrorMessage } from "@checkstack/common";
import { useState } from "react";
import { KindDetail } from "../components/KindDetail";
import { KindOverview } from "../components/KindOverview";
import { ValidateYamlPanel } from "../components/ValidateYamlPanel";
import {
  groupKinds,
  parseSelection,
  selectionToSearch,
  type KindSelection,
  type KindTab,
} from "./kindRegistry.logic";

function selectionOfPicker({
  value,
  tab,
}: {
  value: string;
  tab: KindTab;
}): KindSelection {
  if (value.startsWith("kind:")) {
    return { view: "kind", kind: value.slice("kind:".length), tab: "about" };
  }
  return { view: value === "view:validate" ? "validate" : "overview", tab };
}

function navLinkClass({ active }: { active: boolean }): string {
  return cn(
    "flex items-center gap-2 rounded-md px-2 py-1.5 text-sm",
    active ? "bg-inset font-medium text-foreground" : "text-muted-foreground hover:bg-hover",
  );
}

/** Settings > Developer tools > Kind registry: how to write GitOps files. */
export function KindRegistryPage() {
  const client = usePluginClient(GitOpsApi);
  const [search, setSearch] = useSearchParams();
  const [query, setQuery] = useState("");

  const kindsRead = client.listKinds.useGatedQuery({});
  // Ready data only: the error / denied states are handled before the empty
  // state below can render.
  const data = readyData(kindsRead);
  const kinds = useMemo(() => data ?? [], [data]);

  const selection = useMemo(() => parseSelection({ search, kinds }), [search, kinds]);
  const groups = useMemo(() => groupKinds({ kinds, query }), [kinds, query]);

  const base = resolveRoute(gitopsRoutes.routes.kinds);
  const hrefFor = (next: KindSelection) => {
    const qs = selectionToSearch({ selection: next });
    return qs === "" ? base : `${base}?${qs}`;
  };
  const go = (next: KindSelection) => setSearch(selectionToSearch({ selection: next }));

  const validate = client.validateManifest.useMutation();

  const pickerValue =
    selection.view === "kind" && selection.kind
      ? `kind:${selection.kind}`
      : `view:${selection.view}`;

  const current = kinds.find((kind) => kind.kind === selection.kind);

  return (
    <SettingsPageLayout
      width="table"
      title="Developer tools"
      loading={kindsRead.state === "loading"}
      allowed={kindsRead.state !== "denied"}
    >
      {kindsRead.state === "error" && (
        <QueryErrorState
          error={kindsRead.error}
          resource="the kind registry"
          onRetry={() => void kindsRead.refetch()}
        />
      )}

      {kindsRead.state === "ready" && kinds.length === 0 && (
        <EmptyState
          title="No kinds are registered"
          description="Plugins register their kinds during startup."
        />
      )}

      {kinds.length > 0 && (
        <div className="@container">
        <div className="grid gap-4 @[56rem]:grid-cols-[12rem_minmax(0,1fr)] @[56rem]:gap-6">
          <div className="@[56rem]:hidden">
            <Select
              value={pickerValue}
              onValueChange={(value) => go(selectionOfPicker({ value, tab: selection.tab }))}
            >
              <SelectTrigger aria-label="Choose a page or kind">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="view:overview">Overview</SelectItem>
                <SelectItem value="view:validate">Validate YAML</SelectItem>
                {groups.map((group) => (
                  <SelectGroup key={group.title}>
                    <SelectLabel>{group.title}</SelectLabel>
                    {group.kinds.map((kind) => (
                      <SelectItem key={kind.kind} value={`kind:${kind.kind}`}>
                        {kind.kind}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                ))}
              </SelectContent>
            </Select>
          </div>
          <nav aria-label="Kinds" data-nav-column="kind-registry-index" className="hidden space-y-4 @[56rem]:block">
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search kinds"
              aria-label="Search kinds"
            />
            <ul className="space-y-0.5">
              <li>
                <Link
                  to={hrefFor({ view: "overview", tab: "about" })}
                  className={navLinkClass({ active: selection.view === "overview" })}
                  aria-current={selection.view === "overview" ? "page" : undefined}
                >
                  <BookOpen className="size-4" aria-hidden />
                  Overview
                </Link>
              </li>
              <li>
                <Link
                  to={hrefFor({ view: "validate", tab: "about" })}
                  className={navLinkClass({ active: selection.view === "validate" })}
                  aria-current={selection.view === "validate" ? "page" : undefined}
                >
                  <ShieldCheck className="size-4" aria-hidden />
                  Validate YAML
                </Link>
              </li>
            </ul>
            {groups.length === 0 && (
              <p className="px-2 text-sm text-muted-foreground">No kind matches "{query}".</p>
            )}
            {groups.map((group) => (
              <div key={group.title}>
                <Subheading variant="label" className="px-2 pb-1">
                  {group.title}
                </Subheading>
                <ul className="space-y-0.5">
                  {group.kinds.map((kind) => {
                    const active = selection.view === "kind" && selection.kind === kind.kind;
                    return (
                      <li key={`${kind.apiVersion}::${kind.kind}`}>
                        <Link
                          to={hrefFor({ view: "kind", kind: kind.kind, tab: "about" })}
                          className={navLinkClass({ active })}
                          aria-current={active ? "page" : undefined}
                        >
                          {kind.kind}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </nav>

          <Panel padding="lg" className="min-w-0">
            {selection.view === "overview" && <KindOverview />}
            {selection.view === "validate" && (
              <ValidateYamlPanel
                pending={validate.isPending}
                result={validate.data}
                errorMessage={
                  validate.error ? extractErrorMessage(validate.error, "Unknown error") : undefined
                }
                onValidate={({ content }) => validate.mutate({ content })}
              />
            )}
            {selection.view === "kind" && current && (
              <KindDetail
                kind={current}
                tab={selection.tab}
                onTabChange={(tab: KindTab) =>
                  go({ view: "kind", kind: current.kind, tab })
                }
                hrefForKind={(name) => hrefFor({ view: "kind", kind: name, tab: "about" })}
              />
            )}
          </Panel>
        </div>
        </div>
      )}
    </SettingsPageLayout>
  );
}
