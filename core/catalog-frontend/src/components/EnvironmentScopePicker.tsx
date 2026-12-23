import { useMemo, useState } from "react";
import { ChevronDown, Layers } from "lucide-react";
import {
  readyData,
  useApi,
  useGlobalScope,
  usePluginClient,
  useReportEnvironmentDirectory,
  useQueryClient,
} from "@checkstack/frontend-api";
import { CatalogApi } from "@checkstack/catalog-common";
import {
  NavigationApi,
  pluginMetadata as navigationMetadata,
} from "@checkstack/navigation-common";
import { authApiRef } from "@checkstack/auth-frontend/api";
import {
  Button,
  ListboxOption,
  Popover,
  PopoverContent,
  PopoverTrigger,
  QueryErrorState,
} from "@checkstack/ui";
import { environmentPickerLabel } from "./environment-scope.logic";

/**
 * The top bar's environment picker (TopBarScopeSlot). Writes the global
 * scope's `env` URL param. (The organization's default environment is reported
 * by `OrganizationDefaultEnvironmentReporter`, which also runs in kiosk mode.)
 * Signed-in users can make the
 * current environment their own default (navigation preferences).
 * Renders nothing while the instance has no environments. When their list
 * cannot be loaded it stays, so a scope that is set can still be cleared.
 */
export function EnvironmentScopePicker() {
  const scope = useGlobalScope();
  const catalogClient = usePluginClient(CatalogApi);
  const navigationClient = usePluginClient(NavigationApi);
  const queryClient = useQueryClient();
  const authApi = useApi(authApiRef);
  const { data: session } = authApi.useSession();
  const [open, setOpen] = useState(false);

  // Gate-fused: hidden (and no 403) for visitors who may not read
  // environments, e.g. guests while the Anonymous role holds no catalog rules.
  const read = catalogClient.listEnvironments.useGatedQuery({});
  const data = readyData(read);
  const environments = useMemo(
    () => (data ?? []).toSorted((a, b) => a.name.localeCompare(b.name)),
    [data],
  );

  const setPreferences = navigationClient.setPreferences.useMutation({
    onSuccess: () => {
      // The navigation plugin owns the preference query; this mutation lives
      // in catalog-frontend, so invalidate the other plugin's queries.
      void queryClient.invalidateQueries({
        queryKey: [[navigationMetadata.pluginId]],
      });
    },
    toast: {
      ok: "Default environment saved",
      fail: "Could not save the default",
    },
  });

  // Platform surfaces (Home's scope line) name environments through this.
  useReportEnvironmentDirectory({ environments });

  if (environments.length === 0 && read.state !== "error") return null;

  const label = environmentPickerLabel({
    loaded: read.state === "ready",
    environments,
    environmentId: scope.environmentId,
  });
  const select = (environmentId: string | undefined) => {
    scope.setEnvironment({ environmentId });
    setOpen(false);
  };
  const canSetDefault =
    session?.user !== undefined &&
    scope.environmentId !== undefined &&
    scope.environmentId !== scope.defaultEnvironmentId;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="secondary"
          aria-label={`Environment: ${label}`}
          className="max-w-[12rem] shrink-0 px-2"
        >
          <Layers
            className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
            aria-hidden
          />
          <span className="hidden truncate sm:inline">{label}</span>
          <ChevronDown
            className="hidden h-3.5 w-3.5 shrink-0 text-muted-foreground sm:block"
            aria-hidden
          />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-2">
        <div className="px-2 pb-1 pt-1 text-xs font-medium text-muted-foreground">
          Environment
        </div>
        <div role="listbox" aria-label="Environment" className="space-y-0.5">
          {[{ id: undefined, name: "All environments" }, ...environments].map(
            (env) => (
              <ListboxOption
                key={env.id ?? "all"}
                selected={env.id === scope.environmentId}
                onSelect={() => select(env.id)}
              >
                {env.name}
                {env.id !== undefined &&
                  env.id === scope.defaultEnvironmentId &&
                  " (default)"}
              </ListboxOption>
            ),
          )}
        </div>
        {read.state === "error" && (
          <QueryErrorState
            compact
            className="px-2 py-1"
            error={read.error}
            resource="environments"
            onRetry={() => void read.refetch()}
          />
        )}
        {canSetDefault && (
          <div className="mt-2 border-t border-border pt-2">
            <Button
              variant="link"
              size="sm"
              className="w-full justify-start"
              disabled={setPreferences.isPending}
              onClick={() =>
                setPreferences.mutate({
                  defaultEnvironmentId: scope.environmentId ?? null,
                })
              }
            >
              Make this my default
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
